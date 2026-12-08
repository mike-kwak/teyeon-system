-- PUBLIC KDK 외부 공개 정보 최소화 — 02b Migration B(kdk_session_meta 비로그인 조회에서 guest_fee 제외)
--   · 테이블 전체 회수가 아니라 컬럼 단위: anon 은 guest_fee 를 뺀 7개 컬럼만 SELECT
--     (session_id · club_id · club_schedule_id · court_count · group_courts · ticker_message · updated_at).
--   · 바꾸는 것은 anon 의 SELECT 권한 하나뿐. authenticated · service_role 권한, anon 쓰기 권한(INSERT/UPDATE/DELETE),
--     RLS · 정책, 데이터, Realtime publication 은 그대로(같은 트랜잭션 안에서 적용 전후 지문 비교로 확인).
--   · 앱 영향: 비로그인 화면은 이 테이블을 직접 읽지 않는다. guest_fee 를 읽는 곳(KDK · 전광판 · 일정 Guest Pass 설정 ·
--     운영진 미리보기)은 모두 로그인 화면(authenticated). 공개 Guest Pass 게스트비는 get_public_guest_pass(security definer)가 계속 제공.
--     전광판 Realtime 구독도 로그인 상태(authenticated)라 영향 없음. anon 이 select=* 로 읽으면 이제 권한 오류(앱에는 그런 호출 없음).
--   · 한 트랜잭션: 사전 조건 확인 → 변경 → 같은 트랜잭션 안에서 검증(실제 anon 조회 포함). 실패 시 전체 취소(운영 변경 없음).
--   · 마지막 결과 표 1개: 커밋 후 상태 요약(모든 ok = true 기대).
--   · 롤백: 03b_rollback_kdk_session_meta_anon_columns.sql
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- 적용 전후 비교용 지문(이 트랜잭션 안에서만 쓰고 커밋 전에 지운다)
create function pg_temp.pkm_b_snap() returns jsonb language sql as $f$
  select jsonb_build_object(
    'auth', jsonb_build_array(has_table_privilege('authenticated', 'public.kdk_session_meta', 'select'),
                              has_table_privilege('authenticated', 'public.kdk_session_meta', 'insert'),
                              has_table_privilege('authenticated', 'public.kdk_session_meta', 'update'),
                              has_table_privilege('authenticated', 'public.kdk_session_meta', 'delete')),
    'svc',  jsonb_build_array(has_table_privilege('service_role', 'public.kdk_session_meta', 'select'),
                              has_table_privilege('service_role', 'public.kdk_session_meta', 'insert'),
                              has_table_privilege('service_role', 'public.kdk_session_meta', 'update'),
                              has_table_privilege('service_role', 'public.kdk_session_meta', 'delete')),
    'anon_write', jsonb_build_array(has_table_privilege('anon', 'public.kdk_session_meta', 'insert'),
                                    has_table_privilege('anon', 'public.kdk_session_meta', 'update'),
                                    has_table_privilege('anon', 'public.kdk_session_meta', 'delete')),
    'rls',  (select jsonb_build_array(c.relrowsecurity, c.relforcerowsecurity) from pg_class c where c.oid = 'public.kdk_session_meta'::regclass),
    'pol',  (select md5(coalesce(string_agg(p.polname || ':' || p.polcmd::text || ':' || p.polroles::text || ':' ||
                                            coalesce(pg_get_expr(p.polqual, p.polrelid), '') || ':' ||
                                            coalesce(pg_get_expr(p.polwithcheck, p.polrelid), ''), '|' order by p.polname), ''))
               from pg_policy p where p.polrelid = 'public.kdk_session_meta'::regclass),
    'rows', (select count(*) from public.kdk_session_meta),
    'data', (select md5(coalesce(string_agg(m::text, '|' order by m.session_id), '')) from public.kdk_session_meta m),
    'pub',  exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime'
                     and schemaname = 'public' and tablename = 'kdk_session_meta'),
    'gp_exec', has_function_privilege('anon', 'public.get_public_guest_pass(text)', 'execute')
  );
$f$;
create temp table pkm_b_before on commit drop as select pg_temp.pkm_b_snap() as snap;

