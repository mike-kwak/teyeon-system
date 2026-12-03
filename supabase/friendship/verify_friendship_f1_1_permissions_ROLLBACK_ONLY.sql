-- ============================================================================
-- verify_friendship_f1_1_permissions_ROLLBACK_ONLY.sql   (FRIENDSHIP F1.1 — 운영 권한 · 규칙 실측)
--
--   무엇을 하나
--     실제 역할(anon / 일반 MEMBER / CEO·ADMIN / 행사별 scorer · admin)로 F1.1 의 새 RPC · 바뀐 RPC · 새 트리거를 '실행'해
--     설계대로 막히고 열리는지 확인한다. 결과 컬럼: no | check_name | ok | detail.
--
--   데이터가 남지 않는 구조(F1 권한 실측과 같은 방식)
--     · 테스트 행사(slug 'zz-f11probe-…') · 클럽 · 선수 · 코트 · 경기 · staff 를 '하나의 서브트랜잭션' 안에서 만들고,
--       모든 검사가 끝나면 그 서브트랜잭션을 강제 예외로 ROLLBACK 한다(성공/실패와 무관하게 항상).
--     · 각 검사도 각자 서브트랜잭션 안에서 실행 후 즉시 ROLLBACK(SET LOCAL ROLE · JWT 설정도 원복) → 검사끼리 영향 없음.
--     · 결과는 변수에 모았다가 ROLLBACK 이후 출력한다. 마지막 행(99)에서 테스트 slug 0 · 행 수 불변을 다시 확인한다.
--     · 기존 계정의 역할 · 권한 · 프로필은 바꾸지 않는다(검증용 계정은 '읽어서 고르기'만, id 는 출력하지 않음).
--     · Realtime: ROLLBACK 된 변경은 발행되지 않는다. 이력 identity 번호가 몇 개 소비될 수 있다(값 공백만 생김).
--   전제: F1 + F1.1 적용 완료 · profiles 에 CEO/ADMIN 1명 이상 · MEMBER 1명 이상.
--   실행: Supabase SQL Editor 에서 통째로 실행. 교류전 운영 중이 아닌 시간 권장.
-- ============================================================================

DO $$
DECLARE
  res      jsonb := '[]'::jsonb;
  v_ceo    text;
  v_member text;
  v_tag    text := 'zz-f11probe-' || substr(md5(random()::text || clock_timestamp()::text), 1, 10);
  ev_a uuid; ev_b uuid; ev_c uuid; ev_d uuid;
  club_t uuid; club_m uuid;
  p1 uuid; p2 uuid; p3 uuid; p4 uuid; p5 uuid; p6 uuid;
  m1 uuid; m2 uuid;
  specs jsonb;
  s     jsonb;
  v_state text; v_msg text; v_out text; v_ok boolean; v_exp text;
  before_counts text;
  after_counts  text;
