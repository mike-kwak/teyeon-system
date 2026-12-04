-- ============================================================================
-- verify_friendship_f1_2_permissions_ROLLBACK_ONLY.sql   (FRIENDSHIP F1.2 — 운영 권한 · 규칙 실측)
--
--   무엇을 하나
--     실제 역할(anon / 운영진 아닌 MEMBER / CEO·ADMIN / 행사별 scorer · admin)로 F1.2 의 새 RPC · 바뀐 RPC · 새 트리거를
--     '실행'해 설계대로 막히고 열리는지 확인한다. 결과 컬럼: no | check_name | ok | detail.
--
--   데이터가 남지 않는 구조(F1 · F1.1 권한 실측과 같은 방식)
--     · 테스트 행사(slug 'zz-f12probe-…') · 클럽 · 선수 · 코트 · 경기 · staff 를 '하나의 서브트랜잭션' 안에서 만들고,
--       모든 검사가 끝나면 그 서브트랜잭션을 강제 예외로 ROLLBACK 한다(성공/실패와 무관하게 항상).
--     · 각 검사도 각자 서브트랜잭션 안에서 실행 후 즉시 ROLLBACK(SET LOCAL ROLE · JWT 설정도 원복) → 검사끼리 영향 없음.
--     · 결과는 변수에 모았다가 ROLLBACK 이후 출력한다. 마지막 행(99)에서 테스트 slug 0 · 행 수 불변을 다시 확인한다.
--     · 기존 계정의 역할 · 권한 · 프로필은 바꾸지 않는다. 검증용 MEMBER 는 '교류전 운영진이 아닌' 회원을 읽어서 고른다(id 출력 안 함).
--     · 실제 행사 데이터는 읽기만 한다(CEO 목록에 테스트 행사가 '포함'되는지만 본다).
--     · Realtime: ROLLBACK 된 변경은 발행되지 않는다. 이력 identity 번호가 몇 개 소비될 수 있다(값 공백만 생김).
--   전제: F1 + F1.1 + F1.2 적용 완료 · profiles 에 CEO/ADMIN 1명 이상 · 운영진 아닌 MEMBER 1명 이상.
--   실행: Supabase SQL Editor 에서 통째로 실행. 교류전 운영 중이 아닌 시간 권장.
-- ============================================================================

DO $$
DECLARE
  res      jsonb := '[]'::jsonb;
  v_ceo    text;
  v_member text;
  v_tag    text := 'zz-f12probe-' || substr(md5(random()::text || clock_timestamp()::text), 1, 10);
  ev_a uuid; ev_b uuid; ev_c uuid; ev_d uuid; ev_e uuid;
  ca_t uuid; ca_m uuid; cb uuid; cc uuid;
  p1 uuid; p2 uuid; p3 uuid; p4 uuid; p5 uuid; p6 uuid; p7 uuid; p8 uuid; p9 uuid;
  b1 uuid; b2 uuid; b3 uuid; b4 uuid; b5 uuid;
  c1 uuid; c2 uuid; c3 uuid; c4 uuid;
  m_wait uuid; m_conf uuid; m_ok uuid; m_inact uuid; m_b uuid; m_cfin uuid; m_darch uuid; m_cdone uuid;
  v_dver integer;
  specs jsonb;
  s     jsonb;
  v_state text; v_msg text; v_out text; v_ok boolean; v_exp text;
  before_counts text;
  after_counts  text;
