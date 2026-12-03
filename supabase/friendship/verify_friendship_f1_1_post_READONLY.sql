-- ============================================================================
-- verify_friendship_f1_1_post_READONLY.sql   (FRIENDSHIP F1.1 적용 후 검증 — 읽기 전용 · 단일 result set)
--   ⚠ SELECT 만. 결과 컬럼: check_name | ok | detail.  전부 ok=true 여야 정상.
--   ⚠ F1 의 post 검증(verify_friendship_platform_post_READONLY.sql) 12번은 'authenticated 전용 RPC = 13' 을 본다.
--     F1.1 적용 후에는 15 가 정상이다(이 파일 7번). 그 밖의 F1 post 항목은 그대로 ok 여야 한다.
-- ============================================================================
WITH tbl(name) AS (VALUES ('friendship_events'), ('friendship_clubs'), ('friendship_players'), ('friendship_courts'),
                          ('friendship_matches'), ('friendship_score_history'), ('friendship_staff'), ('friendship_event_ticks')),
t AS (SELECT name, to_regclass('public.' || name) AS oid FROM tbl),
fn AS (
  SELECT p.oid, p.proname::text AS name, p.prosecdef AS secdef, p.proconfig, p.prosrc,
         has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_x,
         has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_x
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND (p.proname LIKE 'friendship\_%'
        OR p.proname IN ('get_public_friendship_event', 'get_friendship_banners', 'get_admin_friendship_event'))
),
trg(name, tbl) AS (VALUES ('friendship_events_guard_v11', 'friendship_events'), ('friendship_matches_active_guard', 'friendship_matches'),
                          ('friendship_players_guard_v11', 'friendship_players'), ('friendship_clubs_archived_lock', 'friendship_clubs'),
                          ('friendship_players_archived_lock', 'friendship_players'), ('friendship_courts_archived_lock', 'friendship_courts'),
                          ('friendship_matches_archived_lock', 'friendship_matches'))
SELECT '1. G1 starts_at 컬럼 · 서울 날짜 일치 제약' AS check_name,
       EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'friendship_events'
                AND column_name = 'starts_at' AND data_type = 'timestamp with time zone')
       AND EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.friendship_events'::regclass
                    AND conname = 'friendship_events_starts_at_date_chk' AND pg_get_constraintdef(oid) ILIKE '%Asia/Seoul%') AS ok,
       COALESCE((SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'public.friendship_events'::regclass
                  AND conname = 'friendship_events_starts_at_date_chk'), '제약 없음') AS detail
UNION ALL
SELECT '2. G16 이력: detail 컬럼 · action 에 draw_add/draw_edit 포함(기존 6종 유지)',
       EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'friendship_score_history' AND column_name = 'detail')
       AND (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'public.friendship_score_history'::regclass
             AND conname = 'friendship_score_history_action_check') ~ 'start.*return.*complete.*amend.*cancel.*restore.*draw_add.*draw_edit',
       COALESCE((SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'public.friendship_score_history'::regclass
                  AND conname = 'friendship_score_history_action_check'), '-')
UNION ALL
SELECT '3. 새 트리거 7개 존재 · 활성(G4 · G5 · G17)',
       (SELECT COUNT(*) FROM trg JOIN pg_trigger g ON g.tgname::text = trg.name AND g.tgrelid = to_regclass('public.' || trg.tbl)
         WHERE NOT g.tgisinternal AND g.tgenabled::text = 'O') = 7,
       'enabled=' || (SELECT COUNT(*) FROM trg JOIN pg_trigger g ON g.tgname::text = trg.name AND g.tgrelid = to_regclass('public.' || trg.tbl)
         WHERE NOT g.tgisinternal AND g.tgenabled::text = 'O')
       || ' · 누락=' || COALESCE((SELECT string_agg(trg.name, ',') FROM trg WHERE NOT EXISTS (
            SELECT 1 FROM pg_trigger g WHERE g.tgname::text = trg.name AND g.tgrelid = to_regclass('public.' || trg.tbl))), '없음')
