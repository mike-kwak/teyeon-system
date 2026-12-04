-- ============================================================================
-- verify_friendship_f1_2_post_READONLY.sql   (FRIENDSHIP F1.2 적용 후 검증 — 읽기 전용 · 단일 result set)
--   ⚠ SELECT 만. 결과 컬럼: check_name | kind | ok | detail
--     kind = 'auto'    : 자동 판정. 전부 ok=true 여야 정상.
--     kind = 'compare' : 운영자 비교용 기록(ok 는 NULL). preflight 13 · 12 번 값과 같아야 한다(사람이 비교).
--   ⚠ F1.1 post(verify_friendship_f1_1_post_READONLY.sql) 7번은 'authenticated 전용 RPC = 15' 를 본다.
--     F1.2 적용 후에는 16 이 정상이다(이 파일 6번). F1.1 post 의 그 밖 항목은 그대로 ok 여야 한다.
-- ============================================================================
WITH f12(name, sig, h) AS (VALUES
  ('friendship_replace_draw',            'public.friendship_replace_draw(uuid,jsonb)',                        'c6e6fa6eedd4e0eb244e80ccb2fd6b31'),
  ('friendship_set_match_cancelled',     'public.friendship_set_match_cancelled(uuid,boolean,text,integer)', 'a820731cf15ad75a4bfeddae317f4f44'),
  ('friendship_tg_event_guard',          'public.friendship_tg_event_guard()',                               '5253764776a2a4fdce24e879fc6c7607'),
  ('friendship_tg_match_finished_guard', 'public.friendship_tg_match_finished_guard()',                      '896b1956aeed054276d79349a76a108b'),
  ('friendship_list_admin_events',       'public.friendship_list_admin_events()',                            '20fa63044f9c459fa1f0ca4982da9368')),
cur AS (SELECT f12.name, f12.h, md5(replace(p.prosrc, E'\r', '')) AS cur_h
          FROM f12 LEFT JOIN pg_proc p ON p.oid = to_regprocedure(f12.sig)),
tbl(name) AS (VALUES ('friendship_events'), ('friendship_clubs'), ('friendship_players'), ('friendship_courts'),
                     ('friendship_matches'), ('friendship_score_history'), ('friendship_staff'), ('friendship_event_ticks')),
t AS (SELECT name, to_regclass('public.' || name) AS oid FROM tbl),
fn AS (
  SELECT p.oid, p.proname::text AS name, p.prosecdef AS secdef, p.proconfig, p.prosrc, p.provolatile,
         has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_x,
         has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_x,
         has_function_privilege('public', p.oid, 'EXECUTE') AS public_x
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND (p.proname LIKE 'friendship\_%'
        OR p.proname IN ('get_public_friendship_event', 'get_friendship_banners', 'get_admin_friendship_event'))
)
SELECT '1. F1.2 함수 5개 본문 = F1.2 파일(md5)' AS check_name, 'auto' AS kind,
       NOT EXISTS (SELECT 1 FROM cur WHERE cur_h IS DISTINCT FROM h) AS ok,
       COALESCE((SELECT string_agg(name || '=' || COALESCE(left(cur_h, 8), '없음'), ',') FROM cur WHERE cur_h IS DISTINCT FROM h), '5개 모두 일치') AS detail
UNION ALL
SELECT '2. 교체 함수 표식(H1 라운드 중복 · H2 복원 검사 · H3 종료 취소)', 'auto',
       EXISTS (SELECT 1 FROM fn WHERE name = 'friendship_replace_draw' AND prosrc LIKE '%player_round_conflict%' AND prosrc LIKE '%F1.2(H1)%')
       AND EXISTS (SELECT 1 FROM fn WHERE name = 'friendship_set_match_cancelled' AND prosrc LIKE '%player_round_conflict%' AND prosrc LIKE '%''restore''%')
       AND EXISTS (SELECT 1 FROM fn WHERE name = 'friendship_tg_event_guard' AND prosrc LIKE '%old.status <> ''finished''%'),
       'replace_draw=' || EXISTS (SELECT 1 FROM fn WHERE name = 'friendship_replace_draw' AND prosrc LIKE '%player_round_conflict%')::text
       || ' · set_match_cancelled=' || EXISTS (SELECT 1 FROM fn WHERE name = 'friendship_set_match_cancelled' AND prosrc LIKE '%player_round_conflict%')::text
       || ' · tg_event_guard=' || EXISTS (SELECT 1 FROM fn WHERE name = 'friendship_tg_event_guard' AND prosrc LIKE '%old.status <> ''finished''%')::text
