-- verify_friendship_f1_3_flow_ROLLBACK_ONLY.sql — F1.3 참가자 입력 흐름 실검증(운영 DB 안에서 임시 행사로 · 끝에서 강제 ROLLBACK)
--   결과 표 1개(F01~F25 · R1~R3 · Z = 29행). 모든 ok = true.
--   방식: DO 블록 안 BEGIN … EXCEPTION 하위 트랜잭션에서 임시 행사 2개(slug zz-f13-probe-…)를 만들고 실제 anon · authenticated 역할로
--         RPC 를 호출한 뒤, 마지막에 사용자 정의 오류(F13FL)를 일으켜 하위 트랜잭션 전체를 되돌린다. 예상 밖 오류가 나도 같은 블록이 되돌려진다.
--   운영 회원 · 운영진 계정을 쓰지 않는다: 임시 운영진 · 일반 회원은 무작위 uuid(auth.users 에 없음 · friendship_staff 에만 임시로 들어갔다 사라짐).
--   기존 행사 · 선수 · 경기 · 이력 · 토큰은 읽기만 한다(시작 전 · 후 건수 비교).
--   되돌릴 수 없는 부수 효과: friendship_score_history.id(identity) 번호 5개 소비(시작 2 · 참가자 완료 1 · 정정 1 · 운영진 완료 1 → 다음 이력 번호가 건너뜀) · 트랜잭션 id · WAL(중단 트랜잭션 → Realtime 전달 없음).
drop table if exists pg_temp.f13_flow;
create temp table f13_flow (ord int, check_name text, ok boolean, detail text);
do $$
declare
  r jsonb := '[]';                      -- 결과(하위 트랜잭션이 되돌려져도 남도록 변수에 모음)
  v jsonb; v2 jsonb; v_flag boolean; v_msg text; n int;
  b_ev bigint; b_pl bigint; b_m bigint; b_h bigint; b_pp bigint;   -- 시작 전 기준값
  a_ev bigint; a_pl bigint; a_m bigint; a_h bigint; a_pp bigint;
  ev uuid; ev2 uuid; c1 uuid; c2 uuid; p uuid[] := '{}'; pid uuid;
  ma uuid; mb uuid; va int; vb int;
  adm uuid := gen_random_uuid(); mem uuid := gen_random_uuid();
  tok jsonb; t1 text; t2 text; t3 text; t7 text; t8 text;
  m record; h record;
