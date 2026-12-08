-- PUBLIC KDK 외부 공개 정보 최소화 — 04 적용 후 검증(READ ONLY · Supabase SQL Editor 에서 실행)
--   · 조회만 한다(테이블 · 함수 · 권한 변경 없음). 결과는 한 개의 표로 나온다.
--   · 열 설명
--       ok              : 지금 실제 값
--       expect_before_b : Migration B(02b) 적용 전 기대값
--       expect_after_b  : Migration B(02b) 적용 후 기대값
--       pass_before_b   : ok = expect_before_b  ← 지금(STEP 04 · B 적용 전)은 이 열이 전부 true 여야 함
--       pass_after_b    : ok = expect_after_b   ← B 적용 후(STEP 06) 다시 실행할 때 이 열이 전부 true 여야 함
--   · B 단계에 따라 기대값이 바뀌는 행은 B0 · P6 두 개뿐이다.
--       P6 은 B 적용 전 FALSE 가 정상(anon 이 아직 guest_fee 를 읽을 수 있음), B0 은 B 적용 전 TRUE 가 정상.
--   · 본문 md5 기대값 = 01 사전 점검(운영) 기록값.
with official as (
  select a.id::text as sid
    from public.teyeon_archive_v1 a
   where a.archive_type = 'kdk' and a.is_official = true and coalesce(a.is_test, false) = false
),
resp as (
  select o.sid,
         public.get_public_kdk_session(o.sid) as pub,
         public._get_public_kdk_session_full_v1(o.sid) as full_payload
    from official o
),
bad_keys as (
  select resp.sid, k
    from resp, jsonb_object_keys(resp.pub) k
   where jsonb_typeof(resp.pub) = 'object'
     and k not in ('sessionId', 'title', 'state', 'isOfficial', 'createdAt', 'confirmedAt', 'finalRanking', 'matches',
                   'guestSettlements', 'guestSettlementTotal', 'guestSettlementPending', 'account')
),
sched as (
  select public.get_public_schedule_kdk_state(m.club_schedule_id) as x
    from public.kdk_session_meta m
   where m.club_schedule_id is not null
),
fn as (
  select p.oid, p.proname::text as proname, pg_get_function_identity_arguments(p.oid) as args,
         p.prosecdef, p.prosrc, array_to_string(p.proconfig, ',') as cfg, p.proacl, p.proowner
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
),
md5_expect(proname, args, expected) as (
  values ('_get_public_kdk_session_full_v1', 'p_session_id text', '049310ee007bcd511588c014f18fef83'),
         ('get_public_schedule_kdk_state',   'p_schedule_id uuid', 'a120ebba4574e05b373db8277642785a'),
         ('get_public_guest_pass_kdk_state', null,                 'bdac2fd3e9d32de87f78d77e8da5de03'),
         ('get_public_guest_pass',           null,                 '2b2c9c268ed7a23107d7cd8e1afffa85')
),
md5_now as (
  select e.proname, e.expected,
         (select string_agg(md5(f.prosrc), ',') from fn f where f.proname = e.proname and (e.args is null or f.args = e.args)) as actual,
         (select count(*) from fn f where f.proname = e.proname and (e.args is null or f.args = e.args)) as n
    from md5_expect e
),
pubfix as (   -- PUBLIC 실행 권한 보유 함수(이번 변경 대상 2개)
  select f.proname
    from fn f, aclexplode(coalesce(f.proacl, acldefault('f', f.proowner))) a
   where f.proname in ('get_public_kdk_session', '_get_public_kdk_session_full_v1')
     and a.grantee = 0 and a.privilege_type = 'EXECUTE'
),
checks as (
  -- ── 공개 응답 ────────────────────────────────────────────────────────────────
  select 10 as ord, 'P1 공개 응답: 게스트 정산 [] · 합계 0 · 대기 false · 계좌 null(공식 세션 전체)' as check_name,
         coalesce(bool_and(pub->'guestSettlements' = '[]'::jsonb and (pub->>'guestSettlementTotal')::numeric = 0
                           and (pub->>'guestSettlementPending')::boolean = false and pub->'account' = 'null'::jsonb), true) as ok,
         true as expect_before_b, true as expect_after_b,
         format('공식 세션 %s개', count(*)) as detail
    from resp
  union all
  select 11, 'P2 공개 응답 = 원본에서 재무 키만 비움(순위 · 경기 · 점수 · 제목 · 상태 · 선수 이름(G) 동일)',
         coalesce(bool_and((pub - 'guestSettlements' - 'guestSettlementTotal' - 'guestSettlementPending' - 'account')
                         = (full_payload - 'guestSettlements' - 'guestSettlementTotal' - 'guestSettlementPending' - 'account')), true),
         true, true, format('공식 세션 %s개', count(*))
    from resp
  union all
  select 12, 'P3 공개 응답에 계좌번호 · 정산 항목 없음(중첩 포함)',
         coalesce(bool_and(not jsonb_path_exists(pub, '$.**.accountNumber') and not jsonb_path_exists(pub, '$.**.guestSettlements[0]')), true),
         true, true, null
    from resp
  union all
  select 13, 'P4 공개 응답 최상위 키 = 허용 목록 안(그 밖의 키 없음)',
         not exists (select 1 from bad_keys), true, true,
         coalesce((select string_agg(distinct k, ', ') from bad_keys), '(없음)')
  union all
  select 14, 'P5 일정 id 경로(get_public_schedule_kdk_state) — 정산 · 계좌 없음(연결된 정모 전체)',
         coalesce(bool_and(x is null or (not jsonb_path_exists(x, '$.**.accountNumber') and not jsonb_path_exists(x, '$.**.guestSettlements[0]'))), true),
         true, true, format('연결 정모 %s개', count(*))
    from sched
  -- ── 함수 본문 md5(01 기록값과 동일 = 본문 무변경) ──────────────────────────────
  union all
  select 20 + row_number() over (order by proname)::int,
         'M 본문 md5 유지: ' || proname,
         n = 1 and actual = expected, true, true,
         format('기대 %s · 현재 %s', left(expected, 8), coalesce(left(actual, 8), '(없음)'))
    from md5_now
  -- ── 함수 속성 · 실행 권한 ─────────────────────────────────────────────────────
  union all
  select 30, 'F1 새 공개 함수 get_public_kdk_session: SECURITY DEFINER · search_path=public,pg_temp',
         exists (select 1 from fn where proname = 'get_public_kdk_session' and args = 'p_session_id text'
                   and prosecdef and cfg ~ 'search_path=public,\s*pg_temp'),
         true, true, (select cfg from fn where proname = 'get_public_kdk_session' and args = 'p_session_id text')
  union all
  select 31, 'F2 보존 원본 _get_public_kdk_session_full_v1: SECURITY DEFINER · search_path=public,pg_temp',
         exists (select 1 from fn where proname = '_get_public_kdk_session_full_v1' and args = 'p_session_id text'
                   and prosecdef and cfg ~ 'search_path=public,\s*pg_temp'),
         true, true, null
  union all
  select 32, 'F3 공개 함수 실행: anon · authenticated · service_role O',
         has_function_privilege('anon', 'public.get_public_kdk_session(text)', 'execute')
         and has_function_privilege('authenticated', 'public.get_public_kdk_session(text)', 'execute')
         and has_function_privilege('service_role', 'public.get_public_kdk_session(text)', 'execute'),
         true, true, null
  union all
  select 33, 'F4 보존 원본 실행: anon X · authenticated X · service_role O',
         not has_function_privilege('anon', 'public._get_public_kdk_session_full_v1(text)', 'execute')
         and not has_function_privilege('authenticated', 'public._get_public_kdk_session_full_v1(text)', 'execute')
         and has_function_privilege('service_role', 'public._get_public_kdk_session_full_v1(text)', 'execute'),
         true, true, null
  union all
  select 34, 'F5 PUBLIC 실행 권한: 공개 함수 · 보존 원본 모두 없음',
         not exists (select 1 from pubfix), true, true,
         coalesce((select string_agg(proname, ', ') from pubfix), '(없음)')
  union all
  select 35, 'F6 보존 원본을 부르는 함수 = get_public_kdk_session 하나뿐',
         (select coalesce(array_agg(proname order by proname), '{}') from fn
           where prosrc ~ '_get_public_kdk_session_full_v1\s*\(' and proname <> '_get_public_kdk_session_full_v1')
         = array['get_public_kdk_session'],
         true, true,
         (select coalesce(string_agg(proname, ', ' order by proname), '(없음)') from fn
           where prosrc ~ '_get_public_kdk_session_full_v1\s*\(' and proname <> '_get_public_kdk_session_full_v1')
  union all
  select 36, 'F7 경유 RPC(일정 · Guest Pass KDK · Guest Pass): SECURITY DEFINER · search_path 고정 · anon 실행 O',
         (select count(*) = 3 and bool_and(prosecdef and cfg ~ 'search_path=public,\s*pg_temp' and has_function_privilege('anon', oid, 'execute'))
            from fn where proname in ('get_public_schedule_kdk_state', 'get_public_guest_pass_kdk_state', 'get_public_guest_pass')),
         true, true, null
  -- ── 테이블 · RLS(이번 A 에서 무변경) ──────────────────────────────────────────
  union all
  select 40, 'T1 kdk_session_meta RLS 활성 유지',
         (select c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relname = 'kdk_session_meta'),
         true, true,
         (select string_agg(pol.polname, ', ' order by pol.polname) from pg_policy pol
           where pol.polrelid = 'public.kdk_session_meta'::regclass)
  union all
  select 41, 'T2 authenticated kdk_session_meta SELECT(guest_fee 포함) 유지',
         has_table_privilege('authenticated', 'public.kdk_session_meta', 'select')
         and has_column_privilege('authenticated', 'public.kdk_session_meta', 'guest_fee', 'select'),
         true, true, null
  union all
  select 42, 'T3 anon kdk_session_meta 공개 7개 컬럼 SELECT 가능(전광판 · 일정 연결)',
         has_column_privilege('anon', 'public.kdk_session_meta', 'session_id', 'select')
         and has_column_privilege('anon', 'public.kdk_session_meta', 'club_id', 'select')
         and has_column_privilege('anon', 'public.kdk_session_meta', 'club_schedule_id', 'select')
         and has_column_privilege('anon', 'public.kdk_session_meta', 'court_count', 'select')
         and has_column_privilege('anon', 'public.kdk_session_meta', 'group_courts', 'select')
         and has_column_privilege('anon', 'public.kdk_session_meta', 'ticker_message', 'select')
         and has_column_privilege('anon', 'public.kdk_session_meta', 'updated_at', 'select'),
         true, true, null
  -- ── Migration B 단계 표시(기대값이 B 전후로 바뀌는 행) ─────────────────────────
  union all
  select 50, 'B0 Migration B 미적용 상태: anon 테이블 단위 SELECT 유지 · guest_fee 조회 가능  [B 전 TRUE 정상 · B 후 FALSE]',
         has_table_privilege('anon', 'public.kdk_session_meta', 'select')
         and has_column_privilege('anon', 'public.kdk_session_meta', 'guest_fee', 'select'),
         true, false, null
  union all
  select 51, 'P6 Migration B 적용 결과: anon guest_fee 조회 X · authenticated guest_fee O  [B 전 FALSE 정상 · B 후 TRUE]',
         not has_column_privilege('anon', 'public.kdk_session_meta', 'guest_fee', 'select')
         and has_column_privilege('authenticated', 'public.kdk_session_meta', 'guest_fee', 'select'),
         false, true, null
)
select check_name,
       ok,
       expect_before_b,
       expect_after_b,
       ok is not distinct from expect_before_b as pass_before_b,
       ok is not distinct from expect_after_b  as pass_after_b,
       detail
  from checks
 order by ord;