UNION ALL
SELECT '3. 새 트리거 friendship_matches_finished_guard 존재 · 활성 · 기존 행사 보호 트리거 연결 유지', 'auto',
       EXISTS (SELECT 1 FROM pg_trigger g WHERE NOT g.tgisinternal AND g.tgname::text = 'friendship_matches_finished_guard'
                AND g.tgrelid = 'public.friendship_matches'::regclass AND g.tgenabled::text = 'O'
                AND g.tgfoid = to_regprocedure('public.friendship_tg_match_finished_guard()'))
       AND EXISTS (SELECT 1 FROM pg_trigger g WHERE NOT g.tgisinternal AND g.tgname::text = 'friendship_events_guard'
                AND g.tgenabled::text = 'O' AND g.tgfoid = to_regprocedure('public.friendship_tg_event_guard()')),
       'finished_guard=' || EXISTS (SELECT 1 FROM pg_trigger WHERE NOT tgisinternal AND tgname::text = 'friendship_matches_finished_guard')::text
UNION ALL
SELECT '4. F1 guard 트리거 4개 · F1.1 트리거 7개 유지', 'auto',
       (SELECT COUNT(*) FROM pg_trigger WHERE NOT tgisinternal AND tgenabled::text = 'O' AND tgname::text IN
         ('friendship_matches_guard', 'friendship_courts_guard', 'friendship_events_guard', 'friendship_players_guard')) = 4
       AND (SELECT COUNT(*) FROM pg_trigger WHERE NOT tgisinternal AND tgenabled::text = 'O' AND tgname::text IN
         ('friendship_events_guard_v11', 'friendship_matches_active_guard', 'friendship_players_guard_v11', 'friendship_clubs_archived_lock',
          'friendship_players_archived_lock', 'friendship_courts_archived_lock', 'friendship_matches_archived_lock')) = 7,
       'F1=' || (SELECT COUNT(*) FROM pg_trigger WHERE NOT tgisinternal AND tgname::text IN
         ('friendship_matches_guard', 'friendship_courts_guard', 'friendship_events_guard', 'friendship_players_guard'))
       || ' · F1.1=' || (SELECT COUNT(*) FROM pg_trigger WHERE NOT tgisinternal AND tgname::text IN
         ('friendship_events_guard_v11', 'friendship_matches_active_guard', 'friendship_players_guard_v11', 'friendship_clubs_archived_lock',
          'friendship_players_archived_lock', 'friendship_courts_archived_lock', 'friendship_matches_archived_lock'))
UNION ALL
SELECT '5. 새 RPC friendship_list_admin_events: SECURITY DEFINER · search_path 고정 · STABLE · anon/PUBLIC 실행 불가 · authenticated 실행', 'auto',
       EXISTS (SELECT 1 FROM fn WHERE name = 'friendship_list_admin_events' AND secdef AND provolatile = 's'
                AND array_to_string(proconfig, ',') ILIKE '%search_path=public, pg_temp%'
                AND NOT anon_x AND NOT public_x AND auth_x),
       COALESCE((SELECT 'definer=' || secdef::text || ' · stable=' || (provolatile = 's')::text || ' · anon=' || anon_x::text
                        || ' · public=' || public_x::text || ' · authenticated=' || auth_x::text
                   FROM fn WHERE name = 'friendship_list_admin_events'), '함수 없음')
UNION ALL
SELECT '6. anon EXECUTE = 공개 RPC 2개만 · authenticated 전용 RPC = 16(F1 13 + F1.1 2 + F1.2 1)', 'auto',
       (SELECT string_agg(name, ',' ORDER BY name) FROM fn WHERE anon_x) = 'get_friendship_banners,get_public_friendship_event'
       AND (SELECT COUNT(*) FROM fn WHERE auth_x AND NOT anon_x) = 16,
       'anon=' || COALESCE((SELECT string_agg(name, ',' ORDER BY name) FROM fn WHERE anon_x), '-')
       || ' · authenticated-only=' || (SELECT COUNT(*) FROM fn WHERE auth_x AND NOT anon_x)
UNION ALL
SELECT '7. 내부 함수 · 트리거 함수 EXECUTE 미부여(tg_* · can_* · ranking · lock · tick · status_*)', 'auto',
       NOT EXISTS (SELECT 1 FROM fn WHERE (anon_x OR auth_x) AND (name IN ('friendship_ranking', 'friendship_club_scores',
                    'friendship_can_manage', 'friendship_can_score', 'friendship_is_full_admin', 'friendship_bump_tick', 'friendship_lock_event',
                    'friendship_status_allows', 'friendship_status_transition_ok') OR name LIKE 'friendship\_tg\_%')),
       COALESCE((SELECT string_agg(name, ',') FROM fn WHERE (anon_x OR auth_x) AND (name IN ('friendship_ranking', 'friendship_club_scores',
                    'friendship_can_manage', 'friendship_can_score', 'friendship_is_full_admin', 'friendship_bump_tick', 'friendship_lock_event',
                    'friendship_status_allows', 'friendship_status_transition_ok') OR name LIKE 'friendship\_tg\_%')), '없음')