BEGIN
  SELECT p.id::text INTO v_ceo FROM public.profiles p
   WHERE upper(btrim(coalesce(p.role::text, ''))) IN ('CEO', 'ADMIN') ORDER BY p.id LIMIT 1;
  SELECT p.id::text INTO v_member FROM public.profiles p
   WHERE upper(btrim(coalesce(p.role::text, ''))) = 'MEMBER'
     AND NOT EXISTS (SELECT 1 FROM public.friendship_staff s WHERE s.user_id::text = p.id::text)
   ORDER BY p.id LIMIT 1;
  before_counts := (SELECT COUNT(*) FROM public.friendship_events) || '/' || (SELECT COUNT(*) FROM public.friendship_players) || '/'
                || (SELECT COUNT(*) FROM public.friendship_matches) || '/' || (SELECT COUNT(*) FROM public.friendship_score_history) || '/'
                || (SELECT COUNT(*) FROM public.friendship_staff);

  BEGIN   -- ───── 테스트 데이터 + 전체 검사(마지막에 항상 ROLLBACK) ─────
    -- A: live(규칙 · 코트) · B: draft(대진 교체용) · C: finished(규칙 · 코트 · 완료 1 · 취소 1) · D: archived(취소 1)
    -- E: draw(규칙 · 코트 · 대기 경기 0) — 최초 운영 시작 조건 유지 확인
    INSERT INTO public.friendship_events (slug, title, status, win_score, tie_policy)
    VALUES (v_tag || '-a', 'F12 PROBE A', 'live', 6, 'reject') RETURNING id INTO ev_a;
    INSERT INTO public.friendship_events (slug, title, status) VALUES (v_tag || '-b', 'F12 PROBE B', 'draft') RETURNING id INTO ev_b;
    INSERT INTO public.friendship_events (slug, title, status, win_score, tie_policy)
    VALUES (v_tag || '-c', 'F12 PROBE C', 'finished', 6, 'reject') RETURNING id INTO ev_c;
    INSERT INTO public.friendship_events (slug, title, status, win_score, tie_policy)
    VALUES (v_tag || '-d', 'F12 PROBE D', 'finished', 6, 'reject') RETURNING id INTO ev_d;

    INSERT INTO public.friendship_clubs (event_id, code, name) VALUES (ev_a, 'PRB_T', 'PROBE T') RETURNING id INTO ca_t;
    INSERT INTO public.friendship_clubs (event_id, code, name) VALUES (ev_a, 'PRB_M', 'PROBE M') RETURNING id INTO ca_m;
    INSERT INTO public.friendship_players (event_id, club_id, display_name) VALUES (ev_a, ca_t, 'probe1') RETURNING id INTO p1;
    INSERT INTO public.friendship_players (event_id, club_id, display_name) VALUES (ev_a, ca_t, 'probe2') RETURNING id INTO p2;
    INSERT INTO public.friendship_players (event_id, club_id, display_name) VALUES (ev_a, ca_m, 'probe3') RETURNING id INTO p3;
    INSERT INTO public.friendship_players (event_id, club_id, display_name) VALUES (ev_a, ca_m, 'probe4') RETURNING id INTO p4;
    INSERT INTO public.friendship_players (event_id, club_id, display_name) VALUES (ev_a, ca_t, 'probe5') RETURNING id INTO p5;
    INSERT INTO public.friendship_players (event_id, club_id, display_name) VALUES (ev_a, ca_m, 'probe6') RETURNING id INTO p6;
    INSERT INTO public.friendship_players (event_id, club_id, display_name) VALUES (ev_a, ca_t, 'probe7') RETURNING id INTO p7;
    INSERT INTO public.friendship_players (event_id, club_id, display_name) VALUES (ev_a, ca_m, 'probe8') RETURNING id INTO p8;
    INSERT INTO public.friendship_players (event_id, club_id, display_name, active) VALUES (ev_a, ca_t, 'probe9', false) RETURNING id INTO p9;
    INSERT INTO public.friendship_courts (event_id, court_no) VALUES (ev_a, 1);
    INSERT INTO public.friendship_matches (event_id, round, seq, t1p1, t1p2, t2p1, t2p2)
    VALUES (ev_a, 1, 1, p1, p3, p2, p4) RETURNING id INTO m_wait;                                         -- R1 대기
    INSERT INTO public.friendship_matches (event_id, round, seq, t1p1, t1p2, t2p1, t2p2, status)
    VALUES (ev_a, 1, 2, p1, p5, p6, p7, 'cancelled') RETURNING id INTO m_conf;                            -- R1 취소(p1 이 R1 대기와 겹침)
    INSERT INTO public.friendship_matches (event_id, round, seq, t1p1, t1p2, t2p1, t2p2, status)
    VALUES (ev_a, 3, 3, p5, p6, p7, p8, 'cancelled') RETURNING id INTO m_ok;                              -- R3 취소(겹침 없음)
    INSERT INTO public.friendship_matches (event_id, round, seq, t1p1, t1p2, t2p1, t2p2, status)
    VALUES (ev_a, 4, 4, p9, p6, p7, p8, 'cancelled') RETURNING id INTO m_inact;                           -- R4 취소(p9 비활성)

    INSERT INTO public.friendship_clubs (event_id, code, name) VALUES (ev_b, 'PRB_B', 'PROBE B') RETURNING id INTO cb;
    INSERT INTO public.friendship_players (event_id, club_id, display_name) VALUES (ev_b, cb, 'pb1') RETURNING id INTO b1;
    INSERT INTO public.friendship_players (event_id, club_id, display_name) VALUES (ev_b, cb, 'pb2') RETURNING id INTO b2;
    INSERT INTO public.friendship_players (event_id, club_id, display_name) VALUES (ev_b, cb, 'pb3') RETURNING id INTO b3;
    INSERT INTO public.friendship_players (event_id, club_id, display_name) VALUES (ev_b, cb, 'pb4') RETURNING id INTO b4;
    INSERT INTO public.friendship_players (event_id, club_id, display_name) VALUES (ev_b, cb, 'pb5') RETURNING id INTO b5;
    INSERT INTO public.friendship_matches (event_id, round, seq, t1p1, t1p2, t2p1, t2p2)
    VALUES (ev_b, 1, 1, b1, b2, b3, b4) RETURNING id INTO m_b;                                            -- 기존 대진 1경기

    INSERT INTO public.friendship_clubs (event_id, code, name) VALUES (ev_c, 'PRB_C', 'PROBE C') RETURNING id INTO cc;
    INSERT INTO public.friendship_players (event_id, club_id, display_name) VALUES (ev_c, cc, 'pc1') RETURNING id INTO c1;
    INSERT INTO public.friendship_players (event_id, club_id, display_name) VALUES (ev_c, cc, 'pc2') RETURNING id INTO c2;
    INSERT INTO public.friendship_players (event_id, club_id, display_name) VALUES (ev_c, cc, 'pc3') RETURNING id INTO c3;
    INSERT INTO public.friendship_players (event_id, club_id, display_name) VALUES (ev_c, cc, 'pc4') RETURNING id INTO c4;
    INSERT INTO public.friendship_courts (event_id, court_no) VALUES (ev_c, 3);
    INSERT INTO public.friendship_matches (event_id, round, seq, t1p1, t1p2, t2p1, t2p2, status, score1, score2, completed_at)
    VALUES (ev_c, 1, 1, c1, c2, c3, c4, 'complete', 6, 2, now()) RETURNING id INTO m_cdone;               -- 완료(점수 보존 확인용)
    INSERT INTO public.friendship_matches (event_id, round, seq, t1p1, t1p2, t2p1, t2p2, status)
    VALUES (ev_c, 2, 2, c1, c3, c2, c4, 'cancelled') RETURNING id INTO m_cfin;                            -- 종료 행사의 취소 경기

    INSERT INTO public.friendship_clubs (event_id, code, name) VALUES (ev_d, 'PRB_D', 'PROBE D');
    INSERT INTO public.friendship_players (event_id, club_id, display_name)
    SELECT ev_d, k.id, 'pd' || g FROM public.friendship_clubs k, generate_series(1, 4) g WHERE k.event_id = ev_d;
    INSERT INTO public.friendship_matches (event_id, round, seq, t1p1, t1p2, t2p1, t2p2, status)
    SELECT ev_d, 1, 1, (array_agg(id ORDER BY display_name))[1], (array_agg(id ORDER BY display_name))[2],
           (array_agg(id ORDER BY display_name))[3], (array_agg(id ORDER BY display_name))[4], 'cancelled'
      FROM public.friendship_players WHERE event_id = ev_d RETURNING id INTO m_darch;
    UPDATE public.friendship_events SET status = 'archived' WHERE id = ev_d RETURNING version INTO v_dver; -- finished → archived
    INSERT INTO public.friendship_events (slug, title, status, win_score, tie_policy)
    VALUES (v_tag || '-e', 'F12 PROBE E', 'draw', 6, 'reject') RETURNING id INTO ev_e;
    INSERT INTO public.friendship_courts (event_id, court_no) VALUES (ev_e, 1);

    -- expect: denied · forbidden · ok · null · notnull · reason:<r> · eq:<v> · contains:<s> · lacks:<s> · error:<ILIKE 패턴>
    specs := jsonb_build_array(
      -- 1. 행사 목록(H5) — anon · 운영진 아닌 회원 · CEO/ADMIN
      jsonb_build_object('no', 1, 'name', 'anon friendship_list_admin_events 실행 불가', 'role', 'anon', 'uid', '',
        'sql', 'select public.friendship_list_admin_events()::text', 'expect', 'denied'),
      jsonb_build_object('no', 2, 'name', '운영진 아닌 MEMBER 행사 목록 → forbidden', 'role', 'authenticated', 'uid', v_member,
        'sql', 'select public.friendship_list_admin_events()::text', 'expect', 'forbidden'),
      jsonb_build_object('no', 3, 'name', 'CEO/ADMIN 행사 목록 → 테스트 행사 5개 포함', 'role', 'authenticated', 'uid', v_ceo,
        'sql', format('select count(*)::text from jsonb_array_elements(public.friendship_list_admin_events() -> ''events'') x where x ->> ''slug'' like %L', v_tag || '-%'),
        'expect', 'eq:5'),
      jsonb_build_object('no', 4, 'name', 'CEO/ADMIN 행사 목록 → 민감정보 · 명단 키 없음', 'role', 'authenticated', 'uid', v_ceo,
        'sql', format('select (position(''email'' in t) + position(''player'' in t) + position(''member_id'' in t) + position(''rules_text'' in t) + position(''banner'' in t) + position(''created_by'' in t))::text from (select public.friendship_list_admin_events()::text t) x'),
        'expect', 'eq:0'),
      jsonb_build_object('no', 5, 'name', 'CEO/ADMIN 목록 항목 키(event_id · slug · status · starts_at · my_role)', 'role', 'authenticated', 'uid', v_ceo,
        'sql', format('select (x ? ''event_id'' and x ? ''slug'' and x ? ''status'' and x ? ''starts_at'' and x ? ''my_role'' and x ->> ''my_role'' = ''admin'')::text from jsonb_array_elements(public.friendship_list_admin_events() -> ''events'') x where x ->> ''slug'' = %L', v_tag || '-a'),
        'expect', 'eq:true'),
      -- 2. 전체 대진 교체(H1) — B(draft · 기존 1경기)
      jsonb_build_object('no', 10, 'name', '대진 교체: 같은 라운드 같은 선수 → player_round_conflict', 'role', 'authenticated', 'uid', v_ceo,
        'sql', format('select public.friendship_replace_draw(%L::uuid, %L::jsonb)::text', ev_b, jsonb_build_array(
                 jsonb_build_object('round', 1, 'seq', 1, 'team1', jsonb_build_array(b1, b2), 'team2', jsonb_build_array(b3, b4)),
                 jsonb_build_object('round', 1, 'seq', 2, 'team1', jsonb_build_array(b1, b5), 'team2', jsonb_build_array(b2, b3)))),
        'expect', 'reason:player_round_conflict'),
      jsonb_build_object('no', 11, 'name', '대진 교체 실패 → 기존 대진 그대로(경기 id · 수 · 선수)', 'role', '', 'uid', '',
        'sql', format('select (select count(*) from public.friendship_matches where event_id = %L::uuid)::text || ''/'' || (select (t1p1 = %L::uuid)::text from public.friendship_matches where id = %L::uuid)',
                      ev_b, b1, m_b),
        'expect', 'eq:1/true'),
      jsonb_build_object('no', 12, 'name', '대진 교체: 한 경기 안 같은 선수 → invalid_match', 'role', 'authenticated', 'uid', v_ceo,
        'sql', format('select public.friendship_replace_draw(%L::uuid, %L::jsonb)::text', ev_b, jsonb_build_array(
                 jsonb_build_object('round', 1, 'seq', 1, 'team1', jsonb_build_array(b1, b1), 'team2', jsonb_build_array(b3, b4)))),
        'expect', 'reason:invalid_match'),
      jsonb_build_object('no', 13, 'name', '대진 교체: 다른 라운드 같은 선수 → 허용', 'role', 'authenticated', 'uid', v_ceo,
        'sql', format('select public.friendship_replace_draw(%L::uuid, %L::jsonb)::text', ev_b, jsonb_build_array(
                 jsonb_build_object('round', 1, 'seq', 1, 'team1', jsonb_build_array(b1, b2), 'team2', jsonb_build_array(b3, b4)),
                 jsonb_build_object('round', 2, 'seq', 2, 'team1', jsonb_build_array(b1, b5), 'team2', jsonb_build_array(b2, b3)))),
        'expect', 'ok'),
      jsonb_build_object('no', 14, 'name', '대진 교체: live 행사 → event_status_not_allowed(전체 교체 금지 유지)', 'role', 'authenticated', 'uid', v_ceo,
        'sql', format('select public.friendship_replace_draw(%L::uuid, %L::jsonb)::text', ev_a, jsonb_build_array(
                 jsonb_build_object('round', 1, 'seq', 1, 'team1', jsonb_build_array(p1, p2), 'team2', jsonb_build_array(p3, p4)))),
        'expect', 'reason:event_status_not_allowed'),
      jsonb_build_object('no', 15, 'name', '대진 교체: 운영진 아닌 MEMBER → forbidden', 'role', 'authenticated', 'uid', v_member,
        'sql', format('select public.friendship_replace_draw(%L::uuid, %L::jsonb)::text', ev_b, jsonb_build_array(
                 jsonb_build_object('round', 1, 'seq', 1, 'team1', jsonb_build_array(b1, b2), 'team2', jsonb_build_array(b3, b4)))),
        'expect', 'forbidden'),
      -- 3. 취소 경기 복원(H2) — A(live)
      jsonb_build_object('no', 20, 'name', '복원: 같은 라운드 선수 중복 → player_round_conflict', 'role', 'authenticated', 'uid', v_ceo,
        'sql', format('select public.friendship_set_match_cancelled(%L::uuid, false, null, 1)::text', m_conf), 'expect', 'reason:player_round_conflict'),
      jsonb_build_object('no', 21, 'name', '복원 실패 → 경기 상태 · version · 이력 그대로', 'role', '', 'uid', '',
        'sql', format('select status || ''/'' || version || ''/'' || (select count(*) from public.friendship_score_history where match_id = %L::uuid) from public.friendship_matches where id = %L::uuid', m_conf, m_conf),
        'expect', 'eq:cancelled/1/0'),
      jsonb_build_object('no', 22, 'name', '복원: 비활성 선수 → inactive_player', 'role', 'authenticated', 'uid', v_ceo,
        'sql', format('select public.friendship_set_match_cancelled(%L::uuid, false, null, 1)::text', m_inact), 'expect', 'reason:inactive_player'),
      jsonb_build_object('no', 23, 'name', '복원: 오래된 version → stale', 'role', 'authenticated', 'uid', v_ceo,
        'sql', format('select public.friendship_set_match_cancelled(%L::uuid, false, null, 99)::text', m_ok), 'expect', 'reason:stale'),
      jsonb_build_object('no', 24, 'name', '복원: 정상(겹침 없음) → ok', 'role', 'authenticated', 'uid', v_ceo,
        'sql', format('select public.friendship_set_match_cancelled(%L::uuid, false, null, 1)::text', m_ok), 'expect', 'ok'),
      jsonb_build_object('no', 25, 'name', '복원: 종료(finished) 행사 → event_status_not_allowed', 'role', 'authenticated', 'uid', v_ceo,
        'sql', format('select public.friendship_set_match_cancelled(%L::uuid, false, null, 1)::text', m_cfin), 'expect', 'reason:event_status_not_allowed'),
      jsonb_build_object('no', 26, 'name', '복원: 보관(archived) 행사 → event_status_not_allowed', 'role', 'authenticated', 'uid', v_ceo,
        'sql', format('select public.friendship_set_match_cancelled(%L::uuid, false, null, 1)::text', m_darch), 'expect', 'reason:event_status_not_allowed'),
      jsonb_build_object('no', 27, 'name', '복원: 운영진 아닌 MEMBER → forbidden', 'role', 'authenticated', 'uid', v_member,
        'sql', format('select public.friendship_set_match_cancelled(%L::uuid, false, null, 1)::text', m_ok), 'expect', 'forbidden'),
      jsonb_build_object('no', 28, 'name', '대기 경기 취소(F1 규칙) 그대로 → ok', 'role', 'authenticated', 'uid', v_ceo,
        'sql', format('select public.friendship_set_match_cancelled(%L::uuid, true, %L, 1)::text', m_wait, 'probe'), 'expect', 'ok'),
      -- 4. 종료 취소(H3) · 종료 행사 경기 보호(H4) — C(finished · 대기 0)
      jsonb_build_object('no', 30, 'name', '종료 취소: 대기 0 이어도 finished → live(CEO/ADMIN)', 'role', 'authenticated', 'uid', v_ceo,
        'sql', format('select public.friendship_update_event(%L::uuid, %L::jsonb, 1)::text', ev_c, '{"status":"live"}'), 'expect', 'ok'),
      jsonb_build_object('no', 31, 'name', '종료 취소 후 완료 경기 점수 보존(6:2)', 'role', 'authenticated', 'uid', v_ceo,
        'sql', format('select (public.friendship_update_event(%L::uuid, %L::jsonb, 1) ->> ''ok'') || ''/'' || (select string_agg((m ->> ''score1'') || '':'' || (m ->> ''score2''), '','') from jsonb_array_elements(public.get_admin_friendship_event(%L) -> ''matches'') m where m ->> ''status'' = ''complete'')',
                      ev_c, '{"status":"live"}', v_tag || '-c'),
        'expect', 'eq:true/6:2'),
      jsonb_build_object('no', 32, 'name', '종료 취소: 오래된 version → stale', 'role', 'authenticated', 'uid', v_ceo,
        'sql', format('select public.friendship_update_event(%L::uuid, %L::jsonb, 99)::text', ev_c, '{"status":"live"}'), 'expect', 'reason:stale'),
      jsonb_build_object('no', 33, 'name', '종료 취소: 운영진 아닌 MEMBER → forbidden', 'role', 'authenticated', 'uid', v_member,
        'sql', format('select public.friendship_update_event(%L::uuid, %L::jsonb, 1)::text', ev_c, '{"status":"live"}'), 'expect', 'forbidden'),
      jsonb_build_object('no', 34, 'name', '보관(archived) → live 직접 전환 → invalid_status_transition', 'role', 'authenticated', 'uid', v_ceo,
        'sql', format('select public.friendship_update_event(%L::uuid, %L::jsonb, %s)::text', ev_d, '{"status":"live"}', v_dver),
        'expect', 'reason:invalid_status_transition'),
      jsonb_build_object('no', 35, 'name', '최초 운영 시작(draw → live) 대기 0 → 여전히 거부(F1 조건 유지)', 'role', 'authenticated', 'uid', v_ceo,
        'sql', format('select public.friendship_update_event(%L::uuid, %L::jsonb, 1)::text', ev_e, '{"status":"live"}'),
        'expect', 'contains:대기 경기가 없어'),
      jsonb_build_object('no', 36, 'name', '종료 행사에 대기 경기 직접 추가(RPC 우회) → 트리거 거부', 'role', '', 'uid', '',
        'sql', format('insert into public.friendship_matches (event_id, round, seq, t1p1, t1p2, t2p1, t2p2) values (%L::uuid, 9, 9, %L::uuid, %L::uuid, %L::uuid, %L::uuid) returning id::text', ev_c, c1, c2, c3, c4),
        'expect', 'error:%종료된 행사%'),
      jsonb_build_object('no', 37, 'name', '종료 행사 취소 경기 직접 복원(RPC 우회) → 트리거 거부', 'role', '', 'uid', '',
        'sql', format('update public.friendship_matches set status = ''waiting'' where id = %L::uuid returning id::text', m_cfin),
        'expect', 'error:%종료된 행사%'),
      jsonb_build_object('no', 38, 'name', '종료 후 정정(행사 admin 이상) 유지', 'role', 'authenticated', 'uid', v_ceo,
        'sql', format('select public.friendship_amend_score(%L::uuid, 6::smallint, 3::smallint, %L, 1)::text', m_cdone, 'probe'),
        'expect', 'ok')
    );

    -- 5. 행사별 운영진 범위 — 위 검사가 끝난 '뒤' 순서대로 임시 부여(→ 마지막에 ROLLBACK)
    specs := specs
      || jsonb_build_object('action', 'grant_scorer_a_c')
      || jsonb_build_object('no', 40, 'name', 'scorer 행사 목록 → 자기 행사(A · C)만', 'role', 'authenticated', 'uid', v_member,
           'sql', format('select string_agg(x ->> ''slug'' || '':'' || (x ->> ''my_role''), '','' order by x ->> ''slug'') from jsonb_array_elements(public.friendship_list_admin_events() -> ''events'') x'),
           'expect', 'eq:' || v_tag || '-a:scorer,' || v_tag || '-c:scorer')
      || jsonb_build_object('no', 41, 'name', 'scorer 종료 취소 → forbidden', 'role', 'authenticated', 'uid', v_member,
           'sql', format('select public.friendship_update_event(%L::uuid, %L::jsonb, 1)::text', ev_c, '{"status":"live"}'), 'expect', 'forbidden')
      || jsonb_build_object('no', 42, 'name', 'scorer 취소 경기 복원 → forbidden', 'role', 'authenticated', 'uid', v_member,
           'sql', format('select public.friendship_set_match_cancelled(%L::uuid, false, null, 1)::text', m_ok), 'expect', 'forbidden')
      || jsonb_build_object('no', 43, 'name', 'scorer 대진 교체 → forbidden', 'role', 'authenticated', 'uid', v_member,
           'sql', format('select public.friendship_replace_draw(%L::uuid, %L::jsonb)::text', ev_a, jsonb_build_array(
                    jsonb_build_object('round', 1, 'seq', 1, 'team1', jsonb_build_array(p1, p2), 'team2', jsonb_build_array(p3, p4)))),
           'expect', 'forbidden')
      || jsonb_build_object('action', 'admin_c_only')
      || jsonb_build_object('no', 44, 'name', '역할 변경 후 목록 정합성: admin C 만', 'role', 'authenticated', 'uid', v_member,
           'sql', format('select string_agg(x ->> ''slug'' || '':'' || (x ->> ''my_role'') || '':'' || (x ->> ''staff_role''), '','') from jsonb_array_elements(public.friendship_list_admin_events() -> ''events'') x'),
           'expect', 'eq:' || v_tag || '-c:admin:admin')
      || jsonb_build_object('no', 45, 'name', '행사 admin(C) 종료 취소 → ok', 'role', 'authenticated', 'uid', v_member,
           'sql', format('select public.friendship_update_event(%L::uuid, %L::jsonb, 1)::text', ev_c, '{"status":"live"}'), 'expect', 'ok')
      || jsonb_build_object('no', 46, 'name', '행사 admin(C) → 다른 행사(A) 복원 → forbidden', 'role', 'authenticated', 'uid', v_member,
           'sql', format('select public.friendship_set_match_cancelled(%L::uuid, false, null, 1)::text', m_ok), 'expect', 'forbidden')
      || jsonb_build_object('action', 'revoke_all')
      || jsonb_build_object('no', 47, 'name', '운영진 해제 후 목록 → forbidden', 'role', 'authenticated', 'uid', v_member,
           'sql', 'select public.friendship_list_admin_events()::text', 'expect', 'forbidden');

    -- ───── 검사 실행(각각 서브트랜잭션 → ROLLBACK) ─────
    FOR s IN SELECT * FROM jsonb_array_elements(specs) LOOP
      v_state := NULL; v_msg := NULL; v_out := NULL;
      IF s ? 'action' THEN
        IF v_member IS NOT NULL THEN
          IF s->>'action' = 'grant_scorer_a_c' THEN
            INSERT INTO public.friendship_staff (event_id, user_id, role) VALUES (ev_a, v_member::uuid, 'scorer'), (ev_c, v_member::uuid, 'scorer');
          ELSIF s->>'action' = 'admin_c_only' THEN
            DELETE FROM public.friendship_staff WHERE event_id = ev_a AND user_id = v_member::uuid;
            UPDATE public.friendship_staff SET role = 'admin' WHERE event_id = ev_c AND user_id = v_member::uuid;
          ELSIF s->>'action' = 'revoke_all' THEN
            DELETE FROM public.friendship_staff WHERE user_id = v_member::uuid AND event_id IN (ev_a, ev_b, ev_c, ev_d, ev_e);
          END IF;
        END IF;
        CONTINUE;
      END IF;
      IF s->>'role' = 'authenticated' AND coalesce(s->>'uid', '') = '' THEN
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
                WHEN v_exp LIKE 'reason:%'  THEN v_state = 'OK' AND v_out LIKE '{%' AND (v_out::jsonb ->> 'reason') = substr(v_exp, 8)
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

  res := res || jsonb_build_object('no', 0, 'check_name', '검증용 계정(CEO/ADMIN 1 · 운영진 아닌 MEMBER 1) 확보', 'ok', v_ceo IS NOT NULL AND v_member IS NOT NULL,
           'detail', 'ceo_or_admin=' || (v_ceo IS NOT NULL)::text || ' · member=' || (v_member IS NOT NULL)::text);

  after_counts := (SELECT COUNT(*) FROM public.friendship_events) || '/' || (SELECT COUNT(*) FROM public.friendship_players) || '/'
               || (SELECT COUNT(*) FROM public.friendship_matches) || '/' || (SELECT COUNT(*) FROM public.friendship_score_history) || '/'
               || (SELECT COUNT(*) FROM public.friendship_staff);
  res := res || jsonb_build_object('no', 99, 'check_name', '테스트 데이터 잔존 없음(테스트 slug 0 · friendship 행 수 실행 전과 같음)',
           'ok', before_counts = after_counts AND NOT EXISTS (SELECT 1 FROM public.friendship_events WHERE slug LIKE 'zz-f12probe-%'),
           'detail', 'events/players/matches/history/staff before=' || before_counts || ' · after=' || after_counts);

  PERFORM set_config('friendship.f12_probe_result', res::text, false);
END $$;

SELECT (r ->> 'no')::int AS no, r ->> 'check_name' AS check_name, (r ->> 'ok')::boolean AS ok, r ->> 'detail' AS detail
  FROM jsonb_array_elements(current_setting('friendship.f12_probe_result', true)::jsonb) WITH ORDINALITY AS x(r, i)
 ORDER BY (r ->> 'no')::int, i;
