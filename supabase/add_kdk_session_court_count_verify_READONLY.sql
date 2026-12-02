-- ============================================================================
-- add_kdk_session_court_count_verify_READONLY.sql   (MAINT-004 검증 — 읽기 전용 · 단일 result set)
--   ⚠️ SELECT 만 있음. 적용 전/후 모두 실행 가능(적용 전에는 column_exists=false 등으로 표시).
--   결과 컬럼: check_name | ok | detail   (12행: 1~6, 7a~7d, 8, 9)
--   7번(쓰기 보호)은 RLS 기준으로 판정한다 — kdk_session_meta 는 RLS 켜진 테이블이라 anon 테이블 GRANT 가
--   남아 있어도 정상이다(7d 는 참고 표시, 항상 ok=true).
-- ============================================================================

WITH col AS (
  SELECT a.attname, format_type(a.atttypid, a.atttypmod) AS type_name, NOT a.attnotnull AS nullable
  FROM pg_attribute a
  WHERE a.attrelid = 'public.kdk_session_meta'::regclass
    AND a.attname = 'court_count' AND NOT a.attisdropped
),
con AS (
  SELECT c.conname, pg_get_constraintdef(c.oid) AS def
  FROM pg_constraint c
  WHERE c.conrelid = 'public.kdk_session_meta'::regclass
    AND c.conname = 'kdk_session_meta_court_count_range'
),
vals AS (
  SELECT (to_jsonb(m) -> 'court_count') AS v FROM public.kdk_session_meta m
)
SELECT '1. court_count 컬럼 존재' AS check_name,
       EXISTS (SELECT 1 FROM col) AS ok,
       COALESCE((SELECT type_name || CASE WHEN nullable THEN ' · NULL 허용' ELSE ' · NOT NULL(!)' END FROM col), '컬럼 없음(미적용)') AS detail
UNION ALL
SELECT '2. smallint · NULL 허용',
       COALESCE((SELECT type_name = 'smallint' AND nullable FROM col), false),
       COALESCE((SELECT type_name FROM col), '-')
UNION ALL
SELECT '3. 범위 제약(3~6)',
       EXISTS (SELECT 1 FROM con),
       COALESCE((SELECT def FROM con), '제약 없음')
UNION ALL
SELECT '4. 범위 밖 값 없음',
       NOT EXISTS (SELECT 1 FROM vals
                    WHERE CASE WHEN jsonb_typeof(v) = 'number'
                               THEN (v::text)::numeric NOT BETWEEN 3 AND 6
                               ELSE false END),
       'rows=' || (SELECT COUNT(*) FROM vals)
UNION ALL
SELECT '5. 값 분포(NULL=레거시)',
       true,
       COALESCE((SELECT string_agg(k || ':' || n, ', ' ORDER BY k) FROM (
         SELECT COALESCE(NULLIF(v::text, 'null'), 'NULL') AS k, COUNT(*) AS n FROM vals GROUP BY 1) s), '-')
UNION ALL
SELECT '6. anon/authenticated SELECT 유지(공개 읽기)',
       has_table_privilege('anon', 'public.kdk_session_meta', 'SELECT')
         AND has_table_privilege('authenticated', 'public.kdk_session_meta', 'SELECT'),
       'anon=' || has_table_privilege('anon', 'public.kdk_session_meta', 'SELECT')
         || ' · authenticated=' || has_table_privilege('authenticated', 'public.kdk_session_meta', 'SELECT')
-- 7. 쓰기 보호(RLS 기준) — kdk_session_meta 는 RLS 켜진 테이블이라 P0-A(RLS 꺼진 테이블의 anon GRANT 회수) 대상이 아니다.
--    쓰기 차단은 P1-30 관리자 정책이 담당하므로, 판정은 GRANT 가 아니라 아래 RLS 구조로 한다(MAINT-004 정정).
UNION ALL
SELECT '7a. RLS 활성화',
       (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = 'public.kdk_session_meta'::regclass),
       'relrowsecurity=' || (SELECT c.relrowsecurity::text FROM pg_class c WHERE c.oid = 'public.kdk_session_meta'::regclass)
