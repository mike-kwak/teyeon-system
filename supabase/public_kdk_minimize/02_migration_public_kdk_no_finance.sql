-- PUBLIC KDK 외부 공개 정보 최소화 — 02 Migration A(공개 KDK 응답에서 재무 정보 제외)
--   · 기존 get_public_kdk_session 본문은 그대로 보존(이름만 _get_public_kdk_session_full_v1 로 변경).
--     보존 원본: anon · authenticated · PUBLIC 실행 권한 회수 / service_role · 소유자(postgres) 권한은 손대지 않음.
--   · 같은 이름의 새 공개 함수가 원본 결과에서 재무 키만 비운다(키는 호환 위해 유지: [] · 0 · false · null).
--     새 함수 권한 = 기존과 동일(anon · authenticated · service_role EXECUTE, PUBLIC 없음).
--   · get_public_schedule_kdk_state · get_public_guest_pass_kdk_state 는 이름으로 호출하므로 자동으로 같은 결과.
--   · 경기 대진 · 점수 · 순위 · 공식 결과 · 선수 이름(G) 은 그대로.
--   · 한 트랜잭션: 사전 조건(본문 md5 포함) 확인 → 변경 → 같은 트랜잭션 안에서 검증. 어느 단계든 실패하면 전체 취소(운영 변경 없음).
--   · 마지막 결과 표 1개: 커밋 후 상태 요약(모든 ok = true 기대).
--   · 롤백: 03_rollback_public_kdk_no_finance.sql
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- ── 1. 사전 조건(guard) ─────────────────────────────────────────────────────────
do $$
declare
  c_expected_md5 constant text := '049310ee007bcd511588c014f18fef83';  -- 01 사전 점검(운영) 기록값
  v_oid oid;
  v_src text;
  v_def boolean;
  v_cfg text;
  v_ret text;
begin
  select p.oid, p.prosrc, p.prosecdef, array_to_string(p.proconfig, ','), pg_get_function_result(p.oid)
    into v_oid, v_src, v_def, v_cfg, v_ret
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'get_public_kdk_session'
     and pg_get_function_identity_arguments(p.oid) = 'p_session_id text';
  if v_oid is null then
    raise exception 'public_kdk_minimize: get_public_kdk_session(text) 없음 — 중단';
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = '_get_public_kdk_session_full_v1') then
    raise exception 'public_kdk_minimize: 이미 적용됨(_get_public_kdk_session_full_v1 존재) — 중단';
  end if;
  if md5(v_src) <> c_expected_md5 then
    raise exception 'public_kdk_minimize: 원본 본문 md5 불일치(현재 % · 기대 %) — 사전 점검 이후 함수가 바뀜, 중단', md5(v_src), c_expected_md5;
  end if;
  if not v_def or v_ret <> 'jsonb' or coalesce(v_cfg, '') !~ 'search_path=public,\s*pg_temp' then
    raise exception 'public_kdk_minimize: 원본 속성 불일치(definer=% · ret=% · config=%) — 중단', v_def, v_ret, v_cfg;
  end if;
  if exists (select 1 from pg_depend d where d.refobjid = v_oid and d.classid = 'pg_rewrite'::regclass) then
    raise exception 'public_kdk_minimize: 이 함수를 고정 참조하는 뷰 · 규칙 존재 — 중단';
  end if;
  if not (has_function_privilege('anon', v_oid, 'execute') and has_function_privilege('authenticated', v_oid, 'execute')) then
    raise exception 'public_kdk_minimize: 현재 anon · authenticated 실행 권한이 예상과 다름 — 중단';
  end if;
end $$;

-- ── 2. 변경 ─────────────────────────────────────────────────────────────────────
alter function public.get_public_kdk_session(text) rename to _get_public_kdk_session_full_v1;
revoke execute on function public._get_public_kdk_session_full_v1(text) from public, anon, authenticated;

