-- PUBLIC KDK 외부 공개 정보 최소화 — 03 Migration A 롤백
--   · 새 공개 함수(래퍼)를 지우고, 보존 원본 _get_public_kdk_session_full_v1 을 get_public_kdk_session 으로 되돌린다.
--   · 원본 본문 · 소유자 · service_role 권한 · 주석은 처음부터 보존돼 있으므로 그대로 복원된다.
--   · anon · authenticated 실행 권한만 다시 부여(PUBLIC 은 계속 없음).
--   · 한 트랜잭션: 사전 조건(원본 md5) 확인 → 되돌리기 → 같은 트랜잭션 안에서 검증. 실패하면 전체 취소.
--   · Migration B(02b)를 적용했다면 이 파일보다 03b 를 먼저 실행한다(독립적이지만 역순 권장).
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
declare
  c_expected_md5 constant text := '049310ee007bcd511588c014f18fef83';  -- 01 사전 점검(운영) 기록값
  v_md5 text;
begin
  select md5(p.prosrc) into v_md5
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = '_get_public_kdk_session_full_v1'
     and pg_get_function_identity_arguments(p.oid) = 'p_session_id text';
  if v_md5 is null then
    raise exception 'public_kdk_minimize rollback: _get_public_kdk_session_full_v1 없음 — 적용 전 상태이거나 이미 롤백됨, 중단';
  end if;
  if v_md5 <> c_expected_md5 then
    raise exception 'public_kdk_minimize rollback: 보존 원본 md5 불일치(현재 % · 기대 %) — 중단', v_md5, c_expected_md5;
  end if;
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'public' and p.proname = 'get_public_kdk_session'
                    and pg_get_function_identity_arguments(p.oid) = 'p_session_id text') then
    raise exception 'public_kdk_minimize rollback: 새 공개 함수 get_public_kdk_session(text) 없음 — 상태 확인 필요, 중단';
  end if;
end $$;

drop function public.get_public_kdk_session(text);
alter function public._get_public_kdk_session_full_v1(text) rename to get_public_kdk_session;
revoke execute on function public.get_public_kdk_session(text) from public;
grant  execute on function public.get_public_kdk_session(text) to anon, authenticated;

do $$
declare
  v_fn oid := 'public.get_public_kdk_session(text)'::regprocedure;
begin
  if (select md5(prosrc) from pg_proc where oid = v_fn) <> '049310ee007bcd511588c014f18fef83' then
    raise exception 'rollback verify: 복원 함수 md5 불일치';
  end if;
  if not (has_function_privilege('anon', v_fn, 'execute') and has_function_privilege('authenticated', v_fn, 'execute')
          and has_function_privilege('service_role', v_fn, 'execute')) then
    raise exception 'rollback verify: anon/authenticated/service_role 실행 권한 누락';
  end if;
  if exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
              where p.oid = v_fn and a.grantee = 0 and a.privilege_type = 'EXECUTE') then
    raise exception 'rollback verify: PUBLIC 실행 권한 생김';
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = '_get_public_kdk_session_full_v1') then
    raise exception 'rollback verify: 내부 이름이 남아 있음';
  end if;
end $$;

commit;

select 'R1 get_public_kdk_session 본문 md5 = 적용 전 값(049310ee…)' as check_name,
       (select md5(prosrc) from pg_proc where oid = 'public.get_public_kdk_session(text)'::regprocedure) = '049310ee007bcd511588c014f18fef83' as ok
union all
select 'R2 실행 권한: anon · authenticated · service_role O · PUBLIC X',
       has_function_privilege('anon', 'public.get_public_kdk_session(text)', 'execute')
       and has_function_privilege('authenticated', 'public.get_public_kdk_session(text)', 'execute')
       and has_function_privilege('service_role', 'public.get_public_kdk_session(text)', 'execute')
       and not exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                        where p.oid = 'public.get_public_kdk_session(text)'::regprocedure and a.grantee = 0 and a.privilege_type = 'EXECUTE')
union all
select 'R3 내부 이름 _get_public_kdk_session_full_v1 없음',
       not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                    where n.nspname = 'public' and p.proname = '_get_public_kdk_session_full_v1');
