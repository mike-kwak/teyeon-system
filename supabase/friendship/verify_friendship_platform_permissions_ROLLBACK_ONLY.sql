-- ============================================================================
-- verify_friendship_platform_permissions_ROLLBACK_ONLY.sql   (FRIENDSHIP F1 — 운영 권한 실측)
--
--   무엇을 하나
--     실제 역할(anon / 일반 MEMBER / CEO·ADMIN / 행사별 staff)로 공개 · 운영 · 내부 RPC 와 테이블 직접 접근을 '실행'해
--     권한이 설계대로 막히고 열리는지 확인한다. 결과 컬럼: no | check_name | ok | detail.
--
--   데이터가 남지 않는 구조
--     · 테스트 행사 2개(slug 'zz-f1probe-…') · 클럽 · 선수 4 · 코트 1 · 경기 1 · staff 2행을 '하나의 서브트랜잭션' 안에서
--       만들고, 모든 검사가 끝나면 그 서브트랜잭션을 강제 예외로 ROLLBACK 한다(성공/실패와 무관하게 항상).
--     · 각 역할 검사도 각자 서브트랜잭션 안에서 실행 후 즉시 ROLLBACK(SET LOCAL ROLE · JWT 설정도 원복).
--     · 결과는 PL/pgSQL 변수에 모았다가 ROLLBACK 이후에 출력한다(DB 쓰기 없음).
--     · 마지막 행(12)에서 friendship 테이블 행 수 0 · 테스트 slug 0 을 재확인한다.
--     · 기존 계정의 역할 · 권한 · 프로필은 바꾸지 않는다(검증용 계정은 '읽어서 고르기'만, id 는 출력하지 않음).
--     · Realtime: ROLLBACK 된 변경은 발행되지 않는다. 경기 이력 identity 번호가 몇 개 소비될 수 있다(값 공백만 생김).
--   전제: add_friendship_platform.sql 적용 완료 · profiles 에 CEO/ADMIN 1명 이상 · MEMBER 1명 이상.
--   실행: Supabase SQL Editor 에서 통째로 실행. KDK 경기가 없는 시간 권장(행사 단위 advisory lock 은 테스트 행사 키만 사용).
-- ============================================================================

DO $$
DECLARE
  res        jsonb := '[]'::jsonb;
  v_ceo      text;
  v_member   text;
  v_tag      text := 'zz-f1probe-' || substr(md5(random()::text || clock_timestamp()::text), 1, 10);
  ev_a       uuid;  ev_b uuid;
  club_t     uuid;  club_m uuid;
  p1 uuid; p2 uuid; p3 uuid; p4 uuid;
  m1         uuid;
  specs      jsonb;
  s          jsonb;
  v_state    text;
  v_msg      text;
  v_out      text;
  v_ok       boolean;
  n          int := 0;
  tbl        text;
