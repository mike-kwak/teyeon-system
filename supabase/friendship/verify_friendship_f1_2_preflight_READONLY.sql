-- ============================================================================
-- verify_friendship_f1_2_preflight_READONLY.sql   (FRIENDSHIP F1.2 적용 전 점검 — 읽기 전용 · 단일 result set)
--   ⚠ SELECT 만. 결과 컬럼: check_name | kind | ok | detail
--     kind = 'auto'    : 자동 판정. 전부 ok=true 여야 migration 진행.
--     kind = 'compare' : 운영자 비교용 기록(ok 는 NULL). post 실행 결과와 같은지 사람이 비교한다.
--   4번: 교체할 함수 3개의 현재 본문이 F1 원본(add_friendship_platform.sql)과 같은지 md5 로 확인한다
--        (줄 끝 CR 은 무시하고 비교). 같아야 rollback_friendship_f1_2_safety.sql 이 운영 상태를 정확히 되돌린다.
-- ============================================================================
WITH f1(name, sig, h) AS (VALUES
  ('friendship_replace_draw',        'public.friendship_replace_draw(uuid,jsonb)',                          '6e8d9f3d7047e84ed9615611c8937064'),
  ('friendship_set_match_cancelled', 'public.friendship_set_match_cancelled(uuid,boolean,text,integer)',   '20173342f8ca642afc7f4e9c9e9feb4b'),
  ('friendship_tg_event_guard',      'public.friendship_tg_event_guard()',                                 'b23a62c5dd73e70324c005416ced331e')),
cur AS (SELECT f1.name, f1.h, md5(replace(p.prosrc, E'\r', '')) AS cur_h
          FROM f1 LEFT JOIN pg_proc p ON p.oid = to_regprocedure(f1.sig)),
tbl(name) AS (VALUES ('friendship_events'), ('friendship_clubs'), ('friendship_players'), ('friendship_courts'),
                     ('friendship_matches'), ('friendship_score_history'), ('friendship_staff'), ('friendship_event_ticks')),
t AS (SELECT name, to_regclass('public.' || name) AS oid FROM tbl),
fn AS (
  SELECT p.oid, p.proname::text AS name,
         has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_x,
         has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_x
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND (p.proname LIKE 'friendship\_%'
        OR p.proname IN ('get_public_friendship_event', 'get_friendship_banners', 'get_admin_friendship_event'))
),
-- 같은 라운드 · 같은 선수가 2경기 이상(취소 경기 제외) — F1.2 이후 대진 교체 · 복원 규칙과 어긋나는 기존 데이터
dup AS (
  SELECT m.event_id, m.round, x.pid, COUNT(*) AS n
    FROM public.friendship_matches m
    CROSS JOIN LATERAL (VALUES (m.t1p1), (m.t1p2), (m.t2p1), (m.t2p2)) AS x(pid)
   WHERE m.status <> 'cancelled'
   GROUP BY m.event_id, m.round, x.pid
  HAVING COUNT(*) > 1
)
SELECT '1. F1 테이블 8개 존재' AS check_name, 'auto' AS kind,
       (SELECT COUNT(*) FROM t WHERE oid IS NOT NULL) = 8 AS ok,
       'exists=' || (SELECT COUNT(*) FROM t WHERE oid IS NOT NULL) AS detail
UNION ALL
SELECT '2. F1.1 적용됨(starts_at · list_staff · save_waiting_match · 상태 전환표 · v11 트리거)', 'auto',
       EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'friendship_events' AND column_name = 'starts_at')
       AND to_regprocedure('public.friendship_list_staff(uuid)') IS NOT NULL
       AND to_regprocedure('public.friendship_save_waiting_match(uuid,uuid,smallint,integer,text,text,jsonb,jsonb,integer,text)') IS NOT NULL
       AND to_regprocedure('public.friendship_status_transition_ok(text,text)') IS NOT NULL
       AND (SELECT COUNT(*) FROM pg_trigger WHERE NOT tgisinternal AND tgname::text IN ('friendship_events_guard_v11', 'friendship_matches_active_guard',
             'friendship_players_guard_v11', 'friendship_clubs_archived_lock', 'friendship_players_archived_lock',
             'friendship_courts_archived_lock', 'friendship_matches_archived_lock')) = 7,
       'v11 triggers=' || (SELECT COUNT(*) FROM pg_trigger WHERE NOT tgisinternal AND tgname::text IN ('friendship_events_guard_v11', 'friendship_matches_active_guard',
             'friendship_players_guard_v11', 'friendship_clubs_archived_lock', 'friendship_players_archived_lock',
             'friendship_courts_archived_lock', 'friendship_matches_archived_lock'))
UNION ALL
SELECT '3. F1.2 미적용(새 RPC · 새 트리거 · 새 트리거 함수 없음)', 'auto',
       to_regprocedure('public.friendship_list_admin_events()') IS NULL
       AND to_regprocedure('public.friendship_tg_match_finished_guard()') IS NULL
       AND NOT EXISTS (SELECT 1 FROM pg_trigger WHERE NOT tgisinternal AND tgname::text = 'friendship_matches_finished_guard'),
       'list_admin_events=' || (to_regprocedure('public.friendship_list_admin_events()') IS NOT NULL)::text
       || ' · finished_guard=' || (to_regprocedure('public.friendship_tg_match_finished_guard()') IS NOT NULL)::text
UNION ALL
SELECT '4. 교체할 함수 3개 = F1 원본(signature 존재 · md5 일치 → rollback 이 정확히 복원)', 'auto',
       NOT EXISTS (SELECT 1 FROM cur WHERE cur_h IS DISTINCT FROM h),
       COALESCE((SELECT string_agg(name || '=' || COALESCE(left(cur_h, 8), '없음'), ',') FROM cur WHERE cur_h IS DISTINCT FROM h), '3개 모두 일치')
