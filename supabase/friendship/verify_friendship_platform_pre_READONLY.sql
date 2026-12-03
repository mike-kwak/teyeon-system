-- ============================================================================
-- verify_friendship_platform_pre_READONLY.sql   (FRIENDSHIP-002 적용 전 점검 — 읽기 전용 · 단일 result set)
--   ⚠ SELECT 만. 결과 컬럼: check_name | ok | detail.  전부 ok=true 여야 migration 진행.
--   "char" 컬럼은 문자열 연결 전 ::text 변환.
-- ============================================================================
SELECT '1. friendship_* 테이블 없음(신규 적용)' AS check_name,
       NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                    WHERE n.nspname = 'public' AND c.relname LIKE 'friendship\_%') AS ok,
       COALESCE((SELECT string_agg(c.relname::text, ',') FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                  WHERE n.nspname = 'public' AND c.relname LIKE 'friendship\_%'), '없음') AS detail
UNION ALL
SELECT '2. friendship 함수 이름 충돌 없음',
       NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                    WHERE n.nspname = 'public' AND (p.proname LIKE 'friendship\_%'
                      OR p.proname IN ('get_public_friendship_event', 'get_friendship_banners', 'get_admin_friendship_event'))),
       COALESCE((SELECT string_agg(p.proname::text, ',') FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                  WHERE n.nspname = 'public' AND (p.proname LIKE 'friendship\_%'
                    OR p.proname IN ('get_public_friendship_event', 'get_friendship_banners', 'get_admin_friendship_event'))), '없음')
UNION ALL
SELECT '3. 의존: public.profiles(id, role)',
       EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'role')
       AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'id'),
       'profiles.id/role'
UNION ALL
SELECT '4. 의존: public.members(id uuid PK)',
       EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conrelid = to_regclass('public.members') AND c.contype = 'p'),
       COALESCE((SELECT format_type(a.atttypid, a.atttypmod) FROM pg_attribute a
                  WHERE a.attrelid = to_regclass('public.members') AND a.attname = 'id'), '-')
UNION ALL
SELECT '5. 의존: auth.uid() · gen_random_uuid()',
       to_regprocedure('auth.uid()') IS NOT NULL AND to_regprocedure('gen_random_uuid()') IS NOT NULL,
       'auth.uid=' || (to_regprocedure('auth.uid()') IS NOT NULL)::text || ' · gen_random_uuid=' || (to_regprocedure('gen_random_uuid()') IS NOT NULL)::text
UNION ALL
SELECT '6. 의존: supabase_realtime publication',
       EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime'), 'supabase_realtime'
UNION ALL
SELECT '7. 의존: hashtextextended(advisory lock 키)',
       to_regprocedure('hashtextextended(text,bigint)') IS NOT NULL, 'pg ' || current_setting('server_version')
UNION ALL
SELECT '8. (참고) 기존 KDK · TEYEON OPEN · Archive 행 수(적용 후 불변 비교용)',
       true,
       'matches=' || (SELECT COUNT(*) FROM public.matches)
       || ' · kdk_session_meta=' || (SELECT COUNT(*) FROM public.kdk_session_meta)
       || ' · teyeon_archive_v1=' || (SELECT COUNT(*) FROM public.teyeon_archive_v1)
       || ' · hosted_tournaments=' || (SELECT COUNT(*) FROM public.hosted_tournaments);