UNION ALL
SELECT '4. F1 트리거 4개 유지(guard)',
       (SELECT COUNT(*) FROM pg_trigger WHERE NOT tgisinternal AND tgname::text IN
         ('friendship_matches_guard', 'friendship_courts_guard', 'friendship_events_guard', 'friendship_players_guard')) = 4,
       'F1 guard triggers=' || (SELECT COUNT(*) FROM pg_trigger WHERE NOT tgisinternal AND tgname::text IN
         ('friendship_matches_guard', 'friendship_courts_guard', 'friendship_events_guard', 'friendship_players_guard'))
UNION ALL
SELECT '5. 새 RPC 2개(list_staff · save_waiting_match) SECURITY DEFINER',
       (SELECT COUNT(*) FROM fn WHERE name IN ('friendship_list_staff', 'friendship_save_waiting_match') AND secdef) = 2,
       COALESCE((SELECT string_agg(name || '(definer=' || secdef::text || ')', ',') FROM fn
                  WHERE name IN ('friendship_list_staff', 'friendship_save_waiting_match')), '없음')
UNION ALL
SELECT '6. 교체 RPC 5개가 F1.1 본문(표식 확인)',
       EXISTS (SELECT 1 FROM fn WHERE name = 'friendship_update_event' AND prosrc LIKE '%unfinished_matches%' AND prosrc LIKE '%archive_requires_full_admin%' AND prosrc LIKE '%starts_at_date_mismatch%' AND prosrc LIKE '%has_progress_matches%')
       AND EXISTS (SELECT 1 FROM fn WHERE name = 'friendship_tg_event_guard_v11' AND prosrc LIKE '%(''playing'', ''complete'')%')
       AND EXISTS (SELECT 1 FROM fn WHERE name = 'friendship_upsert_players' AND prosrc LIKE '%deactivate_blocked%')
       AND EXISTS (SELECT 1 FROM fn WHERE name = 'friendship_start_match' AND prosrc LIKE '%inactive_player%')
       AND EXISTS (SELECT 1 FROM fn WHERE name = 'get_public_friendship_event' AND prosrc LIKE '%''event_id'', e.id%' AND prosrc LIKE '%''starts_at''%')
       AND EXISTS (SELECT 1 FROM fn WHERE name = 'get_admin_friendship_event' AND prosrc LIKE '%ranking_groups%' AND prosrc LIKE '%is_full_admin%' AND prosrc LIKE '%staff_role%'),
       'update_event=' || EXISTS (SELECT 1 FROM fn WHERE name = 'friendship_update_event' AND prosrc LIKE '%unfinished_matches%')::text
       || ' · upsert_players=' || EXISTS (SELECT 1 FROM fn WHERE name = 'friendship_upsert_players' AND prosrc LIKE '%deactivate_blocked%')::text
       || ' · start_match=' || EXISTS (SELECT 1 FROM fn WHERE name = 'friendship_start_match' AND prosrc LIKE '%inactive_player%')::text
       || ' · get_public=' || EXISTS (SELECT 1 FROM fn WHERE name = 'get_public_friendship_event' AND prosrc LIKE '%''event_id'', e.id%')::text
       || ' · get_admin=' || EXISTS (SELECT 1 FROM fn WHERE name = 'get_admin_friendship_event' AND prosrc LIKE '%ranking_groups%')::text
UNION ALL
SELECT '7. anon EXECUTE = 공개 RPC 2개만 · authenticated 전용 RPC = 15(F1 13 + F1.1 2)',
       (SELECT string_agg(name, ',' ORDER BY name) FROM fn WHERE anon_x) = 'get_friendship_banners,get_public_friendship_event'
       AND (SELECT COUNT(*) FROM fn WHERE auth_x AND NOT anon_x) = 15,
       'anon=' || COALESCE((SELECT string_agg(name, ',' ORDER BY name) FROM fn WHERE anon_x), '-')
       || ' · authenticated-only=' || (SELECT COUNT(*) FROM fn WHERE auth_x AND NOT anon_x)