create function public.get_public_kdk_session(p_session_id text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v jsonb;
begin
  v := public._get_public_kdk_session_full_v1(p_session_id);
  if v is null or jsonb_typeof(v) <> 'object' then
    return v;
  end if;
  -- 재무 정보 제외(개인별 게스트비 · 벌금 · 벌금 단계 · 최종 납부액 · 정산 합계 · 은행 · 계좌 · 예금주)
  v := v - 'guestSettlements' - 'guestSettlementTotal' - 'guestSettlementPending' - 'account';
  if v->>'state' = 'finished' then
    -- 기존 앱 호환: 빈 목록 + 정산 대기 아님 → 정산 영역 자체를 그리지 않는다
    v := v || jsonb_build_object('guestSettlements', '[]'::jsonb, 'guestSettlementTotal', 0,
                                 'guestSettlementPending', false, 'account', null);
  end if;
  return v;
end;
$$;
revoke execute on function public.get_public_kdk_session(text) from public;
grant  execute on function public.get_public_kdk_session(text) to anon, authenticated, service_role;
comment on function public.get_public_kdk_session(text) is
  '공개 KDK 세션(대진 · 점수 · 순위 · 공식 결과). 재무 정보(정산 · 계좌)는 응답에서 제외. 원본 = _get_public_kdk_session_full_v1(공개 실행 불가).';

-- ── 3. 같은 트랜잭션 안에서 검증(실패 시 전체 취소) ─────────────────────────────
do $$
declare
  c_expected_md5 constant text := '049310ee007bcd511588c014f18fef83';
  c_fin constant text[] := array['guestSettlements', 'guestSettlementTotal', 'guestSettlementPending', 'account'];
  v_orig oid := 'public._get_public_kdk_session_full_v1(text)'::regprocedure;
  v_pub  oid := 'public.get_public_kdk_session(text)'::regprocedure;
  r record;
  v_full jsonb;
  v_out jsonb;
  v_n int := 0;
  v_sch int := 0;
begin
  -- 보존 원본: 본문 그대로 · anon/authenticated/PUBLIC 실행 불가 · service_role 유지
  if (select md5(prosrc) from pg_proc where oid = v_orig) <> c_expected_md5 then
    raise exception 'verify: 보존 원본 본문 md5 변경됨';
  end if;
  if has_function_privilege('anon', v_orig, 'execute') or has_function_privilege('authenticated', v_orig, 'execute') then
    raise exception 'verify: 보존 원본을 anon/authenticated 가 실행 가능';
  end if;
  if exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
              where p.oid = v_orig and a.grantee = 0 and a.privilege_type = 'EXECUTE') then
    raise exception 'verify: 보존 원본에 PUBLIC 실행 권한 남음';
  end if;
  if not has_function_privilege('service_role', v_orig, 'execute') then
    raise exception 'verify: 보존 원본 service_role 실행 권한이 사라짐';
  end if;

  -- 새 공개 함수: definer · search_path · 권한
  if not exists (select 1 from pg_proc where oid = v_pub and prosecdef
                   and array_to_string(proconfig, ',') ~ 'search_path=public,\s*pg_temp'
                   and pg_get_function_result(oid) = 'jsonb') then
    raise exception 'verify: 새 공개 함수 속성(definer/search_path/jsonb) 불일치';
  end if;
  if not (has_function_privilege('anon', v_pub, 'execute') and has_function_privilege('authenticated', v_pub, 'execute')
          and has_function_privilege('service_role', v_pub, 'execute')) then
    raise exception 'verify: 새 공개 함수 anon/authenticated/service_role 실행 권한 누락';
  end if;
  if exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
              where p.oid = v_pub and a.grantee = 0 and a.privilege_type = 'EXECUTE') then
    raise exception 'verify: 새 공개 함수에 PUBLIC 실행 권한 남음';
  end if;

  -- 최근 공식 KDK 30개: 재무 키 외 응답 완전 동일 · 재무 정보 없음
  for r in select a.id::text as sid from public.teyeon_archive_v1 a
            where a.is_official = true and a.is_test = false and a.archive_type = 'kdk'
            order by a.created_at desc limit 30 loop
    v_full := public._get_public_kdk_session_full_v1(r.sid);
    v_out  := public.get_public_kdk_session(r.sid);
    if (v_full - c_fin) is distinct from (v_out - c_fin) then
      raise exception 'verify: 세션 % 재무 외 응답이 달라짐', r.sid;
    end if;
    if v_out is not null and (jsonb_path_exists(v_out, '$.**.accountNumber') or jsonb_path_exists(v_out, '$.**.guestSettlements[0]')
                              or coalesce(jsonb_typeof(v_out->'account'), 'null') <> 'null') then
      raise exception 'verify: 세션 % 응답에 재무 정보 남음', r.sid;
    end if;
    v_n := v_n + 1;
  end loop;

  -- 일정 id 경로(get_public_schedule_kdk_state): 연결된 공식 세션의 정모 최대 30개
  for r in select m.club_schedule_id as sch from public.kdk_session_meta m
             join public.teyeon_archive_v1 a on a.id::text = m.session_id
            where m.club_schedule_id is not null and a.is_official = true and a.is_test = false and a.archive_type = 'kdk'
            order by m.updated_at desc nulls last limit 30 loop
    v_out := public.get_public_schedule_kdk_state(r.sch);
    if v_out is not null and (jsonb_path_exists(v_out, '$.**.accountNumber') or jsonb_path_exists(v_out, '$.**.guestSettlements[0]')) then
      raise exception 'verify: 일정 % 경로 응답에 재무 정보 남음', r.sch;
    end if;
    v_sch := v_sch + 1;
  end loop;

  raise notice 'public_kdk_minimize A verify OK — 공식 세션 % 개 · 일정 경로 % 개 확인', v_n, v_sch;
