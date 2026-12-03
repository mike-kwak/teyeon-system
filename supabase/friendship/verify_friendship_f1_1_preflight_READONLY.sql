-- ============================================================================
-- verify_friendship_f1_1_preflight_READONLY.sql   (FRIENDSHIP F1.1 적용 전 점검 — 읽기 전용 · 단일 result set)
--   ⚠ SELECT 만. 결과 컬럼: check_name | ok | detail.  전부 ok=true 여야 migration 진행.
--   4번: 교체할 RPC 5개의 현재 본문이 F1 원본(add_friendship_platform.sql)과 같은지 md5 로 확인한다.
--        같아야 rollback_friendship_f1_1_safety.sql 이 운영 상태를 정확히 되돌린다(줄 끝 CR 은 무시하고 비교).
-- ============================================================================
WITH f1(name, sig, h) AS (VALUES
  ('friendship_update_event',     'public.friendship_update_event(uuid,jsonb,integer)',           'ef69d36d51f839a9430ca2ba0b9d62ce'),
  ('friendship_upsert_players',   'public.friendship_upsert_players(uuid,jsonb)',                 'ba09ac9fcbca1d5f87890e5142966b42'),
  ('friendship_start_match',      'public.friendship_start_match(uuid,smallint,integer)',        'dd895f8566494013bb431b80deec0ae9'),
  ('get_public_friendship_event', 'public.get_public_friendship_event(text)',                     '2887ee19b10dc88bcfd30e3b8b76c309'),
  ('get_admin_friendship_event',  'public.get_admin_friendship_event(text)',                      'f9e30b8a6286123b7b31da40c8db2377')),
cur AS (SELECT f1.name, f1.h, md5(replace(p.prosrc, E'\r', '')) AS cur_h
          FROM f1 LEFT JOIN pg_proc p ON p.oid = to_regprocedure(f1.sig)),
rpc(sig) AS (VALUES ('public.get_public_friendship_event(text)'), ('public.get_friendship_banners()'), ('public.get_admin_friendship_event(text)'),
  ('public.friendship_start_match(uuid,smallint,integer)'), ('public.friendship_return_match(uuid,integer)'),
  ('public.friendship_complete_match(uuid,smallint,smallint,integer)'), ('public.friendship_amend_score(uuid,smallint,smallint,text,integer)'),
  ('public.friendship_set_match_cancelled(uuid,boolean,text,integer)'), ('public.friendship_create_event(text,text)'),
  ('public.friendship_update_event(uuid,jsonb,integer)'), ('public.friendship_upsert_club(uuid,text,text,text,text,text,smallint)'),
  ('public.friendship_upsert_players(uuid,jsonb)'), ('public.friendship_set_courts(uuid,jsonb)'),
  ('public.friendship_replace_draw(uuid,jsonb)'), ('public.friendship_set_staff(uuid,uuid,text)'))
SELECT '1. F1 테이블 8개 존재' AS check_name,
       (SELECT COUNT(*) FROM unnest(ARRAY['friendship_events', 'friendship_clubs', 'friendship_players', 'friendship_courts',
          'friendship_matches', 'friendship_score_history', 'friendship_staff', 'friendship_event_ticks']) x
         WHERE to_regclass('public.' || x) IS NOT NULL) = 8 AS ok,
       'exists=' || (SELECT COUNT(*) FROM unnest(ARRAY['friendship_events', 'friendship_clubs', 'friendship_players', 'friendship_courts',
          'friendship_matches', 'friendship_score_history', 'friendship_staff', 'friendship_event_ticks']) x
         WHERE to_regclass('public.' || x) IS NOT NULL) AS detail
UNION ALL
SELECT '2. F1 RPC 15개 존재',
       (SELECT COUNT(*) FROM rpc WHERE to_regprocedure(sig) IS NOT NULL) = 15,
       'exists=' || (SELECT COUNT(*) FROM rpc WHERE to_regprocedure(sig) IS NOT NULL)
       || ' · 누락=' || COALESCE((SELECT string_agg(sig, ',') FROM rpc WHERE to_regprocedure(sig) IS NULL), '없음')