begin
  select count(*) into b_ev from public.friendship_events;
  select count(*) into b_pl from public.friendship_players;
  select count(*) into b_m from public.friendship_matches;
  select count(*) into b_h from public.friendship_score_history;
  select count(*) into b_pp from public.friendship_player_passes;

  begin
    -- ── 준비(postgres 역할 · 임시 데이터) ──────────────────────────────────
    insert into public.friendship_events (slug, title, status, win_score, tie_policy)
    values ('zz-f13-probe-' || substr(md5(random()::text), 1, 10), 'F13 PROBE (ROLLBACK)', 'live', 6, 'reject') returning id into ev;
    insert into public.friendship_events (slug, title, status, win_score, tie_policy)
    values ('zz-f13-probe-' || substr(md5(random()::text), 1, 10), 'F13 PROBE 2 (ROLLBACK)', 'live', 6, 'reject') returning id into ev2;
    insert into public.friendship_clubs (event_id, code, name, sort) values (ev, 'TEYEON', 'TEYEON', 1) returning id into c1;
    insert into public.friendship_clubs (event_id, code, name, sort) values (ev, 'MINAMZ', 'MINAMZ', 2) returning id into c2;
    for i in 1..8 loop
      insert into public.friendship_players (event_id, club_id, display_name)
      values (ev, case when i % 2 = 1 then c1 else c2 end, 'f13probe' || i) returning id into pid;
      p := p || pid;
    end loop;
    insert into public.friendship_courts (event_id, court_no) values (ev, 1), (ev, 2);
    insert into public.friendship_matches (event_id, round, seq, t1p1, t1p2, t2p1, t2p2) values (ev, 1, 1, p[1], p[2], p[3], p[4]) returning id into ma;
    insert into public.friendship_matches (event_id, round, seq, t1p1, t1p2, t2p1, t2p2) values (ev, 1, 2, p[5], p[6], p[7], p[8]) returning id into mb;
    insert into public.friendship_staff (event_id, user_id, role) values (ev, adm, 'admin');

    -- 임시 운영진(행사 admin): 경기 시작 · 링크 발급(p1~p7) · 만료 링크(p8)는 직접 삽입
    select version into va from public.friendship_matches where id = ma;   -- 표 직접 조회는 postgres 역할에서만(아래 역할은 표 권한 없음)
    select version into vb from public.friendship_matches where id = mb;
    set local role authenticated;
    perform set_config('request.jwt.claim.sub', adm::text, true);
    v := public.friendship_start_match(ma, 1::smallint, va);
    v2 := public.friendship_start_match(mb, 2::smallint, vb);
    tok := public.friendship_issue_player_passes(ev, p[1:7], false, 3);
    reset role;
    r := r || jsonb_build_object('o', 1, 'n', 'F01 준비: 임시 운영진이 경기 2개 시작 · 링크 7개 발급(토큰 = fm1_+64hex)',
      'ok', (v->>'ok')::boolean and (v2->>'ok')::boolean and (tok->>'ok')::boolean and jsonb_array_length(tok->'issued') = 7
            and (select bool_and(x->>'token' ~ '^fm1_[0-9a-f]{64}$') from jsonb_array_elements(tok->'issued') x),
      'd', left(v::text || ' ' || v2::text, 160));
    select x->>'token' into t1 from jsonb_array_elements(tok->'issued') x where (x->>'player_id')::uuid = p[1];
    select x->>'token' into t2 from jsonb_array_elements(tok->'issued') x where (x->>'player_id')::uuid = p[2];
    select x->>'token' into t3 from jsonb_array_elements(tok->'issued') x where (x->>'player_id')::uuid = p[3];
    select x->>'token' into t7 from jsonb_array_elements(tok->'issued') x where (x->>'player_id')::uuid = p[7];
    t8 := 'fm1_' || md5(random()::text) || md5(random()::text);
    insert into public.friendship_player_passes (event_id, player_id, token_hash, issued_at, expires_at)
    values (ev, p[8], sha256(convert_to(t8, 'UTF8')), now() - interval '2 days', now() - interval '1 day');
    r := r || jsonb_build_object('o', 2, 'n', 'F02 DB 에 토큰 원문 없음(해시만)',
      'ok', exists (select 1 from public.friendship_player_passes where event_id = ev and token_hash = sha256(convert_to(t1, 'UTF8')))
            and not exists (select 1 from public.friendship_player_passes where event_id = ev and token_hash = convert_to(t1, 'UTF8'))
            and (select count(*) = 8 from public.friendship_player_passes where event_id = ev and length(token_hash) = 32));
    select version into va from public.friendship_matches where id = ma;

    -- ── 비로그인 참가자(anon) ──────────────────────────────────────────────
    set local role anon;
    perform set_config('request.jwt.claim.sub', '', true);
    v := public.friendship_participant_whoami(ev, t1);
    r := r || jsonb_build_object('o', 3, 'n', 'F03 비로그인 · 정상 개인 링크 → 본인 선수 · 진행 중 경기 · version',
      'ok', (v->>'ok')::boolean and (v->>'player_id')::uuid = p[1] and (v->'playing'->>'match_id')::uuid = ma and (v->'playing'->>'version')::int = va,
      'd', left(v::text, 160));
    v := public.friendship_participant_whoami(ev, 'not-a-token');
    v2 := public.friendship_participant_whoami(ev, 'fm1_' || md5(random()::text) || md5(random()::text));
    r := r || jsonb_build_object('o', 4, 'n', 'F04 잘못된 형식 · 형식은 맞지만 없는 토큰 → invalid_pass',
      'ok', v->>'reason' = 'invalid_pass' and v2->>'reason' = 'invalid_pass');
    v := public.friendship_participant_whoami(ev, t8);
    v2 := public.friendship_participant_submit_result(ev, t8, mb, 0::smallint, 6::smallint, vb + 1);
    r := r || jsonb_build_object('o', 5, 'n', 'F05 만료된 토큰 → 조회 · 제출 모두 invalid_pass',
      'ok', v->>'reason' = 'invalid_pass' and v2->>'reason' = 'invalid_pass', 'd', v2::text);
    reset role;

    select version into vb from public.friendship_matches where id = mb;
    set local role authenticated;
    perform set_config('request.jwt.claim.sub', adm::text, true);
    v := public.friendship_revoke_player_passes(ev, array[p[7]]);
    reset role;
    set local role anon;
    perform set_config('request.jwt.claim.sub', '', true);
    v2 := public.friendship_participant_whoami(ev, t7);
    r := r || jsonb_build_object('o', 6, 'n', 'F06 폐기된 토큰 → 조회 · 제출 invalid_pass',
      'ok', (v->>'revoked')::int = 1 and v2->>'reason' = 'invalid_pass'
            and public.friendship_participant_submit_result(ev, t7, mb, 0::smallint, 6::smallint, vb)->>'reason' = 'invalid_pass');
    v := public.friendship_participant_whoami(ev2, t1);
    v2 := public.friendship_participant_submit_result(ev2, t1, ma, 6::smallint, 3::smallint, va);
    r := r || jsonb_build_object('o', 7, 'n', 'F07 다른 행사 id 로 사용 → invalid_pass(토큰은 발급 행사에만 유효)',
      'ok', v->>'reason' = 'invalid_pass' and v2->>'reason' = 'invalid_pass', 'd', v2::text);
    v := public.friendship_participant_submit_result(ev, t1, mb, 6::smallint, 3::smallint, vb);
    r := r || jsonb_build_object('o', 8, 'n', 'F08 다른 참가자의 경기에 입력 → not_in_match', 'ok', v->>'reason' = 'not_in_match', 'd', v::text);
    v := public.friendship_participant_submit_result(ev, t3, ma, 6::smallint, 3::smallint, va);
    r := r || jsonb_build_object('o', 9, 'n', 'F09 패배팀(2팀) 선수가 1팀 승리 결과(6:3) 입력 → not_winner',
      'ok', v->>'reason' = 'not_winner', 'd', v::text);
    v := public.friendship_participant_submit_result(ev, t1, ma, 5::smallint, 5::smallint, va);
    v2 := public.friendship_participant_submit_result(ev, t1, ma, 7::smallint, 3::smallint, va);
    r := r || jsonb_build_object('o', 10, 'n', 'F10 동점 → tie_requires_staff · 승리 점수 불일치 → win_score_mismatch',
      'ok', v->>'reason' = 'tie_requires_staff' and v2->>'reason' = 'win_score_mismatch');
    v := public.friendship_participant_submit_result(ev, t1, ma, 6::smallint, 3::smallint, va - 1);
    r := r || jsonb_build_object('o', 11, 'n', 'F11 이전 version 으로 제출 → stale', 'ok', v->>'reason' = 'stale', 'd', v::text);
    v := public.friendship_participant_submit_result(ev, t1, ma, 6::smallint, 3::smallint, va);
    reset role;
    select * into m from public.friendship_matches where id = ma;
    r := r || jsonb_build_object('o', 12, 'n', 'F12 승리팀 대표 최초 입력 → 저장(complete 6:3 · updated_by NULL · version +1)',
      'ok', (v->>'ok')::boolean and m.status = 'complete' and m.score1 = 6 and m.score2 = 3 and m.updated_by is null and m.version = va + 1 and m.completed_at is not null,
      'd', left(v::text, 160));
    select count(*) into n from public.friendship_score_history where match_id = ma and action = 'complete';
    select * into h from public.friendship_score_history where match_id = ma and action = 'complete' order by id desc limit 1;
    r := r || jsonb_build_object('o', 13, 'n', 'F13 이력: complete 1건 · actor NULL · actor_kind participant · actor_player = 입력 선수 · 점수 6:3',
      'ok', n = 1 and h.actor is null and h.actor_kind = 'participant' and h.actor_player = p[1] and h.new_score1 = 6 and h.new_score2 = 3,
      'd', format('n=%s actor=%s kind=%s player_ok=%s', n, h.actor, h.actor_kind, h.actor_player = p[1]));
    r := r || jsonb_build_object('o', 14, 'n', 'F14 링크 마지막 사용 시각 기록(입력 선수만)',
      'ok', (select last_used_at is not null from public.friendship_player_passes where event_id = ev and player_id = p[1] and revoked_at is null)
            and (select last_used_at is null from public.friendship_player_passes where event_id = ev and player_id = p[2] and revoked_at is null));

    set local role anon;
    perform set_config('request.jwt.claim.sub', '', true);
    v := public.friendship_participant_submit_result(ev, t2, ma, 6::smallint, 3::smallint, va + 1);
    v2 := public.friendship_participant_submit_result(ev, t3, ma, 3::smallint, 6::smallint, va + 1);
    r := r || jsonb_build_object('o', 15, 'n', 'F15 완료 후 같은 팀 · 상대 팀 재입력 → already_complete',
      'ok', v->>'reason' = 'already_complete' and v2->>'reason' = 'already_complete');
    v := public.friendship_participant_submit_result(ev, t1, ma, 6::smallint, 1::smallint, va + 1);
    reset role;
    select * into m from public.friendship_matches where id = ma;
    r := r || jsonb_build_object('o', 16, 'n', 'F16 입력자 본인 수정 시도 → already_complete · 점수 6:3 그대로 · complete 이력 1건',
      'ok', v->>'reason' = 'already_complete' and m.score1 = 6 and m.score2 = 3
            and (select count(*) = 1 from public.friendship_score_history where match_id = ma and action = 'complete'));

    -- ── 운영진 기존 기능 ──────────────────────────────────────────────────
    set local role authenticated;
    perform set_config('request.jwt.claim.sub', adm::text, true);
    v := public.friendship_amend_score(ma, 6::smallint, 2::smallint, 'F13 probe', m.version);
    v2 := public.friendship_list_participant_results(ev);
    reset role;
    select * into m from public.friendship_matches where id = ma;
    select * into h from public.friendship_score_history where match_id = ma and action = 'amend' order by id desc limit 1;
    r := r || jsonb_build_object('o', 17, 'n', 'F17 운영진 점수 정정(기존 amend_score) → 6:2 · 이력 amend(actor = 운영진 · actor_kind NULL)',
      'ok', (v->>'ok')::boolean and m.score1 = 6 and m.score2 = 2 and h.actor = adm and h.actor_kind is null and h.actor_player is null,
      'd', left(v::text, 160));
    r := r || jsonb_build_object('o', 18, 'n', 'F18 운영진 참가자 입력 목록: 경기 A · 입력 선수 p1 · 토큰 없음',
      'ok', (v2->>'ok')::boolean and jsonb_array_length(v2->'results') = 1 and (v2->'results'->0->>'match_id')::uuid = ma
            and (v2->'results'->0->>'player_id')::uuid = p[1] and v2::text !~ 'fm1_',
      'd', left(v2::text, 160));
    select version into vb from public.friendship_matches where id = mb;
    set local role authenticated;
    perform set_config('request.jwt.claim.sub', adm::text, true);
    v := public.friendship_complete_match(mb, 6::smallint, 4::smallint, vb);
    reset role;
    select count(*) into n from public.friendship_score_history where match_id = mb and action = 'complete' and actor = adm and actor_kind is null;
    r := r || jsonb_build_object('o', 19, 'n', 'F19 운영진 결과 저장(기존 complete_match) 정상 · 이력 actor_kind NULL',
      'ok', (v->>'ok')::boolean and n = 1, 'd', left(v::text, 160));

    -- ── 일반 회원(로그인 · 행사 운영진 아님) ──────────────────────────────
    select version into va from public.friendship_matches where id = ma;
    set local role authenticated;
    perform set_config('request.jwt.claim.sub', mem::text, true);
    r := r || jsonb_build_object('o', 20, 'n', 'F20 일반 회원: 링크 발급 · 폐기 · 현황 · 참가자 입력 목록 → forbidden',
      'ok', public.friendship_issue_player_passes(ev)->>'reason' = 'forbidden'
            and public.friendship_revoke_player_passes(ev)->>'reason' = 'forbidden'
            and public.friendship_list_player_passes(ev)->>'reason' = 'forbidden'
            and public.friendship_list_participant_results(ev)->>'reason' = 'forbidden');
    v := public.friendship_amend_score(ma, 6::smallint, 0::smallint, 'member', va);
    r := r || jsonb_build_object('o', 21, 'n', 'F21 일반 회원: 운영진 점수 정정 → forbidden', 'ok', v->>'reason' = 'forbidden', 'd', v::text);
    begin perform 1 from public.friendship_player_passes limit 1; v_flag := false; exception when insufficient_privilege then v_flag := true; end;
    r := r || jsonb_build_object('o', 22, 'n', 'F22 로그인 사용자: 토큰 표 직접 조회 거부', 'ok', v_flag);
    begin perform public.friendship_pass_player(ev, t1); v_flag := false; exception when insufficient_privilege then v_flag := true; end;
    r := r || jsonb_build_object('o', 23, 'n', 'F23 로그인 사용자: 내부 함수 friendship_pass_player 실행 거부', 'ok', v_flag);
    reset role;
    set local role anon;
    perform set_config('request.jwt.claim.sub', '', true);
    begin perform 1 from public.friendship_player_passes limit 1; v_flag := false; exception when insufficient_privilege then v_flag := true; end;
    begin
      insert into public.friendship_player_passes (event_id, player_id, token_hash, expires_at) values (ev, p[2], sha256('x'::bytea), now() + interval '1 day');
      v_flag := false;
    exception when insufficient_privilege then null;
    end;
    r := r || jsonb_build_object('o', 24, 'n', 'F24 비로그인: 토큰 표 직접 조회 · 삽입 거부', 'ok', v_flag);
    begin perform public.friendship_issue_player_passes(ev); v_flag := false; exception when insufficient_privilege then v_flag := true; end;
    r := r || jsonb_build_object('o', 25, 'n', 'F25 비로그인: 운영진 RPC(링크 발급) 실행 거부', 'ok', v_flag);
    reset role;

    raise exception using errcode = 'F13FL', message = 'flow rollback';
  exception
    when sqlstate 'F13FL' then null;      -- 정상 종료: 위 모든 쓰기 되돌림
    when others then
      get stacked diagnostics v_msg = message_text;
      r := r || jsonb_build_object('o', 97, 'n', 'FX 예상 밖 오류(이 블록의 쓰기는 모두 되돌려짐)', 'ok', false, 'd', left(v_msg, 200));
  end;

  -- ── 되돌린 뒤 확인(조회만) ──────────────────────────────────────────────
  select count(*) into a_ev from public.friendship_events;
  select count(*) into a_pl from public.friendship_players;
  select count(*) into a_m from public.friendship_matches;
  select count(*) into a_h from public.friendship_score_history;
  select count(*) into a_pp from public.friendship_player_passes;
  r := r || jsonb_build_object('o', 101, 'n', 'R1 임시 행사 · 선수 · 경기 · 이력 · 토큰 잔존 0(slug zz-f13-probe-*)',
    'ok', not exists (select 1 from public.friendship_events where slug like 'zz-f13-probe-%')
          and not exists (select 1 from public.friendship_staff where user_id in (adm, mem)));
  r := r || jsonb_build_object('o', 102, 'n', 'R2 시작 전 = 끝난 뒤(행사 · 선수 · 경기 · 이력 · 토큰 건수)',
    'ok', (b_ev, b_pl, b_m, b_h, b_pp) = (a_ev, a_pl, a_m, a_h, a_pp),
    'd', format('before %s·%s·%s·%s·%s / after %s·%s·%s·%s·%s', b_ev, b_pl, b_m, b_h, b_pp, a_ev, a_pl, a_m, a_h, a_pp));
  r := r || jsonb_build_object('o', 103, 'n', 'R3 운영 기준값 1 · 40 · 36 · 71 · 0 · 기존 이력 actor_kind/actor_player 모두 NULL',
    'ok', (a_ev, a_pl, a_m, a_h, a_pp) = (1, 40, 36, 71, 0)
          and not exists (select 1 from public.friendship_score_history where actor_kind is not null or actor_player is not null),
    'd', format('%s·%s·%s·%s·%s', a_ev, a_pl, a_m, a_h, a_pp));
  insert into f13_flow select (x->>'o')::int, x->>'n', (x->>'ok')::boolean, x->>'d' from jsonb_array_elements(r) x;
  insert into f13_flow values (199, 'Z 역할 원상복구', current_user not in ('anon', 'authenticated'), current_user);
end $$;
select check_name, ok, detail from f13_flow order by ord;
