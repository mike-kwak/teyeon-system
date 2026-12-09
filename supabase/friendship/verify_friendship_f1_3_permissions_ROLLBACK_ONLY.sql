-- verify_friendship_f1_3_permissions_ROLLBACK_ONLY.sql — 실제 역할로 호출해 권한 확인(끝에서 ROLLBACK · 데이터 변경 없음)
--   결과 표 1개. 모든 ok = true. 행사 id 는 지정하지 않는다(존재하지 않는 id 로 권한 경로만 확인).
drop table if exists pg_temp.f13_probe;
create temp table f13_probe (ord int, check_name text, ok boolean, detail text);
do $$
declare v jsonb; v_flag boolean; v_msg text; v_res jsonb := '[]';
  fake uuid := '00000000-0000-4000-8000-00000000f13a';
begin
  begin
    set local role anon;
    perform set_config('request.jwt.claim.sub', '', true);
    begin perform 1 from public.friendship_player_passes limit 1; v_flag := false; exception when insufficient_privilege then v_flag := true; end;
    v_res := v_res || jsonb_build_object('ord', 1, 'n', 'K1 anon: friendship_player_passes 직접 조회 거부', 'ok', v_flag);
    begin perform public.friendship_pass_player(fake, 'fm1_x'); v_flag := false; exception when insufficient_privilege then v_flag := true; end;
    v_res := v_res || jsonb_build_object('ord', 2, 'n', 'K2 anon: 내부 함수 friendship_pass_player 실행 거부', 'ok', v_flag);
    begin perform public.friendship_issue_player_passes(fake); v_flag := false; exception when insufficient_privilege then v_flag := true; end;
    v_res := v_res || jsonb_build_object('ord', 3, 'n', 'K3 anon: 링크 발급 RPC 실행 거부', 'ok', v_flag);
    v := public.friendship_participant_whoami(fake, 'fm1_' || repeat('0', 64));
    v_res := v_res || jsonb_build_object('ord', 4, 'n', 'K4 anon: 잘못된 링크 → invalid_pass(이유 구분 없음)', 'ok', v->>'reason' = 'invalid_pass', 'd', v::text);
    v := public.friendship_participant_submit_result(fake, 'fm1_' || repeat('0', 64), fake, 6::smallint, 2::smallint, 1);
    v_res := v_res || jsonb_build_object('ord', 5, 'n', 'K5 anon: 잘못된 링크로 결과 제출 → invalid_pass', 'ok', v->>'reason' = 'invalid_pass', 'd', v::text);
    begin update public.friendship_matches set score1 = 0 where false; v_flag := false; exception when insufficient_privilege then v_flag := true; end;
    v_res := v_res || jsonb_build_object('ord', 6, 'n', 'K6 anon: 경기 표 직접 UPDATE 거부', 'ok', v_flag);
    reset role;
    set local role authenticated;
    perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000f13b', true);
    v := public.friendship_issue_player_passes(fake);
    v_res := v_res || jsonb_build_object('ord', 7, 'n', 'K7 일반 로그인 사용자: 링크 발급 → forbidden', 'ok', v->>'reason' = 'forbidden', 'd', v::text);
    v := public.friendship_list_player_passes(fake);
    v_res := v_res || jsonb_build_object('ord', 8, 'n', 'K8 일반 로그인 사용자: 링크 현황 → forbidden', 'ok', v->>'reason' = 'forbidden', 'd', v::text);
    begin perform 1 from public.friendship_player_passes limit 1; v_flag := false; exception when insufficient_privilege then v_flag := true; end;
    v_res := v_res || jsonb_build_object('ord', 9, 'n', 'K9 로그인 사용자: friendship_player_passes 직접 조회 거부', 'ok', v_flag);
    raise exception using errcode = 'F13PR', message = 'probe rollback';
  exception when sqlstate 'F13PR' then null;
    when others then get stacked diagnostics v_msg = message_text;
      v_res := v_res || jsonb_build_object('ord', 98, 'n', 'KX 예상 밖 오류', 'ok', false, 'd', left(v_msg, 160));
  end;
  insert into f13_probe select (x->>'ord')::int, x->>'n', (x->>'ok')::boolean, x->>'d' from jsonb_array_elements(v_res) x;
  insert into f13_probe values (99, 'Z 역할 원상복구', current_user not in ('anon', 'authenticated'), current_user);
end $$;
select check_name, ok, detail from f13_probe order by ord;