UNION ALL
SELECT '3. F1.1 미적용(새 컬럼 · 새 함수 · 새 트리거 없음)',
       NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'friendship_events' AND column_name = 'starts_at')
       AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'friendship_score_history' AND column_name = 'detail')
       AND NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public'
                        AND p.proname IN ('friendship_list_staff', 'friendship_save_waiting_match', 'friendship_status_transition_ok',
                                          'friendship_tg_event_guard_v11', 'friendship_tg_match_active_guard', 'friendship_tg_player_guard_v11', 'friendship_tg_archived_lock'))
       AND NOT EXISTS (SELECT 1 FROM pg_trigger WHERE NOT tgisinternal AND tgname::text IN ('friendship_events_guard_v11', 'friendship_matches_active_guard',
                        'friendship_players_guard_v11', 'friendship_clubs_archived_lock', 'friendship_players_archived_lock',
                        'friendship_courts_archived_lock', 'friendship_matches_archived_lock')),
       COALESCE((SELECT string_agg(p.proname::text, ',') FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public'
                  AND p.proname IN ('friendship_list_staff', 'friendship_save_waiting_match', 'friendship_status_transition_ok',
                                    'friendship_tg_event_guard_v11', 'friendship_tg_match_active_guard', 'friendship_tg_player_guard_v11', 'friendship_tg_archived_lock')),
                '새 함수 없음')
UNION ALL
SELECT '4. 교체할 RPC 5개 = F1 원본(md5 일치 → rollback 이 정확히 복원)',
       NOT EXISTS (SELECT 1 FROM cur WHERE cur_h IS DISTINCT FROM h),
       COALESCE((SELECT string_agg(name || '=' || COALESCE(left(cur_h, 8), '없음'), ',') FROM cur WHERE cur_h IS DISTINCT FROM h), '5개 모두 일치')
UNION ALL
SELECT '5. 이력 action 제약 = F1 값(6종)',
       (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'public.friendship_score_history'::regclass
         AND conname = 'friendship_score_history_action_check') !~ 'draw_',
       COALESCE((SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'public.friendship_score_history'::regclass
                  AND conname = 'friendship_score_history_action_check'), '제약 이름 다름 — 확인 필요')
UNION ALL
SELECT '6. 새 규칙과 충돌하는 기존 데이터 없음(비활성 선수가 든 대기 · 진행 경기)',
       NOT EXISTS (SELECT 1 FROM public.friendship_matches m JOIN public.friendship_players p
                    ON p.event_id = m.event_id AND p.id IN (m.t1p1, m.t1p2, m.t2p1, m.t2p2)
                    WHERE m.status IN ('waiting', 'playing') AND NOT p.active),
       'conflicts=' || (SELECT COUNT(*) FROM public.friendship_matches m JOIN public.friendship_players p
                    ON p.event_id = m.event_id AND p.id IN (m.t1p1, m.t1p2, m.t2p1, m.t2p2)
                    WHERE m.status IN ('waiting', 'playing') AND NOT p.active)
UNION ALL
SELECT '7. 의존: profiles(id, role) · Asia/Seoul 시간대',
       EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'role')
       AND EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = 'Asia/Seoul'),
       'profiles.nickname=' || EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles'
                                        AND column_name = 'nickname')::text || '(없어도 동작 — 운영진 목록 닉네임만 null)'
UNION ALL
SELECT '8. (참고) 기존 KDK · TEYEON OPEN · Archive 행 수(적용 후 불변 비교용)',
       true,
       'matches=' || (SELECT COUNT(*) FROM public.matches)
       || ' · kdk_session_meta=' || (SELECT COUNT(*) FROM public.kdk_session_meta)
       || ' · teyeon_archive_v1=' || (SELECT COUNT(*) FROM public.teyeon_archive_v1)
       || ' · hosted_tournaments=' || (SELECT COUNT(*) FROM public.hosted_tournaments)
UNION ALL
SELECT '9. (참고) friendship 데이터 행 수(적용 후 불변 비교용)',
       true,
       'events=' || (SELECT COUNT(*) FROM public.friendship_events) || ' · players=' || (SELECT COUNT(*) FROM public.friendship_players)
       || ' · matches=' || (SELECT COUNT(*) FROM public.friendship_matches) || ' · history=' || (SELECT COUNT(*) FROM public.friendship_score_history)
       || ' · staff=' || (SELECT COUNT(*) FROM public.friendship_staff);