UNION ALL
SELECT '8. SECURITY DEFINER 함수 전부 search_path 고정', 'auto',
       NOT EXISTS (SELECT 1 FROM fn WHERE secdef AND NOT (array_to_string(proconfig, ',') ILIKE '%search_path=public, pg_temp%')),
       COALESCE((SELECT string_agg(name, ',') FROM fn WHERE secdef AND NOT (array_to_string(proconfig, ',') ILIKE '%search_path=public, pg_temp%')), 'all pinned')
UNION ALL
SELECT '9. 테이블 보호 유지: RLS ON 8 · 직접 쓰기 권한 0 · ticks 외 SELECT 0 · 정책 1(ticks SELECT)', 'auto',
       NOT EXISTS (SELECT 1 FROM t JOIN pg_class c ON c.oid = t.oid WHERE NOT c.relrowsecurity)
       AND NOT EXISTS (SELECT 1 FROM t, unnest(ARRAY['anon', 'authenticated']) r, unnest(ARRAY['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) pr
                        WHERE t.oid IS NOT NULL AND has_table_privilege(r, t.oid, pr))
       AND NOT EXISTS (SELECT 1 FROM t, unnest(ARRAY['anon', 'authenticated']) r
                        WHERE t.oid IS NOT NULL AND t.name <> 'friendship_event_ticks' AND has_any_column_privilege(r, t.oid, 'SELECT'))
       AND (SELECT COUNT(*) FROM pg_policy pol JOIN t ON t.oid = pol.polrelid) = 1,
       'policies=' || (SELECT COUNT(*) FROM pg_policy pol JOIN t ON t.oid = pol.polrelid)
UNION ALL
SELECT '10. Realtime publication: friendship 중 ticks 만', 'auto',
       EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'friendship_event_ticks')
       AND NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public'
                        AND tablename LIKE 'friendship\_%' AND tablename <> 'friendship_event_ticks'),
       COALESCE((SELECT string_agg(tablename::text, ',') FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename LIKE 'friendship\_%'), '-')
UNION ALL
SELECT '11. 새 테이블 · 컬럼 없음(friendship 테이블 8개 · 컬럼 수 F1.1 과 같음: events 21 · matches 20 · history 15)', 'auto',
       (SELECT COUNT(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname LIKE 'friendship\_%') = 8
       AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'friendship_events') = 21
       AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'friendship_matches') = 20
       AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'friendship_score_history') = 15,
       'tables=' || (SELECT COUNT(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                      WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname LIKE 'friendship\_%')
       || ' · events cols=' || (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'friendship_events')
       || ' · matches cols=' || (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'friendship_matches')
       || ' · history cols=' || (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'friendship_score_history')
UNION ALL
SELECT '12. (비교) 기존 KDK · TEYEON OPEN · Archive 행 수 — preflight 12번과 같아야 함(사람이 비교)', 'compare', NULL::boolean,
       'matches=' || (SELECT COUNT(*) FROM public.matches)
       || ' · kdk_session_meta=' || (SELECT COUNT(*) FROM public.kdk_session_meta)
       || ' · teyeon_archive_v1=' || (SELECT COUNT(*) FROM public.teyeon_archive_v1)
       || ' · hosted_tournaments=' || (SELECT COUNT(*) FROM public.hosted_tournaments)
UNION ALL
SELECT '13. (비교) friendship 데이터 행 수 — preflight 13번과 같아야 함(사람이 비교 · migration 은 데이터를 만들지 않음)', 'compare', NULL::boolean,
       'events=' || (SELECT COUNT(*) FROM public.friendship_events) || ' · players=' || (SELECT COUNT(*) FROM public.friendship_players)
       || ' · matches=' || (SELECT COUNT(*) FROM public.friendship_matches) || ' · history=' || (SELECT COUNT(*) FROM public.friendship_score_history)
       || ' · staff=' || (SELECT COUNT(*) FROM public.friendship_staff)
       || ' · status=' || COALESCE((SELECT string_agg(status || ':' || n, ',' ORDER BY status) FROM
                          (SELECT status, COUNT(*) n FROM public.friendship_events GROUP BY status) s), '-');