BEGIN
  SELECT p.id::text INTO v_ceo FROM public.profiles p
   WHERE upper(btrim(coalesce(p.role::text, ''))) IN ('CEO', 'ADMIN') ORDER BY p.id LIMIT 1;
  SELECT p.id::text INTO v_member FROM public.profiles p
   WHERE upper(btrim(coalesce(p.role::text, ''))) = 'MEMBER' ORDER BY p.id LIMIT 1;
  before_counts := (SELECT COUNT(*) FROM public.friendship_events) || '/' || (SELECT COUNT(*) FROM public.friendship_players) || '/'
                || (SELECT COUNT(*) FROM public.friendship_matches) || '/' || (SELECT COUNT(*) FROM public.friendship_score_history) || '/'
                || (SELECT COUNT(*) FROM public.friendship_staff);

  BEGIN   -- ───── 테스트 데이터 + 전체 검사(마지막에 항상 ROLLBACK) ─────
    -- A: live(규칙 설정 · 날짜 2026-12-13) · B: draft · C: finished · D: archived
    INSERT INTO public.friendship_events (slug, title, status, win_score, tie_policy, event_date)
    VALUES (v_tag || '-a', 'F11 PROBE A', 'live', 6, 'reject', DATE '2026-12-13') RETURNING id INTO ev_a;
    INSERT INTO public.friendship_events (slug, title, status) VALUES (v_tag || '-b', 'F11 PROBE B', 'draft') RETURNING id INTO ev_b;
    INSERT INTO public.friendship_events (slug, title, status) VALUES (v_tag || '-c', 'F11 PROBE C', 'finished') RETURNING id INTO ev_c;
    INSERT INTO public.friendship_events (slug, title, status) VALUES (v_tag || '-d', 'F11 PROBE D', 'archived') RETURNING id INTO ev_d;
    INSERT INTO public.friendship_clubs (event_id, code, name) VALUES (ev_a, 'PRB_T', 'PROBE T') RETURNING id INTO club_t;
    INSERT INTO public.friendship_clubs (event_id, code, name) VALUES (ev_a, 'PRB_M', 'PROBE M') RETURNING id INTO club_m;
    INSERT INTO public.friendship_players (event_id, club_id, display_name) VALUES (ev_a, club_t, 'probe1') RETURNING id INTO p1;
    INSERT INTO public.friendship_players (event_id, club_id, display_name) VALUES (ev_a, club_t, 'probe2') RETURNING id INTO p2;
    INSERT INTO public.friendship_players (event_id, club_id, display_name) VALUES (ev_a, club_m, 'probe3') RETURNING id INTO p3;
    INSERT INTO public.friendship_players (event_id, club_id, display_name) VALUES (ev_a, club_m, 'probe4') RETURNING id INTO p4;
    INSERT INTO public.friendship_players (event_id, club_id, display_name) VALUES (ev_a, club_t, 'probe5') RETURNING id INTO p5;
    INSERT INTO public.friendship_players (event_id, club_id, display_name, active) VALUES (ev_a, club_m, 'probe6', false) RETURNING id INTO p6;
    INSERT INTO public.friendship_courts (event_id, court_no) VALUES (ev_a, 1);
    INSERT INTO public.friendship_matches (event_id, round, seq, t1p1, t1p2, t2p1, t2p2)
    VALUES (ev_a, 1, 1, p1, p3, p2, p4) RETURNING id INTO m1;                                    -- waiting
    INSERT INTO public.friendship_matches (event_id, round, seq, t1p1, t1p2, t2p1, t2p2, status, score1, score2, completed_at)
    VALUES (ev_a, 2, 2, p1, p2, p3, p4, 'complete', 6, 3, now()) RETURNING id INTO m2;              -- complete
    INSERT INTO public.friendship_matches (event_id, round, seq, t1p1, t1p2, t2p1, t2p2)
    VALUES (ev_a, 4, 4, p5, p1, p2, p3);                                                            -- waiting(p5 는 이 경기에만)

    -- expect: denied · forbidden · ok · null · notnull · exec · reason:<r> · eq:<v> · contains:<s> · lacks:<s> · error:<ILIKE 패턴>
    specs := jsonb_build_array(
      -- 1. anon: 새 RPC · 내부 함수 실행 불가
      jsonb_build_object('no', 1, 'name', 'anon friendship_list_staff 실행 불가', 'role', 'anon', 'uid', '',
        'sql', format('select public.friendship_list_staff(%L::uuid)::text', ev_a), 'expect', 'denied'),
      jsonb_build_object('no', 1, 'name', 'anon friendship_save_waiting_match 실행 불가', 'role', 'anon', 'uid', '',
        'sql', format('select public.friendship_save_waiting_match(%L::uuid, null, 3::smallint, 3, null, null, %L::jsonb, %L::jsonb, null)::text',
                      ev_a, jsonb_build_array(p1, p3), jsonb_build_array(p2, p4)), 'expect', 'denied'),
      jsonb_build_object('no', 1, 'name', 'anon 내부 함수 friendship_status_transition_ok 실행 불가', 'role', 'anon', 'uid', '',
        'sql', 'select public.friendship_status_transition_ok(''draft'', ''roster'')::text', 'expect', 'denied'),
      -- 2. 공개 payload(G11 · G1): event_id · starts_at 키 · 개인정보 없음
      jsonb_build_object('no', 2, 'name', 'anon 공개 payload event.event_id = 행사 id', 'role', 'anon', 'uid', '',
        'sql', format('select public.get_public_friendship_event(%L) -> ''event'' ->> ''event_id''', v_tag || '-a'), 'expect', 'eq:' || ev_a::text),
      jsonb_build_object('no', 2, 'name', 'anon 공개 payload event 에 starts_at 키 존재', 'role', 'anon', 'uid', '',
        'sql', format('select ((public.get_public_friendship_event(%L) -> ''event'') ? ''starts_at'')::text', v_tag || '-a'), 'expect', 'eq:true'),
      jsonb_build_object('no', 2, 'name', 'anon 공개 payload 에 member_id · email · nickname · staff 없음', 'role', 'anon', 'uid', '',
        'sql', format('select (position(''member_id'' in t) + position(''email'' in t) + position(''nickname'' in t) + position(''staff'' in t))::text from (select public.get_public_friendship_event(%L)::text t) x', v_tag || '-a'),
        'expect', 'eq:0'),
      -- 3. 일반 MEMBER(운영진 아님): 새 RPC 거부
      jsonb_build_object('no', 3, 'name', 'MEMBER 운영진 목록 조회 forbidden', 'role', 'authenticated', 'uid', v_member,
        'sql', format('select public.friendship_list_staff(%L::uuid)::text', ev_a), 'expect', 'forbidden'),
      jsonb_build_object('no', 3, 'name', 'MEMBER 대기 경기 추가 forbidden', 'role', 'authenticated', 'uid', v_member,
        'sql', format('select public.friendship_save_waiting_match(%L::uuid, null, 3::smallint, 3, null, null, %L::jsonb, %L::jsonb, null)::text',
                      ev_a, jsonb_build_array(p1, p3), jsonb_build_array(p2, p4)), 'expect', 'forbidden'),
      -- 4. CEO/ADMIN: 운영 payload 구분 정보(G8) · 그룹 순위 키(G9) · 운영진 목록(G3)
      jsonb_build_object('no', 4, 'name', 'CEO 운영 payload is_full_admin = true', 'role', 'authenticated', 'uid', v_ceo,
        'sql', format('select public.get_admin_friendship_event(%L) ->> ''is_full_admin''', v_tag || '-a'), 'expect', 'eq:true'),
      jsonb_build_object('no', 4, 'name', 'CEO 운영 payload ranking_groups 키 존재', 'role', 'authenticated', 'uid', v_ceo,
        'sql', format('select ((public.get_admin_friendship_event(%L)) ? ''ranking_groups'')::text', v_tag || '-a'), 'expect', 'eq:true'),
      jsonb_build_object('no', 4, 'name', 'CEO 운영진 목록 ok', 'role', 'authenticated', 'uid', v_ceo,
        'sql', format('select public.friendship_list_staff(%L::uuid)::text', ev_a), 'expect', 'ok'),
      -- 5. 상태 전환(G4 · G5)
      jsonb_build_object('no', 5, 'name', 'CEO live→finished · 대기 경기 남음 → unfinished_matches', 'role', 'authenticated', 'uid', v_ceo,
        'sql', format('select public.friendship_update_event(%L::uuid, %L::jsonb, 1)::text', ev_a, '{"status":"finished"}'), 'expect', 'reason:unfinished_matches'),
      jsonb_build_object('no', 5, 'name', 'CEO live→draft 건너뛰기 → invalid_status_transition', 'role', 'authenticated', 'uid', v_ceo,
        'sql', format('select public.friendship_update_event(%L::uuid, %L::jsonb, 1)::text', ev_a, '{"status":"draft"}'), 'expect', 'reason:invalid_status_transition'),
      jsonb_build_object('no', 5, 'name', 'CEO live→draw · 완료 경기 있음(진행 0) → has_progress_matches', 'role', 'authenticated', 'uid', v_ceo,
        'sql', format('select public.friendship_update_event(%L::uuid, %L::jsonb, 1)::text', ev_a, '{"status":"draw"}'), 'expect', 'reason:has_progress_matches'),
      jsonb_build_object('no', 5, 'name', 'CEO draft→live 건너뛰기 → invalid_status_transition', 'role', 'authenticated', 'uid', v_ceo,
        'sql', format('select public.friendship_update_event(%L::uuid, %L::jsonb, 1)::text', ev_b, '{"status":"live"}'), 'expect', 'reason:invalid_status_transition'),
      jsonb_build_object('no', 5, 'name', 'CEO finished→archived ok', 'role', 'authenticated', 'uid', v_ceo,
        'sql', format('select public.friendship_update_event(%L::uuid, %L::jsonb, 1)::text', ev_c, '{"status":"archived"}'), 'expect', 'ok'),
      jsonb_build_object('no', 5, 'name', '트리거 최종 방어: 직접 UPDATE draft→finished 거부', 'role', '', 'uid', '',
        'sql', format('update public.friendship_events set status = ''finished'' where id = %L::uuid returning id::text', ev_b), 'expect', 'error:%바로 바꿀 수 없습니다%'),
      -- 6. 시작 시각(G1)
      jsonb_build_object('no', 6, 'name', 'CEO starts_at 2026-12-13 10:00 +09:00 저장 ok', 'role', 'authenticated', 'uid', v_ceo,
        'sql', format('select public.friendship_update_event(%L::uuid, %L::jsonb, 1)::text', ev_a, '{"starts_at":"2026-12-13T10:00:00+09:00"}'), 'expect', 'ok'),
      jsonb_build_object('no', 6, 'name', 'CEO starts_at 날짜 불일치 → starts_at_date_mismatch', 'role', 'authenticated', 'uid', v_ceo,
        'sql', format('select public.friendship_update_event(%L::uuid, %L::jsonb, 1)::text', ev_a, '{"starts_at":"2026-12-14T10:00:00+09:00"}'), 'expect', 'reason:starts_at_date_mismatch'),
      jsonb_build_object('no', 6, 'name', 'CEO starts_at 시간대 없음 → invalid_value', 'role', 'authenticated', 'uid', v_ceo,
        'sql', format('select public.friendship_update_event(%L::uuid, %L::jsonb, 1)::text', ev_a, '{"starts_at":"2026-12-13T10:00:00"}'), 'expect', 'reason:invalid_value'),
      -- 7. 비활성 선수 보호(G17)
      jsonb_build_object('no', 7, 'name', 'CEO 대기 경기 선수 비활성화 → validation(deactivate_blocked)', 'role', 'authenticated', 'uid', v_ceo,
        'sql', format('select public.friendship_upsert_players(%L::uuid, %L::jsonb)::text', ev_a,
                      jsonb_build_array(jsonb_build_object('id', p1, 'name', 'probe1', 'club', 'PRB_T', 'stars', 0, 'group', '', 'member_id', null, 'active', false))),
        'expect', 'contains:deactivate_blocked'),
      jsonb_build_object('no', 7, 'name', '트리거 최종 방어: 직접 UPDATE 로 대기 경기 선수 비활성화 거부', 'role', '', 'uid', '',
        'sql', format('update public.friendship_players set active = false where id = %L::uuid returning id::text', p5), 'expect', 'error:%비활성화할 수 없습니다%'),
      jsonb_build_object('no', 7, 'name', 'CEO 비활성 선수 포함 대기 경기 추가 → inactive_player', 'role', 'authenticated', 'uid', v_ceo,
        'sql', format('select public.friendship_save_waiting_match(%L::uuid, null, 3::smallint, 3, null, null, %L::jsonb, %L::jsonb, null)::text',
                      ev_a, jsonb_build_array(p1, p6), jsonb_build_array(p2, p4)), 'expect', 'reason:inactive_player'),
      -- 8. 대기 경기 추가 · 수정(G16)
      jsonb_build_object('no', 8, 'name', 'CEO 대기 경기 추가(R3 #3) ok', 'role', 'authenticated', 'uid', v_ceo,
        'sql', format('select public.friendship_save_waiting_match(%L::uuid, null, 3::smallint, 3, null, null, %L::jsonb, %L::jsonb, null)::text',
                      ev_a, jsonb_build_array(p1, p3), jsonb_build_array(p2, p5)), 'expect', 'ok'),
      jsonb_build_object('no', 8, 'name', 'CEO 경기 번호 중복 → duplicate_seq', 'role', 'authenticated', 'uid', v_ceo,
        'sql', format('select public.friendship_save_waiting_match(%L::uuid, null, 3::smallint, 1, null, null, %L::jsonb, %L::jsonb, null)::text',
                      ev_a, jsonb_build_array(p1, p3), jsonb_build_array(p2, p5)), 'expect', 'reason:duplicate_seq'),
      jsonb_build_object('no', 8, 'name', 'CEO 같은 라운드 선수 중복 → player_round_conflict', 'role', 'authenticated', 'uid', v_ceo,
        'sql', format('select public.friendship_save_waiting_match(%L::uuid, null, 1::smallint, 9, null, null, %L::jsonb, %L::jsonb, null)::text',
                      ev_a, jsonb_build_array(p1, p5), jsonb_build_array(p2, p3)), 'expect', 'reason:player_round_conflict'),
      jsonb_build_object('no', 8, 'name', 'CEO 완료 경기 수정 시도 → not_waiting', 'role', 'authenticated', 'uid', v_ceo,
        'sql', format('select public.friendship_save_waiting_match(%L::uuid, %L::uuid, 2::smallint, 2, null, null, %L::jsonb, %L::jsonb, 1)::text',
                      ev_a, m2, jsonb_build_array(p1, p5), jsonb_build_array(p3, p4)), 'expect', 'reason:not_waiting'),
      jsonb_build_object('no', 8, 'name', 'CEO 대기 경기 수정 version 불일치 → stale', 'role', 'authenticated', 'uid', v_ceo,
        'sql', format('select public.friendship_save_waiting_match(%L::uuid, %L::uuid, 1::smallint, 1, null, null, %L::jsonb, %L::jsonb, 99)::text',
                      ev_a, m1, jsonb_build_array(p1, p3), jsonb_build_array(p2, p5)), 'expect', 'reason:stale'),
      jsonb_build_object('no', 8, 'name', 'CEO 다른 행사 경기 id 로 수정 → not_found', 'role', 'authenticated', 'uid', v_ceo,
        'sql', format('select public.friendship_save_waiting_match(%L::uuid, %L::uuid, 1::smallint, 1, null, null, %L::jsonb, %L::jsonb, 1)::text',
                      ev_b, m1, jsonb_build_array(p1, p3), jsonb_build_array(p2, p5)), 'expect', 'reason:not_found'),
      -- 9. 보관 행사 기록 보호(G5)
      jsonb_build_object('no', 9, 'name', 'CEO 보관 행사 클럽 등록 → event_status_not_allowed', 'role', 'authenticated', 'uid', v_ceo,
        'sql', format('select public.friendship_upsert_club(%L::uuid, %L, %L, null, null, null, 1::smallint)::text', ev_d, 'PRB_X', 'x'), 'expect', 'reason:event_status_not_allowed'),
      jsonb_build_object('no', 9, 'name', 'CEO 보관 행사 코트 교체 → event_status_not_allowed', 'role', 'authenticated', 'uid', v_ceo,
        'sql', format('select public.friendship_set_courts(%L::uuid, %L::jsonb)::text', ev_d, '[{"court_no":1}]'), 'expect', 'reason:event_status_not_allowed'),
      jsonb_build_object('no', 9, 'name', 'CEO 보관 행사 대진 교체 → event_status_not_allowed', 'role', 'authenticated', 'uid', v_ceo,
        'sql', format('select public.friendship_replace_draw(%L::uuid, %L::jsonb)::text', ev_d, jsonb_build_array(jsonb_build_object('round', 1, 'seq', 1, 'team1', jsonb_build_array(p1, p2), 'team2', jsonb_build_array(p3, p4)))),
        'expect', 'reason:event_status_not_allowed'),
      jsonb_build_object('no', 9, 'name', '트리거 최종 방어: 보관 행사에 직접 INSERT 거부', 'role', '', 'uid', '',
        'sql', format('insert into public.friendship_courts (event_id, court_no) values (%L::uuid, 1) returning court_no::text', ev_d), 'expect', 'error:%보관%')
    );

    -- 10~12. 행사별 운영진 범위 — 위 검사가 끝난 '뒤' 순서대로 임시 부여(→ 마지막에 ROLLBACK)
    specs := specs
      || jsonb_build_object('action', 'grant_scorer_a')
      || jsonb_build_object('no', 10, 'name', 'A scorer → 운영 payload my_role = scorer', 'role', 'authenticated', 'uid', v_member,
           'sql', format('select public.get_admin_friendship_event(%L) ->> ''my_role''', v_tag || '-a'), 'expect', 'eq:scorer')
      || jsonb_build_object('no', 10, 'name', 'A scorer → staff_role = scorer · is_full_admin = false', 'role', 'authenticated', 'uid', v_member,
           'sql', format('select (x ->> ''staff_role'') || ''/'' || (x ->> ''is_full_admin'') from (select public.get_admin_friendship_event(%L) x) y', v_tag || '-a'), 'expect', 'eq:scorer/false')
      || jsonb_build_object('no', 10, 'name', 'A scorer → 운영진 목록 forbidden', 'role', 'authenticated', 'uid', v_member,
           'sql', format('select public.friendship_list_staff(%L::uuid)::text', ev_a), 'expect', 'forbidden')
      || jsonb_build_object('no', 10, 'name', 'A scorer → 대기 경기 추가 forbidden(scorer 권한 확대 없음)', 'role', 'authenticated', 'uid', v_member,
           'sql', format('select public.friendship_save_waiting_match(%L::uuid, null, 3::smallint, 3, null, null, %L::jsonb, %L::jsonb, null)::text',
                         ev_a, jsonb_build_array(p1, p3), jsonb_build_array(p2, p5)), 'expect', 'forbidden')
      || jsonb_build_object('action', 'grant_admin_a')
      || jsonb_build_object('no', 11, 'name', 'A admin → staff_role = admin · is_full_admin = false', 'role', 'authenticated', 'uid', v_member,
           'sql', format('select (x ->> ''staff_role'') || ''/'' || (x ->> ''is_full_admin'') from (select public.get_admin_friendship_event(%L) x) y', v_tag || '-a'), 'expect', 'eq:admin/false')
      || jsonb_build_object('no', 11, 'name', 'A admin → 운영진 목록 ok · 이메일 키 없음', 'role', 'authenticated', 'uid', v_member,
           'sql', format('select public.friendship_list_staff(%L::uuid)::text', ev_a), 'expect', 'lacks:email')
      || jsonb_build_object('no', 11, 'name', 'A admin → 대기 경기 추가 ok', 'role', 'authenticated', 'uid', v_member,
           'sql', format('select public.friendship_save_waiting_match(%L::uuid, null, 3::smallint, 3, null, null, %L::jsonb, %L::jsonb, null)::text',
                         ev_a, jsonb_build_array(p1, p3), jsonb_build_array(p2, p5)), 'expect', 'ok')
      || jsonb_build_object('action', 'grant_admin_c')
      || jsonb_build_object('no', 11, 'name', 'C admin(행사 운영진) → finished→archived 불가(archive_requires_full_admin)', 'role', 'authenticated', 'uid', v_member,
           'sql', format('select public.friendship_update_event(%L::uuid, %L::jsonb, 1)::text', ev_c, '{"status":"archived"}'), 'expect', 'reason:archive_requires_full_admin')
      || jsonb_build_object('action', 'revoke_a_grant_admin_b')
      || jsonb_build_object('no', 12, 'name', 'B admin → A 운영진 목록 forbidden(행사 간 차단)', 'role', 'authenticated', 'uid', v_member,
           'sql', format('select public.friendship_list_staff(%L::uuid)::text', ev_a), 'expect', 'forbidden')
      || jsonb_build_object('no', 12, 'name', 'B admin → A 대기 경기 추가 forbidden(행사 간 차단)', 'role', 'authenticated', 'uid', v_member,
           'sql', format('select public.friendship_save_waiting_match(%L::uuid, null, 3::smallint, 3, null, null, %L::jsonb, %L::jsonb, null)::text',
                         ev_a, jsonb_build_array(p1, p3), jsonb_build_array(p2, p5)), 'expect', 'forbidden')
      || jsonb_build_object('no', 12, 'name', 'B admin → A 운영 payload null', 'role', 'authenticated', 'uid', v_member,
           'sql', format('select coalesce(public.get_admin_friendship_event(%L)::text, %L)', v_tag || '-a', '<null>'), 'expect', 'null');

    -- ───── 검사 실행(각각 서브트랜잭션 → ROLLBACK) ─────
    FOR s IN SELECT * FROM jsonb_array_elements(specs) LOOP
      v_state := NULL; v_msg := NULL; v_out := NULL;
      IF s ? 'action' THEN
        IF v_member IS NOT NULL THEN
          IF s->>'action' = 'grant_scorer_a' THEN
            INSERT INTO public.friendship_staff (event_id, user_id, role) VALUES (ev_a, v_member::uuid, 'scorer');
          ELSIF s->>'action' = 'grant_admin_a' THEN
            UPDATE public.friendship_staff SET role = 'admin' WHERE event_id = ev_a AND user_id = v_member::uuid;
          ELSIF s->>'action' = 'grant_admin_c' THEN
            INSERT INTO public.friendship_staff (event_id, user_id, role) VALUES (ev_c, v_member::uuid, 'admin');
          ELSIF s->>'action' = 'revoke_a_grant_admin_b' THEN
            DELETE FROM public.friendship_staff WHERE user_id = v_member::uuid AND event_id IN (ev_a, ev_c);
            INSERT INTO public.friendship_staff (event_id, user_id, role) VALUES (ev_b, v_member::uuid, 'admin');
          END IF;
        END IF;
        CONTINUE;
      END IF;
      IF s->>'role' = 'authenticated' AND coalesce(s->>'uid', '') = '' THEN
        res := res || jsonb_build_object('no', (s->>'no')::int, 'check_name', s->>'name', 'ok', false, 'detail', 'SKIPPED: 검증용 계정 없음');
        CONTINUE;
      END IF;
      BEGIN
        IF coalesce(s->>'role', '') <> '' THEN
          EXECUTE format('SET LOCAL ROLE %I', s->>'role');
          PERFORM set_config('request.jwt.claims',
                    CASE WHEN s->>'role' = 'anon' THEN '{"role":"anon"}'
                         ELSE json_build_object('sub', s->>'uid', 'role', 'authenticated')::text END, true);
          PERFORM set_config('request.jwt.claim.sub', coalesce(s->>'uid', ''), true);
          PERFORM set_config('request.jwt.claim.role', s->>'role', true);
        END IF;
        EXECUTE s->>'sql' INTO v_out;
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'FRPROBE_OK:' || coalesce(v_out, '<null>');
      EXCEPTION WHEN others THEN
        v_state := SQLSTATE; v_msg := SQLERRM;
      END;
      IF v_msg LIKE 'FRPROBE_OK:%' THEN v_out := substr(v_msg, 12); v_state := 'OK'; END IF;
      v_exp := s->>'expect';
      v_ok := CASE
                WHEN v_exp = 'denied'    THEN v_state = '42501' AND v_msg ILIKE 'permission denied%'
                WHEN v_exp = 'ok'        THEN v_state = 'OK' AND v_out LIKE '{%' AND (v_out::jsonb ->> 'ok') = 'true'
                WHEN v_exp = 'forbidden' THEN v_state = 'OK' AND v_out LIKE '{%' AND (v_out::jsonb ->> 'reason') = 'forbidden'
                WHEN v_exp = 'null'      THEN v_state = 'OK' AND v_out = '<null>'
                WHEN v_exp = 'notnull'   THEN v_state = 'OK' AND v_out <> '<null>'
                WHEN v_exp = 'exec'      THEN v_state = 'OK'
                WHEN v_exp LIKE 'reason:%' THEN v_state = 'OK' AND v_out LIKE '{%' AND (v_out::jsonb ->> 'reason') = substr(v_exp, 8)
                WHEN v_exp LIKE 'eq:%'      THEN v_state = 'OK' AND v_out = substr(v_exp, 4)
                WHEN v_exp LIKE 'contains:%' THEN v_state = 'OK' AND position(substr(v_exp, 10) IN v_out) > 0
                WHEN v_exp LIKE 'lacks:%'   THEN v_state = 'OK' AND v_out LIKE '{%' AND (v_out::jsonb ->> 'ok') = 'true' AND position(substr(v_exp, 7) IN v_out) = 0
                WHEN v_exp LIKE 'error:%'   THEN v_state <> 'OK' AND v_msg ILIKE substr(v_exp, 7)
                ELSE false END;
      res := res || jsonb_build_object('no', (s->>'no')::int, 'check_name', s->>'name', 'ok', coalesce(v_ok, false),
               'detail', 'expect=' || v_exp || ' · got=' ||
                         CASE WHEN v_state = 'OK' THEN left(coalesce(v_out, ''), 90) ELSE v_state || ' ' || left(coalesce(v_msg, ''), 80) END);
    END LOOP;

    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'FRPROBE_ROLLBACK_ALL';
  EXCEPTION WHEN others THEN
    IF SQLERRM <> 'FRPROBE_ROLLBACK_ALL' THEN
      res := res || jsonb_build_object('no', 0, 'check_name', '검사 중 예기치 못한 오류(전체 ROLLBACK 됨)', 'ok', false,
               'detail', SQLSTATE || ' ' || left(SQLERRM, 120));
    END IF;
  END;   -- ← 여기서 테스트 데이터 · 모든 시도가 ROLLBACK 된 상태

  res := res || jsonb_build_object('no', 0, 'check_name', '검증용 계정(CEO/ADMIN 1 · MEMBER 1) 확보', 'ok', v_ceo IS NOT NULL AND v_member IS NOT NULL,
           'detail', 'ceo_or_admin=' || (v_ceo IS NOT NULL)::text || ' · member=' || (v_member IS NOT NULL)::text);

  after_counts := (SELECT COUNT(*) FROM public.friendship_events) || '/' || (SELECT COUNT(*) FROM public.friendship_players) || '/'
               || (SELECT COUNT(*) FROM public.friendship_matches) || '/' || (SELECT COUNT(*) FROM public.friendship_score_history) || '/'
               || (SELECT COUNT(*) FROM public.friendship_staff);
  res := res || jsonb_build_object('no', 99, 'check_name', '테스트 데이터 잔존 없음(테스트 slug 0 · friendship 행 수 실행 전과 같음)',
           'ok', before_counts = after_counts AND NOT EXISTS (SELECT 1 FROM public.friendship_events WHERE slug LIKE 'zz-f11probe-%'),
           'detail', 'events/players/matches/history/staff before=' || before_counts || ' · after=' || after_counts);

  PERFORM set_config('friendship.f11_probe_result', res::text, false);
END $$;

SELECT (r ->> 'no')::int AS no, r ->> 'check_name' AS check_name, (r ->> 'ok')::boolean AS ok, r ->> 'detail' AS detail
  FROM jsonb_array_elements(current_setting('friendship.f11_probe_result', true)::jsonb) WITH ORDINALITY AS x(r, i)
 ORDER BY (r ->> 'no')::int, i;