end $$;

commit;

-- ── 4. 커밋 후 상태 요약(이 표 하나가 SQL Editor 결과로 보임 · 모든 ok = true 기대) ──
select 'S1 새 공개 함수 get_public_kdk_session: definer · search_path · jsonb' as check_name,
       exists (select 1 from pg_proc where oid = 'public.get_public_kdk_session(text)'::regprocedure and prosecdef
                 and array_to_string(proconfig, ',') ~ 'search_path=public,\s*pg_temp') as ok
union all
select 'S2 새 공개 함수 실행 권한: anon · authenticated · service_role O',
       has_function_privilege('anon', 'public.get_public_kdk_session(text)', 'execute')
       and has_function_privilege('authenticated', 'public.get_public_kdk_session(text)', 'execute')
       and has_function_privilege('service_role', 'public.get_public_kdk_session(text)', 'execute')
union all
select 'S3 보존 원본 _get_public_kdk_session_full_v1: 본문 md5 = 적용 전 값(049310ee…)',
       (select md5(prosrc) from pg_proc where oid = 'public._get_public_kdk_session_full_v1(text)'::regprocedure) = '049310ee007bcd511588c014f18fef83'
union all
select 'S4 보존 원본: anon · authenticated 실행 X · service_role 실행 O',
       not has_function_privilege('anon', 'public._get_public_kdk_session_full_v1(text)', 'execute')
       and not has_function_privilege('authenticated', 'public._get_public_kdk_session_full_v1(text)', 'execute')
       and has_function_privilege('service_role', 'public._get_public_kdk_session_full_v1(text)', 'execute')
union all
select 'S5 PUBLIC 실행 권한: 두 함수 모두 없음',
       not exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                    where p.oid in ('public.get_public_kdk_session(text)'::regprocedure, 'public._get_public_kdk_session_full_v1(text)'::regprocedure)
                      and a.grantee = 0 and a.privilege_type = 'EXECUTE');