-- ── 1. 사전 조건(guard) ─────────────────────────────────────────────────────────
do $$
begin
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'public' and p.proname = '_get_public_kdk_session_full_v1') then
    raise exception 'public_kdk_minimize B: Migration A 미적용 — A 를 먼저 적용하고 검증한 뒤 실행, 중단';
  end if;
  if (select array_agg(column_name::text order by column_name::text) from information_schema.columns
       where table_schema = 'public' and table_name = 'kdk_session_meta')
     is distinct from array['club_id','club_schedule_id','court_count','group_courts','guest_fee','session_id','ticker_message','updated_at'] then
    raise exception 'public_kdk_minimize B: kdk_session_meta 컬럼이 예상 8개와 다름 — 중단(컬럼 목록 재검토 필요)';
  end if;
  if not has_table_privilege('anon', 'public.kdk_session_meta', 'select') then
    raise exception 'public_kdk_minimize B: anon 테이블 단위 SELECT 없음 — 이미 적용됐거나 상태가 다름, 중단';
  end if;
  if exists (select 1 from pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
              where c.oid = 'public.kdk_session_meta'::regclass and a.grantee = 0 and a.privilege_type = 'SELECT') then
    raise exception 'public_kdk_minimize B: PUBLIC 에 테이블 SELECT 있음 — anon 회수만으로 차단 불가, 중단';
  end if;
  if exists (select 1 from pg_attribute att, aclexplode(att.attacl) a
              where att.attrelid = 'public.kdk_session_meta'::regclass and att.attacl is not null
                and a.grantee = 'anon'::regrole) then
    raise exception 'public_kdk_minimize B: anon 컬럼 단위 권한이 이미 있음 — 상태 확인 필요, 중단';
  end if;
  if not (has_table_privilege('authenticated', 'public.kdk_session_meta', 'select')
          and has_table_privilege('service_role', 'public.kdk_session_meta', 'select')) then
    raise exception 'public_kdk_minimize B: authenticated · service_role 테이블 SELECT 가 예상과 다름 — 중단';
  end if;
end $$;

-- ── 2. 변경(anon SELECT 만: 테이블 단위 → 컬럼 7개) ─────────────────────────────
revoke select on public.kdk_session_meta from anon;
grant select (session_id, club_id, club_schedule_id, court_count, group_courts, ticker_message, updated_at)
  on public.kdk_session_meta to anon;

-- ── 3. 같은 트랜잭션 안에서 검증(실패 시 전체 취소) ─────────────────────────────
do $$
declare
  v_before jsonb := (select snap from pkm_b_before);
  v_after  jsonb := pg_temp.pkm_b_snap();
  v_rows   int;
  v_fee_blocked boolean;
  v_cols_rows int;