UNION ALL
SELECT '7b. anon·PUBLIC 대상 쓰기 정책 없음',
       NOT EXISTS (SELECT 1 FROM pg_policies p
                    WHERE p.schemaname = 'public' AND p.tablename = 'kdk_session_meta'
                      AND p.cmd IN ('INSERT', 'UPDATE', 'DELETE', 'ALL')
                      AND p.roles && ARRAY['anon', 'public']::name[]),
       'anon·public 쓰기 정책 수=' || (SELECT COUNT(*) FROM pg_policies p
                    WHERE p.schemaname = 'public' AND p.tablename = 'kdk_session_meta'
                      AND p.cmd IN ('INSERT', 'UPDATE', 'DELETE', 'ALL')
                      AND p.roles && ARRAY['anon', 'public']::name[])
UNION ALL
SELECT '7c. 쓰기 정책 = authenticated 전용 · can_manage_kdk() 조건 · anon 상속 없음',
       EXISTS (SELECT 1 FROM pg_policies p
                WHERE p.schemaname = 'public' AND p.tablename = 'kdk_session_meta'
                  AND p.cmd IN ('INSERT', 'UPDATE', 'DELETE', 'ALL'))
       AND NOT EXISTS (SELECT 1 FROM pg_policies p
                        WHERE p.schemaname = 'public' AND p.tablename = 'kdk_session_meta'
                          AND p.cmd IN ('INSERT', 'UPDATE', 'DELETE', 'ALL')
                          AND (p.roles <> ARRAY['authenticated']::name[]
                               OR COALESCE(p.qual, '') || COALESCE(p.with_check, '') NOT ILIKE '%can_manage_kdk%'))
       AND NOT pg_has_role('anon', 'authenticated', 'MEMBER'),
       (SELECT string_agg(p.policyname || '[' || p.cmd || ' · ' || array_to_string(p.roles, ',') || ']', ', ' ORDER BY p.policyname)
          FROM pg_policies p
         WHERE p.schemaname = 'public' AND p.tablename = 'kdk_session_meta'
           AND p.cmd IN ('INSERT', 'UPDATE', 'DELETE', 'ALL'))
         || ' · anon→authenticated 상속=' || pg_has_role('anon', 'authenticated', 'MEMBER')
UNION ALL
SELECT '7d. (참고) 테이블 GRANT — RLS 가 실제 쓰기를 판정',
       true,
       'anon S/I/U/D=' || has_table_privilege('anon', 'public.kdk_session_meta', 'SELECT')
         || '/' || has_table_privilege('anon', 'public.kdk_session_meta', 'INSERT')
         || '/' || has_table_privilege('anon', 'public.kdk_session_meta', 'UPDATE')
         || '/' || has_table_privilege('anon', 'public.kdk_session_meta', 'DELETE')
         || ' · authenticated S/I/U/D=' || has_table_privilege('authenticated', 'public.kdk_session_meta', 'SELECT')
         || '/' || has_table_privilege('authenticated', 'public.kdk_session_meta', 'INSERT')
         || '/' || has_table_privilege('authenticated', 'public.kdk_session_meta', 'UPDATE')
         || '/' || has_table_privilege('authenticated', 'public.kdk_session_meta', 'DELETE')
UNION ALL
SELECT '8. RLS 정책(변경 없음 확인용 목록)',
       true,
       (SELECT string_agg(pol.polname || '(' || CASE pol.polcmd WHEN 'r' THEN 'SELECT' WHEN 'a' THEN 'INSERT'
                 WHEN 'w' THEN 'UPDATE' WHEN 'd' THEN 'DELETE' ELSE 'ALL' END || ')', ', ' ORDER BY pol.polname)
          FROM pg_policy pol WHERE pol.polrelid = 'public.kdk_session_meta'::regclass)
UNION ALL
SELECT '9. Realtime publication 포함',
       EXISTS (SELECT 1 FROM pg_publication_tables
                WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'kdk_session_meta'),
       'supabase_realtime';
