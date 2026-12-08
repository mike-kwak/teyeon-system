-- PUBLIC KDK 외부 공개 정보 최소화 — 01 사전 점검(READ ONLY · 운영 적용 전 Supabase SQL Editor 에서 실행)
--   · 조회만 한다(테이블 · 함수 · 권한 변경 없음). 결과는 한 개의 표로 나온다.
--   · 판정: 검사 행(A*, B*)의 ok 가 모두 true 여야 다음 단계(02)로 간다. 하나라도 false 면 적용하지 않고 결과를 보고.
--   · [기록] 행(ok = null)은 판정 대상이 아니다 — 함수 본문 지문(md5) · 소유자 · 호출 관계를 롤백 대조용으로 남긴다.
with fn as (
  select p.oid, p.proname::text as proname, pg_get_function_identity_arguments(p.oid) as args,
         p.prosecdef, p.prosrc, p.proconfig, p.proacl, p.proowner,
         pg_get_function_result(p.oid) as ret
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
),
target as (
  select * from fn where proname = 'get_public_kdk_session' and args = 'p_session_id text'
),
callers as (
  select proname from fn
   where prosrc ~ 'get_public_kdk_session\s*\('
     and not (proname = 'get_public_kdk_session' and args = 'p_session_id text')
),
meta_cols as (
  select array_agg(column_name::text order by column_name::text) as cols
    from information_schema.columns
   where table_schema = 'public' and table_name = 'kdk_session_meta'
),
checks as (
  -- ── Migration A 대상: get_public_kdk_session(text) ─────────────────────────────
  select 10 as ord, 'A1 get_public_kdk_session(text) 정확히 1개 · 반환 jsonb · SECURITY DEFINER' as check_name,
         (select count(*) = 1 and coalesce(bool_and(prosecdef), false) and coalesce(bool_and(ret = 'jsonb'), false) from target) as ok,
         (select string_agg(format('count=1 · ret=%s · definer=%s', ret, prosecdef), ', ') from target) as detail
  union all
  select 11, 'A2 search_path 고정(public, pg_temp)',
         (select coalesce(bool_and(array_to_string(proconfig, ',') ~ 'search_path=public,\s*pg_temp'), false) from target),
         (select string_agg(coalesce(array_to_string(proconfig, ','), '(없음)'), ', ') from target)
  union all
  select 12, 'A3 내부 보존 이름 _get_public_kdk_session_full_v1 미사용(아직 미적용)',
         not exists (select 1 from fn where proname = '_get_public_kdk_session_full_v1'),
         null
  union all
  select 13, 'A4 현재 응답에 정산 · 계좌 키 존재(이번 변경 대상 확인)',
         (select coalesce(bool_and(prosrc ~ 'guestSettlements' and prosrc ~ '''account''' and prosrc ~ 'guestSettlementTotal'), false) from target),
         null
  union all
  select 14, 'A5 anon · authenticated 실행 권한 있음(현재 공개 RPC)',
         has_function_privilege('anon', 'public.get_public_kdk_session(text)', 'execute')
         and has_function_privilege('authenticated', 'public.get_public_kdk_session(text)', 'execute'),
         null
  union all
  select 15, 'A6 PUBLIC(전체) 실행 권한 없음(anon · authenticated 에만 개별 부여)',
         (select not exists (select 1 from aclexplode(coalesce(proacl, acldefault('f', proowner))) a
                              where a.grantee = 0 and a.privilege_type = 'EXECUTE') from target),
         (select coalesce(array_to_string(proacl, ' '), '(기본값)') from target)
  union all
  select 16, 'A7 이 함수를 이름으로 부르는 공개 RPC 에 get_public_schedule_kdk_state 포함',
         exists (select 1 from callers where proname = 'get_public_schedule_kdk_state'),
         (select coalesce(string_agg(proname, ', ' order by proname), '(없음)') from callers)
  union all
  select 17, 'A8 이 함수를 OID 로 고정 참조하는 뷰 · 규칙 없음(있으면 이름 변경 후 원본을 계속 부름)',
         not exists (select 1 from pg_depend d join target t on d.refobjid = t.oid
                      where d.classid = 'pg_rewrite'::regclass),
         null
  union all
  select 18, 'A9 Guest Pass 경유 함수(get_public_guest_pass_kdk_state)가 schedule_kdk_state 를 부름',
         exists (select 1 from fn where proname = 'get_public_guest_pass_kdk_state' and prosrc ~ 'get_public_schedule_kdk_state\s*\('),
         null
  -- ── Migration B 대상: kdk_session_meta anon 컬럼 권한 ─────────────────────────
  union all
  select 20, 'B1 kdk_session_meta 컬럼 = 예상 8개',
         (select cols from meta_cols) = array['club_id','club_schedule_id','court_count','group_courts','guest_fee','session_id','ticker_message','updated_at'],
         (select array_to_string(cols, ', ') from meta_cols)
  union all
  select 21, 'B2 anon 테이블 단위 SELECT 권한 있음(현재 · 02b 가 컬럼 단위로 좁힐 대상)',
         has_table_privilege('anon', 'public.kdk_session_meta', 'select'),
         null
  union all
  select 22, 'B3 anon guest_fee 조회 가능(현재 · 이번 변경 대상)',
         has_column_privilege('anon', 'public.kdk_session_meta', 'guest_fee', 'select'),
         null
  union all
  select 23, 'B4 authenticated 테이블 SELECT 권한 있음(02b 는 건드리지 않음 · 로그인 화면 유지 확인용)',
         has_table_privilege('authenticated', 'public.kdk_session_meta', 'select'),
         null
  union all
  select 92, '[기록] anon 쓰기 권한(INSERT · UPDATE · DELETE) — 02b 와 무관 · 참고용',
         null,
         format('insert=%s · update=%s · delete=%s',
                has_table_privilege('anon', 'public.kdk_session_meta', 'insert'),
                has_table_privilege('anon', 'public.kdk_session_meta', 'update'),
                has_table_privilege('anon', 'public.kdk_session_meta', 'delete'))
  -- ── [기록] 롤백 대조용 ────────────────────────────────────────────────────────
  union all
  select 90, '[기록] RLS · 정책: kdk_session_meta',
         null,
         (select format('rls=%s · policies=%s', c.relrowsecurity,
                 coalesce((select string_agg(format('%s(%s→%s)', pol.polname,
                                  case pol.polcmd when 'r' then 'SELECT' when 'a' then 'INSERT' when 'w' then 'UPDATE' when 'd' then 'DELETE' else 'ALL' end,
                                  coalesce((select string_agg(case when r = 0 then 'public' else pg_get_userbyid(r) end, '/') from unnest(pol.polroles) r), '?')),
                                  '; ' order by pol.polname)
                             from pg_policy pol where pol.polrelid = c.oid), '(없음)'))
            from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relname = 'kdk_session_meta')
  union all
  select 91, '[기록] get_public_kdk_session 소유자',
         null,
         (select pg_get_userbyid(proowner) from target)
  union all
  select 100 + row_number() over (order by proname)::int,
         '[기록] 본문 지문 ' || proname || '(' || args || ')',
         null,
         'md5=' || md5(prosrc) || ' · len=' || length(prosrc)
    from fn
   where proname in ('get_public_kdk_session', 'get_public_schedule_kdk_state', 'get_public_guest_pass_kdk_state', 'get_public_guest_pass')
)
select check_name, ok, detail
  from checks
 order by ord;