UNION ALL
SELECT '8. 내부 함수 EXECUTE 미부여(transition_ok · tg_* · ranking · club_scores · can_* · lock · tick · status_allows)',
       NOT EXISTS (SELECT 1 FROM fn WHERE (anon_x OR auth_x) AND (name IN ('friendship_ranking', 'friendship_club_scores',
                    'friendship_can_manage', 'friendship_can_score', 'friendship_is_full_admin', 'friendship_bump_tick', 'friendship_lock_event',
                    'friendship_status_allows', 'friendship_status_transition_ok') OR name LIKE 'friendship\_tg\_%')),
       COALESCE((SELECT string_agg(name, ',') FROM fn WHERE (anon_x OR auth_x) AND (name IN ('friendship_ranking', 'friendship_club_scores',
                    'friendship_can_manage', 'friendship_can_score', 'friendship_is_full_admin', 'friendship_bump_tick', 'friendship_lock_event',
                    'friendship_status_allows', 'friendship_status_transition_ok') OR name LIKE 'friendship\_tg\_%')), '없음')
UNION ALL
SELECT '9. SECURITY DEFINER 함수 전부 search_path 고정',
       NOT EXISTS (SELECT 1 FROM fn WHERE secdef AND NOT (array_to_string(proconfig, ',') ILIKE '%search_path=public, pg_temp%')),
       COALESCE((SELECT string_agg(name, ',') FROM fn WHERE secdef AND NOT (array_to_string(proconfig, ',') ILIKE '%search_path=public, pg_temp%')), 'all pinned')
UNION ALL
SELECT '10. 테이블 보호 유지: RLS ON 8 · 직접 쓰기 권한 0 · 정책 1(ticks SELECT)',
       NOT EXISTS (SELECT 1 FROM t JOIN pg_class c ON c.oid = t.oid WHERE NOT c.relrowsecurity)
       AND NOT EXISTS (SELECT 1 FROM t, unnest(ARRAY['anon', 'authenticated']) r, unnest(ARRAY['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) pr
                        WHERE t.oid IS NOT NULL AND has_table_privilege(r, t.oid, pr))
       AND NOT EXISTS (SELECT 1 FROM t, unnest(ARRAY['anon', 'authenticated']) r
                        WHERE t.oid IS NOT NULL AND t.name <> 'friendship_event_ticks' AND has_any_column_privilege(r, t.oid, 'SELECT'))
       AND (SELECT COUNT(*) FROM pg_policy pol JOIN t ON t.oid = pol.polrelid) = 1,
       'policies=' || (SELECT COUNT(*) FROM pg_policy pol JOIN t ON t.oid = pol.polrelid)
UNION ALL
SELECT '11. Realtime publication: ticks 만',
       EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'friendship_event_ticks')
       AND NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public'
                        AND tablename LIKE 'friendship\_%' AND tablename <> 'friendship_event_ticks'),
       COALESCE((SELECT string_agg(tablename::text, ',') FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename LIKE 'friendship\_%'), '-')
UNION ALL
SELECT '12. (참고) 기존 KDK · TEYEON OPEN · Archive 행 수 — preflight 값과 같아야 함',
       true,
       'matches=' || (SELECT COUNT(*) FROM public.matches)
       || ' · kdk_session_meta=' || (SELECT COUNT(*) FROM public.kdk_session_meta)
       || ' · teyeon_archive_v1=' || (SELECT COUNT(*) FROM public.teyeon_archive_v1)
       || ' · hosted_tournaments=' || (SELECT COUNT(*) FROM public.hosted_tournaments)
UNION ALL
SELECT '13. (참고) friendship 데이터 행 수 — preflight 값과 같아야 함(migration 은 데이터를 만들지 않음)',
       true,
       'events=' || (SELECT COUNT(*) FROM public.friendship_events) || ' · players=' || (SELECT COUNT(*) FROM public.friendship_players)
       || ' · matches=' || (SELECT COUNT(*) FROM public.friendship_matches) || ' · history=' || (SELECT COUNT(*) FROM public.friendship_score_history)
       || ' · staff=' || (SELECT COUNT(*) FROM public.friendship_staff);