UNION ALL
SELECT '5. 교체할 트리거 연결 유지(friendship_events_guard → friendship_tg_event_guard)', 'auto',
       EXISTS (SELECT 1 FROM pg_trigger g WHERE NOT g.tgisinternal AND g.tgname::text = 'friendship_events_guard'
                AND g.tgrelid = 'public.friendship_events'::regclass AND g.tgfoid = to_regprocedure('public.friendship_tg_event_guard()')),
       COALESCE((SELECT g.tgfoid::regprocedure::text FROM pg_trigger g WHERE NOT g.tgisinternal AND g.tgname::text = 'friendship_events_guard'), '트리거 없음')
UNION ALL
SELECT '6. 현재 권한: anon = 공개 RPC 2개만 · authenticated 전용 RPC = 15(F1 13 + F1.1 2)', 'auto',
       (SELECT string_agg(name, ',' ORDER BY name) FROM fn WHERE anon_x) = 'get_friendship_banners,get_public_friendship_event'
       AND (SELECT COUNT(*) FROM fn WHERE auth_x AND NOT anon_x) = 15,
       'anon=' || COALESCE((SELECT string_agg(name, ',' ORDER BY name) FROM fn WHERE anon_x), '-')
       || ' · authenticated-only=' || (SELECT COUNT(*) FROM fn WHERE auth_x AND NOT anon_x)
UNION ALL
SELECT '7. 테이블 보호: RLS ON 8 · anon/authenticated 직접 쓰기 0 · ticks 외 SELECT 0', 'auto',
       NOT EXISTS (SELECT 1 FROM t JOIN pg_class c ON c.oid = t.oid WHERE NOT c.relrowsecurity)
       AND NOT EXISTS (SELECT 1 FROM t, unnest(ARRAY['anon', 'authenticated']) r, unnest(ARRAY['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) pr
                        WHERE t.oid IS NOT NULL AND has_table_privilege(r, t.oid, pr))
       AND NOT EXISTS (SELECT 1 FROM t, unnest(ARRAY['anon', 'authenticated']) r
                        WHERE t.oid IS NOT NULL AND t.name <> 'friendship_event_ticks' AND has_any_column_privilege(r, t.oid, 'SELECT')),
       'rls_off=' || (SELECT COUNT(*) FROM t JOIN pg_class c ON c.oid = t.oid WHERE NOT c.relrowsecurity)
UNION ALL
SELECT '8. Realtime publication: friendship 중 ticks 만', 'auto',
       EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'friendship_event_ticks')
       AND NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public'
                        AND tablename LIKE 'friendship\_%' AND tablename <> 'friendship_event_ticks'),
       COALESCE((SELECT string_agg(tablename::text, ',') FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename LIKE 'friendship\_%'), '-')
UNION ALL
SELECT '9. 새 규칙과 충돌하는 기존 데이터: 같은 라운드 같은 선수 2경기 이상(취소 제외)', 'auto',
       NOT EXISTS (SELECT 1 FROM dup),
       'conflicts=' || (SELECT COUNT(*) FROM dup)
       || COALESCE(' · 예: ' || (SELECT string_agg(e.slug || ' R' || d.round, ', ') FROM (SELECT * FROM dup LIMIT 5) d
                                   JOIN public.friendship_events e ON e.id = d.event_id), '')
UNION ALL
SELECT '10. 새 규칙과 충돌하는 기존 데이터: 종료(finished) 행사에 대기 · 진행 경기', 'auto',
       NOT EXISTS (SELECT 1 FROM public.friendship_matches m JOIN public.friendship_events e ON e.id = m.event_id
                    WHERE e.status = 'finished' AND m.status IN ('waiting', 'playing')),
       'conflicts=' || (SELECT COUNT(*) FROM public.friendship_matches m JOIN public.friendship_events e ON e.id = m.event_id
                    WHERE e.status = 'finished' AND m.status IN ('waiting', 'playing'))
UNION ALL
SELECT '11. 의존: profiles(id, role) · auth.uid()', 'auto',
       EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'role')
       AND to_regprocedure('auth.uid()') IS NOT NULL,
       'profiles.role=' || EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'role')::text
UNION ALL
SELECT '12. (비교) 기존 KDK · TEYEON OPEN · Archive 행 수 — post 결과와 사람이 비교', 'compare', NULL::boolean,
       'matches=' || (SELECT COUNT(*) FROM public.matches)
       || ' · kdk_session_meta=' || (SELECT COUNT(*) FROM public.kdk_session_meta)
       || ' · teyeon_archive_v1=' || (SELECT COUNT(*) FROM public.teyeon_archive_v1)
       || ' · hosted_tournaments=' || (SELECT COUNT(*) FROM public.hosted_tournaments)
UNION ALL
SELECT '13. (비교) friendship 데이터 행 수 — post 결과와 사람이 비교(migration 은 데이터를 만들지 않음)', 'compare', NULL::boolean,
       'events=' || (SELECT COUNT(*) FROM public.friendship_events) || ' · players=' || (SELECT COUNT(*) FROM public.friendship_players)
       || ' · matches=' || (SELECT COUNT(*) FROM public.friendship_matches) || ' · history=' || (SELECT COUNT(*) FROM public.friendship_score_history)
       || ' · staff=' || (SELECT COUNT(*) FROM public.friendship_staff)
       || ' · status=' || COALESCE((SELECT string_agg(status || ':' || n, ',' ORDER BY status) FROM
                          (SELECT status, COUNT(*) n FROM public.friendship_events GROUP BY status) s), '-');
