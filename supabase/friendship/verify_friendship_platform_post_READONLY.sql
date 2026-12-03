-- ============================================================================
-- verify_friendship_platform_post_READONLY.sql   (FRIENDSHIP-002 적용 후 검증 — 읽기 전용 · 단일 result set)
--   ⚠ SELECT 만. 결과 컬럼: check_name | ok | detail.  전부 ok=true 여야 정상.
--   "char" 컬럼(relkind · polcmd · prosecdef 등)은 문자열 연결 전 ::text 변환.
-- ============================================================================
WITH tbl(name) AS (VALUES ('friendship_events'), ('friendship_clubs'), ('friendship_players'), ('friendship_courts'),
                          ('friendship_matches'), ('friendship_score_history'), ('friendship_staff'), ('friendship_event_ticks')),
t AS (SELECT name, to_regclass('public.' || name) AS oid FROM tbl),
fn AS (
  SELECT p.oid, p.proname::text AS name, p.prosecdef AS secdef, p.proconfig,
         has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_x,
         has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_x
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND (p.proname LIKE 'friendship\_%'
        OR p.proname IN ('get_public_friendship_event', 'get_friendship_banners', 'get_admin_friendship_event'))
)
SELECT '1. 테이블 8개 존재' AS check_name,
       (SELECT COUNT(*) FROM t WHERE oid IS NOT NULL) = 8 AS ok,
       'exists=' || (SELECT COUNT(*) FROM t WHERE oid IS NOT NULL) AS detail
UNION ALL
SELECT '2. 8개 모두 RLS ON',
       NOT EXISTS (SELECT 1 FROM t JOIN pg_class c ON c.oid = t.oid WHERE NOT c.relrowsecurity),
       COALESCE((SELECT string_agg(t.name, ',') FROM t JOIN pg_class c ON c.oid = t.oid WHERE NOT c.relrowsecurity), 'all on')