BEGIN
  -- 검증용 계정 선택(읽기만). CEO/ADMIN 1명 · 일반 MEMBER 1명(CEO/ADMIN 아님).
  SELECT p.id::text INTO v_ceo FROM public.profiles p
   WHERE upper(btrim(coalesce(p.role::text, ''))) IN ('CEO', 'ADMIN') ORDER BY p.id LIMIT 1;
  SELECT p.id::text INTO v_member FROM public.profiles p
   WHERE upper(btrim(coalesce(p.role::text, ''))) = 'MEMBER' ORDER BY p.id LIMIT 1;

  BEGIN   -- ───── 테스트 데이터 + 전체 검사(마지막에 항상 ROLLBACK) ─────
    -- 테스트 행사 A(live 가능 상태) · B(draft, 배너 켬)
    INSERT INTO public.friendship_events (slug, title, status, win_score, tie_policy, banner_enabled)
    VALUES (v_tag || '-a', 'F1 PROBE A', 'live', 6, 'reject', true) RETURNING id INTO ev_a;
    INSERT INTO public.friendship_events (slug, title, status, banner_enabled)
    VALUES (v_tag || '-b', 'F1 PROBE B', 'draft', true) RETURNING id INTO ev_b;
    INSERT INTO public.friendship_clubs (event_id, code, name) VALUES (ev_a, 'PRB_T', 'PROBE T') RETURNING id INTO club_t;
    INSERT INTO public.friendship_clubs (event_id, code, name) VALUES (ev_a, 'PRB_M', 'PROBE M') RETURNING id INTO club_m;
    INSERT INTO public.friendship_players (event_id, club_id, display_name) VALUES (ev_a, club_t, 'probe1') RETURNING id INTO p1;
    INSERT INTO public.friendship_players (event_id, club_id, display_name) VALUES (ev_a, club_t, 'probe2') RETURNING id INTO p2;
    INSERT INTO public.friendship_players (event_id, club_id, display_name) VALUES (ev_a, club_m, 'probe3') RETURNING id INTO p3;
    INSERT INTO public.friendship_players (event_id, club_id, display_name) VALUES (ev_a, club_m, 'probe4') RETURNING id INTO p4;
    INSERT INTO public.friendship_courts (event_id, court_no) VALUES (ev_a, 1);
    INSERT INTO public.friendship_matches (event_id, round, seq, t1p1, t1p2, t2p1, t2p2)
    VALUES (ev_a, 1, 1, p1, p3, p2, p4) RETURNING id INTO m1;

    -- 검사 목록: role · uid · sql(텍스트 1개 반환) · expect
    --   expect: denied(42501 permission denied) · ok(json ok=true) · forbidden(json reason=forbidden) · null · notnull · exec(오류 없음)
    specs := jsonb_build_array(
      -- 1. anon 공개 RPC 실행 가능
      jsonb_build_object('no', 1, 'name', 'anon 공개 RPC get_public_friendship_event 실행', 'role', 'anon', 'uid', '',
        'sql', format('select coalesce(public.get_public_friendship_event(%L)::text, %L)', v_tag || '-a', '<null>'), 'expect', 'notnull'),
      jsonb_build_object('no', 1, 'name', 'anon 공개 RPC get_friendship_banners 실행', 'role', 'anon', 'uid', '',
        'sql', 'select public.get_friendship_banners()::text', 'expect', 'exec'),
      -- 2. anon 운영 RPC 13개 실행 불가
      jsonb_build_object('no', 2, 'name', 'anon get_admin_friendship_event', 'role', 'anon', 'uid', '', 'sql', format('select public.get_admin_friendship_event(%L)::text', v_tag || '-a'), 'expect', 'denied'),
      jsonb_build_object('no', 2, 'name', 'anon friendship_start_match', 'role', 'anon', 'uid', '', 'sql', format('select public.friendship_start_match(%L::uuid, null, null)::text', m1), 'expect', 'denied'),
      jsonb_build_object('no', 2, 'name', 'anon friendship_return_match', 'role', 'anon', 'uid', '', 'sql', format('select public.friendship_return_match(%L::uuid, 1)::text', m1), 'expect', 'denied'),
      jsonb_build_object('no', 2, 'name', 'anon friendship_complete_match', 'role', 'anon', 'uid', '', 'sql', format('select public.friendship_complete_match(%L::uuid, 6::smallint, 1::smallint, 1)::text', m1), 'expect', 'denied'),
      jsonb_build_object('no', 2, 'name', 'anon friendship_amend_score', 'role', 'anon', 'uid', '', 'sql', format('select public.friendship_amend_score(%L::uuid, 6::smallint, 1::smallint, %L, 1)::text', m1, 'x'), 'expect', 'denied'),
      jsonb_build_object('no', 2, 'name', 'anon friendship_set_match_cancelled', 'role', 'anon', 'uid', '', 'sql', format('select public.friendship_set_match_cancelled(%L::uuid, true, null, 1)::text', m1), 'expect', 'denied'),
      jsonb_build_object('no', 2, 'name', 'anon friendship_create_event', 'role', 'anon', 'uid', '', 'sql', format('select public.friendship_create_event(%L, %L)::text', v_tag || '-c', 'x'), 'expect', 'denied'),
      jsonb_build_object('no', 2, 'name', 'anon friendship_update_event', 'role', 'anon', 'uid', '', 'sql', format('select public.friendship_update_event(%L::uuid, %L::jsonb, 1)::text', ev_a, '{"title":"x"}'), 'expect', 'denied'),
      jsonb_build_object('no', 2, 'name', 'anon friendship_upsert_club', 'role', 'anon', 'uid', '', 'sql', format('select public.friendship_upsert_club(%L::uuid, %L, %L, null, null, null, 1::smallint)::text', ev_a, 'PRB_X', 'x'), 'expect', 'denied'),
      jsonb_build_object('no', 2, 'name', 'anon friendship_upsert_players', 'role', 'anon', 'uid', '', 'sql', format('select public.friendship_upsert_players(%L::uuid, %L::jsonb)::text', ev_a, '[{"name":"x","club":"PRB_T"}]'), 'expect', 'denied'),
      jsonb_build_object('no', 2, 'name', 'anon friendship_set_courts', 'role', 'anon', 'uid', '', 'sql', format('select public.friendship_set_courts(%L::uuid, %L::jsonb)::text', ev_a, '[{"court_no":2}]'), 'expect', 'denied'),
      jsonb_build_object('no', 2, 'name', 'anon friendship_replace_draw', 'role', 'anon', 'uid', '', 'sql', format('select public.friendship_replace_draw(%L::uuid, %L::jsonb)::text', ev_a, '[]'), 'expect', 'denied'),
      jsonb_build_object('no', 2, 'name', 'anon friendship_set_staff', 'role', 'anon', 'uid', '', 'sql', format('select public.friendship_set_staff(%L::uuid, %L::uuid, %L)::text', ev_a, ev_a, 'admin'), 'expect', 'denied'),
      -- 3. anon 내부 함수 실행 불가
      jsonb_build_object('no', 3, 'name', 'anon friendship_ranking', 'role', 'anon', 'uid', '', 'sql', format('select count(*)::text from public.friendship_ranking(%L::uuid, null)', ev_a), 'expect', 'denied'),
      jsonb_build_object('no', 3, 'name', 'anon friendship_club_scores', 'role', 'anon', 'uid', '', 'sql', format('select count(*)::text from public.friendship_club_scores(%L::uuid)', ev_a), 'expect', 'denied'),
      jsonb_build_object('no', 3, 'name', 'anon friendship_can_manage', 'role', 'anon', 'uid', '', 'sql', format('select public.friendship_can_manage(%L::uuid)::text', ev_a), 'expect', 'denied'),
      jsonb_build_object('no', 3, 'name', 'anon friendship_is_full_admin', 'role', 'anon', 'uid', '', 'sql', 'select public.friendship_is_full_admin()::text', 'expect', 'denied'),
      jsonb_build_object('no', 3, 'name', 'anon friendship_lock_event', 'role', 'anon', 'uid', '', 'sql', format('select public.friendship_lock_event(%L::uuid)::text', ev_a), 'expect', 'denied'),
      jsonb_build_object('no', 3, 'name', 'anon friendship_bump_tick', 'role', 'anon', 'uid', '', 'sql', format('select public.friendship_bump_tick(%L::uuid)::text', ev_a), 'expect', 'denied'),
      jsonb_build_object('no', 3, 'name', 'anon friendship_status_allows', 'role', 'anon', 'uid', '', 'sql', 'select public.friendship_status_allows(''live'', ''play'')::text', 'expect', 'denied'),
      -- 5. 일반 MEMBER 행사 생성 · 관리 차단
      jsonb_build_object('no', 5, 'name', 'MEMBER 행사 생성', 'role', 'authenticated', 'uid', v_member, 'sql', format('select public.friendship_create_event(%L, %L)::text', v_tag || '-c', 'x'), 'expect', 'forbidden'),
      jsonb_build_object('no', 5, 'name', 'MEMBER 행사 설정 변경', 'role', 'authenticated', 'uid', v_member, 'sql', format('select public.friendship_update_event(%L::uuid, %L::jsonb, 1)::text', ev_a, '{"title":"x"}'), 'expect', 'forbidden'),
      jsonb_build_object('no', 5, 'name', 'MEMBER 선수 등록', 'role', 'authenticated', 'uid', v_member, 'sql', format('select public.friendship_upsert_players(%L::uuid, %L::jsonb)::text', ev_a, '[{"name":"x","club":"PRB_T"}]'), 'expect', 'forbidden'),
      jsonb_build_object('no', 5, 'name', 'MEMBER 대진 교체', 'role', 'authenticated', 'uid', v_member, 'sql', format('select public.friendship_replace_draw(%L::uuid, %L::jsonb)::text', ev_a, '[{"round":1,"seq":9,"team1":[],"team2":[]}]'), 'expect', 'forbidden'),
      jsonb_build_object('no', 5, 'name', 'MEMBER 운영진 부여', 'role', 'authenticated', 'uid', v_member, 'sql', format('select public.friendship_set_staff(%L::uuid, %L::uuid, %L)::text', ev_a, v_member, 'admin'), 'expect', 'forbidden'),
      jsonb_build_object('no', 5, 'name', 'MEMBER 관리자 payload', 'role', 'authenticated', 'uid', v_member, 'sql', format('select coalesce(public.get_admin_friendship_event(%L)::text, %L)', v_tag || '-a', '<null>'), 'expect', 'null'),
      -- 6. 일반 MEMBER 경기 투입 · 점수 입력 차단
      jsonb_build_object('no', 6, 'name', 'MEMBER 경기 투입', 'role', 'authenticated', 'uid', v_member, 'sql', format('select public.friendship_start_match(%L::uuid, null, null)::text', m1), 'expect', 'forbidden'),
      jsonb_build_object('no', 6, 'name', 'MEMBER 점수 입력', 'role', 'authenticated', 'uid', v_member, 'sql', format('select public.friendship_complete_match(%L::uuid, 6::smallint, 1::smallint, 1)::text', m1), 'expect', 'forbidden'),
      jsonb_build_object('no', 6, 'name', 'MEMBER 점수 정정', 'role', 'authenticated', 'uid', v_member, 'sql', format('select public.friendship_amend_score(%L::uuid, 6::smallint, 1::smallint, %L, 1)::text', m1, 'x'), 'expect', 'forbidden'),
      -- 7. CEO/ADMIN 관리 RPC 접근 가능
      jsonb_build_object('no', 7, 'name', 'CEO/ADMIN 행사 생성(ROLLBACK)', 'role', 'authenticated', 'uid', v_ceo, 'sql', format('select public.friendship_create_event(%L, %L)::text', v_tag || '-c', 'F1 PROBE C'), 'expect', 'ok'),
      jsonb_build_object('no', 7, 'name', 'CEO/ADMIN 행사 설정 변경(ROLLBACK)', 'role', 'authenticated', 'uid', v_ceo, 'sql', format('select public.friendship_update_event(%L::uuid, %L::jsonb, 1)::text', ev_a, '{"title":"F1 PROBE A2"}'), 'expect', 'ok'),
      jsonb_build_object('no', 7, 'name', 'CEO/ADMIN 관리자 payload', 'role', 'authenticated', 'uid', v_ceo, 'sql', format('select coalesce(public.get_admin_friendship_event(%L)::text, %L)', v_tag || '-a', '<null>'), 'expect', 'notnull'),
      jsonb_build_object('no', 7, 'name', 'CEO/ADMIN 경기 투입(ROLLBACK)', 'role', 'authenticated', 'uid', v_ceo, 'sql', format('select public.friendship_start_match(%L::uuid, null, null)::text', m1), 'expect', 'ok'),
      -- 9. draft 행사 공개 RPC 노출 차단(배너는 아래 별도 검사)
      jsonb_build_object('no', 9, 'name', 'draft 행사 공개 payload(anon) = null', 'role', 'anon', 'uid', '', 'sql', format('select coalesce(public.get_public_friendship_event(%L)::text, %L)', v_tag || '-b', '<null>'), 'expect', 'null'),
      -- 10. ticks 외 교류전 테이블 직접 조회 차단(anon · authenticated)
      jsonb_build_object('no', 10, 'name', 'anon ticks 조회 허용', 'role', 'anon', 'uid', '', 'sql', format('select count(*)::text from public.friendship_event_ticks where event_id = %L::uuid', ev_a), 'expect', 'exec'),
      jsonb_build_object('no', 10, 'name', 'MEMBER ticks 조회 허용', 'role', 'authenticated', 'uid', v_member, 'sql', format('select count(*)::text from public.friendship_event_ticks where event_id = %L::uuid', ev_a), 'expect', 'exec'),
      jsonb_build_object('no', 4, 'name', 'anon 직접 INSERT(friendship_events)', 'role', 'anon', 'uid', '', 'sql', 'insert into public.friendship_events (slug, title) values (''zz-f1probe-x'', ''x'') returning id::text', 'expect', 'denied'),
      jsonb_build_object('no', 10, 'name', 'CEO 라도 직접 UPDATE(friendship_matches)', 'role', 'authenticated', 'uid', v_ceo, 'sql', format('update public.friendship_matches set score1 = 1 where id = %L::uuid returning id::text', m1), 'expect', 'denied')
    );
    -- 4 · 10: 7개 테이블 직접 SELECT — anon · MEMBER 모두 거부
    FOREACH tbl IN ARRAY ARRAY['friendship_events', 'friendship_clubs', 'friendship_players', 'friendship_courts',
                               'friendship_matches', 'friendship_score_history', 'friendship_staff'] LOOP
      specs := specs || jsonb_build_object('no', 4, 'name', 'anon 직접 SELECT ' || tbl, 'role', 'anon', 'uid', '',
                         'sql', format('select count(*)::text from public.%I', tbl), 'expect', 'denied')
                     || jsonb_build_object('no', 10, 'name', 'MEMBER 직접 SELECT ' || tbl, 'role', 'authenticated', 'uid', v_member,
                         'sql', format('select count(*)::text from public.%I', tbl), 'expect', 'denied');
    END LOOP;

    -- 8. 행사별 staff 범위 — 위 MEMBER 차단 검사가 모두 끝난 '뒤' 순서대로 임시 부여(→ 마지막에 ROLLBACK)
    --   action 항목은 그 위치에서 staff 행을 넣는다(MEMBER 차단 검사 결과에 영향 없음).
    specs := specs
      || jsonb_build_object('action', 'grant_scorer_a')
      || jsonb_build_object('no', 8, 'name', 'A scorer → A 관리자 payload 조회 가능', 'role', 'authenticated', 'uid', v_member,
           'sql', format('select coalesce(public.get_admin_friendship_event(%L)::text, %L)', v_tag || '-a', '<null>'), 'expect', 'notnull')
      || jsonb_build_object('no', 8, 'name', 'A scorer → A 경기 투입 가능(ROLLBACK)', 'role', 'authenticated', 'uid', v_member,
           'sql', format('select public.friendship_start_match(%L::uuid, null, null)::text', m1), 'expect', 'ok')
      || jsonb_build_object('no', 8, 'name', 'A scorer → A 설정 변경 불가(admin 아님)', 'role', 'authenticated', 'uid', v_member,
           'sql', format('select public.friendship_update_event(%L::uuid, %L::jsonb, 1)::text', ev_a, '{"title":"x"}'), 'expect', 'forbidden')
      || jsonb_build_object('no', 8, 'name', 'A scorer → A 점수 정정 불가(admin 아님)', 'role', 'authenticated', 'uid', v_member,
           'sql', format('select public.friendship_amend_score(%L::uuid, 6::smallint, 1::smallint, %L, 1)::text', m1, 'x'), 'expect', 'forbidden')
      || jsonb_build_object('no', 8, 'name', 'A scorer → B(타 행사) 관리자 payload 불가', 'role', 'authenticated', 'uid', v_member,
           'sql', format('select coalesce(public.get_admin_friendship_event(%L)::text, %L)', v_tag || '-b', '<null>'), 'expect', 'null')
      || jsonb_build_object('action', 'grant_admin_b')
      || jsonb_build_object('no', 8, 'name', 'B admin → B 설정 변경 가능(ROLLBACK)', 'role', 'authenticated', 'uid', v_member,
           'sql', format('select public.friendship_update_event(%L::uuid, %L::jsonb, 1)::text', ev_b, '{"title":"F1 PROBE B2"}'), 'expect', 'ok')
      || jsonb_build_object('no', 8, 'name', 'B admin → A 설정 변경 불가(타 행사)', 'role', 'authenticated', 'uid', v_member,
           'sql', format('select public.friendship_update_event(%L::uuid, %L::jsonb, 1)::text', ev_a, '{"title":"x"}'), 'expect', 'forbidden')
      || jsonb_build_object('no', 8, 'name', 'B admin → A 운영진 부여 불가(CEO/ADMIN 전용)', 'role', 'authenticated', 'uid', v_member,
           'sql', format('select public.friendship_set_staff(%L::uuid, %L::uuid, %L)::text', ev_a, v_member, 'admin'), 'expect', 'forbidden');

    -- ───── 검사 실행(각각 서브트랜잭션 → ROLLBACK) ─────
    FOR s IN SELECT * FROM jsonb_array_elements(specs) LOOP
      v_state := NULL; v_msg := NULL; v_out := NULL;
      IF s ? 'action' THEN
        IF v_member IS NOT NULL AND s->>'action' = 'grant_scorer_a' THEN
          INSERT INTO public.friendship_staff (event_id, user_id, role) VALUES (ev_a, v_member::uuid, 'scorer');
        ELSIF v_member IS NOT NULL AND s->>'action' = 'grant_admin_b' THEN
          INSERT INTO public.friendship_staff (event_id, user_id, role) VALUES (ev_b, v_member::uuid, 'admin');
        END IF;
        CONTINUE;
      END IF;
      IF s->>'role' = 'authenticated' AND coalesce(s->>'uid', '') = '' THEN
        res := res || jsonb_build_object('no', (s->>'no')::int, 'check_name', s->>'name', 'ok', false, 'detail', 'SKIPPED: 검증용 계정 없음');
        CONTINUE;
      END IF;
      BEGIN
        EXECUTE format('SET LOCAL ROLE %I', s->>'role');
        PERFORM set_config('request.jwt.claims',
                  CASE WHEN s->>'role' = 'anon' THEN '{"role":"anon"}'
                       ELSE json_build_object('sub', s->>'uid', 'role', 'authenticated')::text END, true);
        PERFORM set_config('request.jwt.claim.sub', coalesce(s->>'uid', ''), true);
        PERFORM set_config('request.jwt.claim.role', s->>'role', true);
        EXECUTE s->>'sql' INTO v_out;
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'FRPROBE_OK:' || coalesce(v_out, '<null>');
      EXCEPTION WHEN others THEN
        v_state := SQLSTATE; v_msg := SQLERRM;
      END;
      IF v_msg LIKE 'FRPROBE_OK:%' THEN v_out := substr(v_msg, 12); v_state := 'OK'; END IF;
      v_ok := CASE s->>'expect'
                WHEN 'denied'    THEN v_state = '42501' AND v_msg ILIKE 'permission denied%'
                WHEN 'ok'        THEN CASE WHEN v_state = 'OK' AND v_out LIKE '{%' THEN (v_out::jsonb ->> 'ok') = 'true' ELSE false END
                WHEN 'forbidden' THEN CASE WHEN v_state = 'OK' AND v_out LIKE '{%' THEN (v_out::jsonb ->> 'reason') = 'forbidden' ELSE false END
                WHEN 'null'      THEN v_state = 'OK' AND v_out = '<null>'
                WHEN 'notnull'   THEN v_state = 'OK' AND v_out <> '<null>'
                WHEN 'exec'      THEN v_state = 'OK'
                ELSE false END;
      res := res || jsonb_build_object('no', (s->>'no')::int, 'check_name', s->>'name', 'ok', coalesce(v_ok, false),
               'detail', 'expect=' || (s->>'expect') || ' · got=' ||
                         CASE WHEN v_state = 'OK' THEN left(coalesce(v_out, ''), 90) ELSE v_state || ' ' || left(coalesce(v_msg, ''), 80) END);
    END LOOP;

    -- 9. 배너: draft 행사(B)는 배너 목록에 없음 · live 행사(A)는 있음(양성 대조)
    BEGIN
      EXECUTE 'SET LOCAL ROLE anon';
      PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
      EXECUTE 'select public.get_friendship_banners()::text' INTO v_out;
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'FRPROBE_OK:' || coalesce(v_out, '[]');
    EXCEPTION WHEN others THEN v_msg := SQLERRM;
    END;
    v_out := CASE WHEN v_msg LIKE 'FRPROBE_OK:%' THEN substr(v_msg, 12) ELSE NULL END;
    res := res || jsonb_build_object('no', 9, 'check_name', 'draft 행사 배너 비노출 · live 행사 배너 노출(anon)',
             'ok', v_out IS NOT NULL AND position(v_tag || '-b' IN v_out) = 0 AND position(v_tag || '-a' IN v_out) > 0,
             'detail', CASE WHEN v_out IS NULL THEN left(coalesce(v_msg, ''), 90)
                            ELSE 'draft_listed=' || (position(v_tag || '-b' IN v_out) > 0)::text || ' · live_listed=' || (position(v_tag || '-a' IN v_out) > 0)::text END);

    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'FRPROBE_ROLLBACK_ALL';
  EXCEPTION WHEN others THEN
    IF SQLERRM <> 'FRPROBE_ROLLBACK_ALL' THEN
      res := res || jsonb_build_object('no', 0, 'check_name', '검사 중 예기치 못한 오류(전체 ROLLBACK 됨)', 'ok', false,
               'detail', SQLSTATE || ' ' || left(SQLERRM, 120));
    END IF;
  END;   -- ← 여기서 테스트 데이터 · 모든 시도가 ROLLBACK 된 상태

  -- 검증용 계정 존재
  res := res || jsonb_build_object('no', 0, 'check_name', '검증용 계정(CEO/ADMIN 1 · MEMBER 1) 확보', 'ok', v_ceo IS NOT NULL AND v_member IS NOT NULL,
           'detail', 'ceo_or_admin=' || (v_ceo IS NOT NULL)::text || ' · member=' || (v_member IS NOT NULL)::text);

  -- 11. 컬럼 단위 직접 쓰기 권한 없음 · SECURITY DEFINER 누락 없음 · 정의자 소유자 = 테이블 소유자
  res := res || jsonb_build_object('no', 11, 'check_name', '컬럼 단위 INSERT/UPDATE/REFERENCES 권한 없음(anon · authenticated · 8개 테이블)',
           'ok', NOT EXISTS (SELECT 1 FROM unnest(ARRAY['friendship_events', 'friendship_clubs', 'friendship_players', 'friendship_courts',
                               'friendship_matches', 'friendship_score_history', 'friendship_staff', 'friendship_event_ticks']) t,
                             unnest(ARRAY['anon', 'authenticated']) r, unnest(ARRAY['INSERT', 'UPDATE', 'REFERENCES']) pr
                             WHERE has_any_column_privilege(r, ('public.' || t)::regclass, pr)),
           'detail', 'column-level write grants=' || (SELECT COUNT(*) FROM unnest(ARRAY['friendship_events', 'friendship_clubs', 'friendship_players', 'friendship_courts',
                               'friendship_matches', 'friendship_score_history', 'friendship_staff', 'friendship_event_ticks']) t,
                             unnest(ARRAY['anon', 'authenticated']) r, unnest(ARRAY['INSERT', 'UPDATE', 'REFERENCES']) pr
                             WHERE has_any_column_privilege(r, ('public.' || t)::regclass, pr)));
  res := res || jsonb_build_object('no', 11, 'check_name', 'RPC 15개 + 권한·계산 헬퍼 8개 전부 SECURITY DEFINER(누락 없음)',
           'ok', NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
                              WHERE ns.nspname = 'public' AND NOT p.prosecdef
                                AND p.proname IN ('get_public_friendship_event', 'get_friendship_banners', 'get_admin_friendship_event',
                                  'friendship_start_match', 'friendship_return_match', 'friendship_complete_match', 'friendship_amend_score',
                                  'friendship_set_match_cancelled', 'friendship_create_event', 'friendship_update_event', 'friendship_upsert_club',
                                  'friendship_upsert_players', 'friendship_set_courts', 'friendship_replace_draw', 'friendship_set_staff',
                                  'friendship_ranking', 'friendship_club_scores', 'friendship_is_full_admin', 'friendship_can_manage',
                                  'friendship_can_score', 'friendship_lock_event', 'friendship_bump_tick', 'friendship_tg_tick')),
           'detail', COALESCE((SELECT string_agg(p.proname::text, ',') FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
                              WHERE ns.nspname = 'public' AND NOT p.prosecdef
                                AND p.proname IN ('get_public_friendship_event', 'get_friendship_banners', 'get_admin_friendship_event',
                                  'friendship_start_match', 'friendship_return_match', 'friendship_complete_match', 'friendship_amend_score',
                                  'friendship_set_match_cancelled', 'friendship_create_event', 'friendship_update_event', 'friendship_upsert_club',
                                  'friendship_upsert_players', 'friendship_set_courts', 'friendship_replace_draw', 'friendship_set_staff',
                                  'friendship_ranking', 'friendship_club_scores', 'friendship_is_full_admin', 'friendship_can_manage',
                                  'friendship_can_score', 'friendship_lock_event', 'friendship_bump_tick', 'friendship_tg_tick')), '누락 없음'));
  res := res || jsonb_build_object('no', 11, 'check_name', 'SECURITY DEFINER 함수 소유자 = 테이블 소유자(정의자 권한 일관)',
           'ok', NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
                              WHERE ns.nspname = 'public' AND p.prosecdef
                                AND (p.proname LIKE 'friendship\_%' OR p.proname IN ('get_public_friendship_event', 'get_friendship_banners', 'get_admin_friendship_event'))
                                AND p.proowner <> (SELECT c.relowner FROM pg_class c WHERE c.oid = 'public.friendship_matches'::regclass)),
           'detail', 'table owner=' || (SELECT pg_get_userbyid(c.relowner) FROM pg_class c WHERE c.oid = 'public.friendship_matches'::regclass));

  -- 12. 테스트 데이터 잔존 없음(ROLLBACK 확인)
  res := res || jsonb_build_object('no', 12, 'check_name', '테스트 데이터 잔존 없음(friendship 8개 테이블 행 0 · 테스트 slug 0)',
           'ok', (SELECT COUNT(*) FROM public.friendship_events) = 0 AND (SELECT COUNT(*) FROM public.friendship_clubs) = 0
             AND (SELECT COUNT(*) FROM public.friendship_players) = 0 AND (SELECT COUNT(*) FROM public.friendship_courts) = 0
             AND (SELECT COUNT(*) FROM public.friendship_matches) = 0 AND (SELECT COUNT(*) FROM public.friendship_score_history) = 0
             AND (SELECT COUNT(*) FROM public.friendship_staff) = 0 AND (SELECT COUNT(*) FROM public.friendship_event_ticks) = 0,
           'detail', 'events=' || (SELECT COUNT(*) FROM public.friendship_events) || ' · players=' || (SELECT COUNT(*) FROM public.friendship_players)
             || ' · matches=' || (SELECT COUNT(*) FROM public.friendship_matches) || ' · history=' || (SELECT COUNT(*) FROM public.friendship_score_history)
             || ' · staff=' || (SELECT COUNT(*) FROM public.friendship_staff) || ' · ticks=' || (SELECT COUNT(*) FROM public.friendship_event_ticks)
             || ' · probe_slug=' || (SELECT COUNT(*) FROM public.friendship_events WHERE slug LIKE 'zz-f1probe-%'));

  PERFORM set_config('friendship.f1_probe_result', res::text, false);
END $$;

SELECT (r ->> 'no')::int AS no, r ->> 'check_name' AS check_name, (r ->> 'ok')::boolean AS ok, r ->> 'detail' AS detail
  FROM jsonb_array_elements(current_setting('friendship.f1_probe_result', true)::jsonb) WITH ORDINALITY AS x(r, i)
 ORDER BY (r ->> 'no')::int, i;