begin
  -- 권한 표
  if has_table_privilege('anon', 'public.kdk_session_meta', 'select') then
    raise exception 'verify B: anon 테이블 단위 SELECT 가 남아 있음';
  end if;
  if has_column_privilege('anon', 'public.kdk_session_meta', 'guest_fee', 'select') then
    raise exception 'verify B: anon guest_fee SELECT 가 남아 있음';
  end if;
  if not (has_column_privilege('anon', 'public.kdk_session_meta', 'session_id', 'select')
          and has_column_privilege('anon', 'public.kdk_session_meta', 'club_id', 'select')
          and has_column_privilege('anon', 'public.kdk_session_meta', 'club_schedule_id', 'select')
          and has_column_privilege('anon', 'public.kdk_session_meta', 'court_count', 'select')
          and has_column_privilege('anon', 'public.kdk_session_meta', 'group_courts', 'select')
          and has_column_privilege('anon', 'public.kdk_session_meta', 'ticker_message', 'select')
          and has_column_privilege('anon', 'public.kdk_session_meta', 'updated_at', 'select')) then
    raise exception 'verify B: anon 공개 7개 컬럼 SELECT 누락';
  end if;
  if not has_column_privilege('authenticated', 'public.kdk_session_meta', 'guest_fee', 'select') then
    raise exception 'verify B: authenticated guest_fee SELECT 가 사라짐';
  end if;
  -- authenticated · service_role · anon 쓰기 · RLS · 정책 · 데이터 · publication · Guest Pass RPC = 적용 전과 동일
  if v_after is distinct from v_before then
    raise exception 'verify B: 바꾸지 말아야 할 항목이 달라짐(before % / after %)', v_before, v_after;
  end if;

  -- 실제 anon 으로 조회(하위 트랜잭션 · 끝에서 되돌림)
  begin
    set local role anon;
    begin
      perform t.guest_fee from public.kdk_session_meta t limit 1;
      v_fee_blocked := false;
    exception when insufficient_privilege then
      v_fee_blocked := true;
    end;
    select count(*) into v_cols_rows
      from (select session_id, club_id, club_schedule_id, court_count, group_courts, ticker_message, updated_at
              from public.kdk_session_meta) t;
    raise exception using errcode = 'PKMB0', message = 'pkm b: role check rollback';
  exception when sqlstate 'PKMB0' then
    null;
  end;
  if current_user = 'anon' then
    raise exception 'verify B: 역할이 anon 으로 남음';
  end if;
  v_rows := (v_after->>'rows')::int;
  if not v_fee_blocked then
    raise exception 'verify B: 실제 anon 조회에서 guest_fee 가 읽힘';
  end if;
  if v_rows > 0 and v_cols_rows = 0 then
    raise exception 'verify B: 실제 anon 조회에서 공개 7개 컬럼 행이 0개(기존 % 행)', v_rows;
  end if;

  raise notice 'public_kdk_minimize B verify OK — anon guest_fee 차단 · 공개 컬럼 %행 조회 · 나머지 권한 · 데이터 무변경', v_cols_rows;
end $$;

drop function pg_temp.pkm_b_snap();
commit;

-- ── 4. 커밋 후 상태 요약(이 표 하나가 SQL Editor 결과로 보임 · 모든 ok = true 기대) ──
select 'S1 anon guest_fee SELECT 차단' as check_name,
       not has_column_privilege('anon', 'public.kdk_session_meta', 'guest_fee', 'select') as ok
union all
select 'S2 anon 테이블 단위 SELECT 없음(select * 불가 · 앱은 select * 미사용)',
       not has_table_privilege('anon', 'public.kdk_session_meta', 'select')
union all
select 'S3 anon 공개 7개 컬럼 SELECT 유지(session_id · club_id · club_schedule_id · court_count · group_courts · ticker_message · updated_at)',
       has_column_privilege('anon', 'public.kdk_session_meta', 'session_id', 'select')
       and has_column_privilege('anon', 'public.kdk_session_meta', 'club_id', 'select')
       and has_column_privilege('anon', 'public.kdk_session_meta', 'club_schedule_id', 'select')
       and has_column_privilege('anon', 'public.kdk_session_meta', 'court_count', 'select')
       and has_column_privilege('anon', 'public.kdk_session_meta', 'group_courts', 'select')
       and has_column_privilege('anon', 'public.kdk_session_meta', 'ticker_message', 'select')
       and has_column_privilege('anon', 'public.kdk_session_meta', 'updated_at', 'select')
union all
select 'S4 authenticated 테이블 SELECT · guest_fee SELECT 유지(로그인 KDK · 전광판 · Guest Pass 설정)',
       has_table_privilege('authenticated', 'public.kdk_session_meta', 'select')
       and has_column_privilege('authenticated', 'public.kdk_session_meta', 'guest_fee', 'select')
union all
select 'S5 service_role 테이블 SELECT 유지',
       has_table_privilege('service_role', 'public.kdk_session_meta', 'select')
union all
select 'S6 RLS 활성 · Realtime publication 포함 유지',
       (select c.relrowsecurity from pg_class c where c.oid = 'public.kdk_session_meta'::regclass)
       and exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime'
                    and schemaname = 'public' and tablename = 'kdk_session_meta')
union all
select 'S7 공개 Guest Pass RPC(get_public_guest_pass) anon 실행 유지(게스트비 · 입금 안내)',
       has_function_privilege('anon', 'public.get_public_guest_pass(text)', 'execute');