UNION ALL
SELECT '3. anon/authenticated 직접 쓰기·삭제·TRUNCATE 없음(8개 테이블)',
       NOT EXISTS (SELECT 1 FROM t, unnest(ARRAY['anon', 'authenticated']) r, unnest(ARRAY['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) pr
                    WHERE t.oid IS NOT NULL AND has_table_privilege(r, t.oid, pr)),
       COALESCE((SELECT string_agg(t.name || ':' || r || ':' || pr, ',') FROM t, unnest(ARRAY['anon', 'authenticated']) r,
                         unnest(ARRAY['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) pr
                  WHERE t.oid IS NOT NULL AND has_table_privilege(r, t.oid, pr)), '없음')
UNION ALL
SELECT '4. anon/authenticated SELECT 는 ticks 만(점수 · 개인정보 테이블 직접 조회 불가)',
       NOT EXISTS (SELECT 1 FROM t, unnest(ARRAY['anon', 'authenticated']) r
                    WHERE t.oid IS NOT NULL AND t.name <> 'friendship_event_ticks'
                      AND (has_table_privilege(r, t.oid, 'SELECT') OR has_any_column_privilege(r, t.oid, 'SELECT')))
       AND has_column_privilege('anon', 'public.friendship_event_ticks', 'version', 'SELECT'),
       'ticks anon SELECT(version)=' || has_column_privilege('anon', 'public.friendship_event_ticks', 'version', 'SELECT')::text
UNION ALL
SELECT '5. 정책은 ticks SELECT 1개뿐',
       (SELECT COUNT(*) FROM pg_policy pol JOIN t ON t.oid = pol.polrelid) = 1
       AND EXISTS (SELECT 1 FROM pg_policy pol WHERE pol.polrelid = to_regclass('public.friendship_event_ticks') AND pol.polcmd::text = 'r'),
       COALESCE((SELECT string_agg(pol.polname::text || '(' || pol.polcmd::text || ')', ',') FROM pg_policy pol JOIN t ON t.oid = pol.polrelid), '-')
UNION ALL
SELECT '6. 진행 중 코트 중복 차단 unique index',
       EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'friendship_matches_playing_court_uniq'
                AND indexdef ILIKE '%where (status = ''playing''::text)%'),
       'friendship_matches_playing_court_uniq'
UNION ALL
SELECT '7. 경기 무결성 트리거(guard) · 코트/행사/선수 보호 트리거',
       (SELECT COUNT(*) FROM pg_trigger WHERE NOT tgisinternal AND tgname::text IN
         ('friendship_matches_guard', 'friendship_courts_guard', 'friendship_events_guard', 'friendship_players_guard')) = 4,
       'guard triggers=' || (SELECT COUNT(*) FROM pg_trigger WHERE NOT tgisinternal AND tgname::text IN
         ('friendship_matches_guard', 'friendship_courts_guard', 'friendship_events_guard', 'friendship_players_guard'))
UNION ALL
SELECT '8. 행사 간 참조 차단 복합 FK(경기→선수 4 · 경기→코트 · 선수→클럽)',
       (SELECT COUNT(*) FROM pg_constraint WHERE contype = 'f' AND array_length(conkey, 1) = 2
          AND conrelid IN (to_regclass('public.friendship_matches'), to_regclass('public.friendship_players'))) = 6,
       'composite FK=' || (SELECT COUNT(*) FROM pg_constraint WHERE contype = 'f' AND array_length(conkey, 1) = 2
          AND conrelid IN (to_regclass('public.friendship_matches'), to_regclass('public.friendship_players')))
UNION ALL
SELECT '9. SECURITY DEFINER 함수 전부 search_path 고정',
       NOT EXISTS (SELECT 1 FROM fn WHERE secdef AND NOT (array_to_string(proconfig, ',') ILIKE '%search_path=public, pg_temp%')),
       COALESCE((SELECT string_agg(name, ',') FROM fn WHERE secdef AND NOT (array_to_string(proconfig, ',') ILIKE '%search_path=public, pg_temp%')), 'all pinned')
UNION ALL
SELECT '10. anon EXECUTE = 공개 RPC 2개만',
       (SELECT string_agg(name, ',' ORDER BY name) FROM fn WHERE anon_x) = 'get_friendship_banners,get_public_friendship_event',
       COALESCE((SELECT string_agg(name, ',' ORDER BY name) FROM fn WHERE anon_x), '-')
UNION ALL
SELECT '11. 내부 함수(ranking · club_scores · can_* · is_full_admin · bump_tick · lock_event · status_allows · tg_*) EXECUTE 미부여',
       NOT EXISTS (SELECT 1 FROM fn WHERE (anon_x OR auth_x) AND (name IN ('friendship_ranking', 'friendship_club_scores',
                    'friendship_can_manage', 'friendship_can_score', 'friendship_is_full_admin', 'friendship_bump_tick', 'friendship_lock_event', 'friendship_status_allows') OR name LIKE 'friendship\_tg\_%')),
       COALESCE((SELECT string_agg(name, ',') FROM fn WHERE (anon_x OR auth_x) AND (name IN ('friendship_ranking', 'friendship_club_scores',
                    'friendship_can_manage', 'friendship_can_score', 'friendship_is_full_admin', 'friendship_bump_tick', 'friendship_lock_event', 'friendship_status_allows') OR name LIKE 'friendship\_tg\_%')), '없음')
UNION ALL
SELECT '12. 운영 RPC 는 authenticated 만(anon 불가)',
       NOT EXISTS (SELECT 1 FROM fn WHERE anon_x AND name NOT IN ('get_public_friendship_event', 'get_friendship_banners'))
       AND (SELECT COUNT(*) FROM fn WHERE auth_x AND NOT anon_x) = 13,
       'authenticated-only RPC=' || (SELECT COUNT(*) FROM fn WHERE auth_x AND NOT anon_x)
UNION ALL
SELECT '13. Realtime publication: ticks 포함 · 다른 friendship 테이블 미포함',
       EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'friendship_event_ticks')
       AND NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public'
                        AND tablename LIKE 'friendship\_%' AND tablename <> 'friendship_event_ticks'),
       COALESCE((SELECT string_agg(tablename::text, ',') FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename LIKE 'friendship\_%'), '-')
UNION ALL
SELECT '14. (참고) 기존 KDK · TEYEON OPEN · Archive 행 수 — 적용 전 값과 같아야 함',
       true,
       'matches=' || (SELECT COUNT(*) FROM public.matches)
       || ' · kdk_session_meta=' || (SELECT COUNT(*) FROM public.kdk_session_meta)
       || ' · teyeon_archive_v1=' || (SELECT COUNT(*) FROM public.teyeon_archive_v1)
       || ' · hosted_tournaments=' || (SELECT COUNT(*) FROM public.hosted_tournaments)
UNION ALL
SELECT '15. (참고) friendship 데이터 행 수(적용 직후 0)',
       true,
       'events=' || (SELECT COUNT(*) FROM public.friendship_events) || ' · players=' || (SELECT COUNT(*) FROM public.friendship_players)
       || ' · matches=' || (SELECT COUNT(*) FROM public.friendship_matches);
