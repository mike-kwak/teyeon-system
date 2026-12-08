-- PUBLIC KDK 외부 공개 정보 최소화 — 05 비로그인(anon) 실제 권한 노출 검증(ROLLBACK ONLY · Supabase SQL Editor 에서 실행)
--   · 실제 anon 역할로 전환해 공개 RPC 를 호출한다. 운영 데이터 · 함수 · 권한은 바꾸지 않는다.
--   · anon / authenticated 로 실행하는 부분은 전부 하나의 하위 트랜잭션 안에서 실행하고, 끝에서 강제로 ROLLBACK 한다
--     (BEGIN … EXCEPTION 블록 = SAVEPOINT → ROLLBACK TO SAVEPOINT). 역할 전환도 함께 되돌아간다(Z 행으로 확인).
--     결과는 plpgsql 변수에 담아 두었다가 ROLLBACK 이후에 세션 임시 표(pkm05_result)에 옮긴다.
--     → SQL Editor 의 마지막 문장이 결과 SELECT 이므로 결과 표 1개가 그대로 보인다.
--     · 임시 표는 이 접속(세션) 안에서만 존재하고 영구 테이블이 아니다. 다시 실행하면 처음에 지우고 새로 만든다.
--   · 결과 표에는 개수 · 판정만 나온다. 계좌번호 · 정산 금액 · Guest Pass 토큰 · 세션 id 는 출력하지 않는다.
--   · 검사 대상이 0개이거나 응답이 NULL 이면 PASS 가 나오지 않는다(대상 0개 → ok = NULL · pass = false · '판정 불가').
--   · 열 설명
--       ok              : 지금 실제 값
--       expect_before_b : Migration B(02b) 적용 전 기대값
--       expect_after_b  : Migration B(02b) 적용 후 기대값
--       pass_before_b   : 지금(STEP 05 · B 적용 전)은 이 열이 전부 true 여야 함
--       pass_after_b    : B 적용 후(STEP 06) 다시 실행할 때 이 열이 전부 true 여야 함
--   · B 단계에 따라 기대값이 바뀌는 행은 E7 · E8 두 개뿐이다.
--       E7(anon guest_fee 직접 조회 차단)  : B 전 FALSE 정상 · B 후 TRUE
--       E8(anon select * 동작)            : B 전 TRUE 정상  · B 후 FALSE(앱은 kdk_session_meta 를 select * 로 읽지 않음)
drop table if exists pg_temp.pkm05_result;
create temp table pkm05_result (
  ord int, check_name text, ok boolean, expect_before_b boolean, expect_after_b boolean, n_checked int, detail text
);

do $$
declare
  -- 검사 대상(소유자 권한으로 먼저 수집 · 출력하지 않음)
  v_sids      text[];
  v_scheds    uuid[];
  v_tok_kdk   text[];
  v_tok_all   text[];
  v_gp_owner  text[];
  v_fin_before int;
  -- 결과 누적(변수는 ROLLBACK 되지 않는다)
  v_res       jsonb := '[]'::jsonb;
  v_role0     text := current_user;
  v_role      text;
  r           jsonb;
  v_list      jsonb;
  x           text;
  s           uuid;
  i           int;
  n           int;
  nn          int;
  ok_n        int;
  fin_n       int;
  same_n      int;
  bank_n      int;
  bank_ok     int;
  v_flag      boolean;
  v_state     text;
  v_msg       text;
begin
  perform set_config('statement_timeout', '120s', true);

  -- ── 대상 수집(소유자) ──────────────────────────────────────────────────────
  select coalesce(array_agg(a.id::text order by a.created_at desc), '{}')
    into v_sids
    from public.teyeon_archive_v1 a
   where a.archive_type = 'kdk' and a.is_official = true and coalesce(a.is_test, false) = false;

  select count(*) into v_fin_before
    from unnest(v_sids) u(sid)
   cross join lateral (select public._get_public_kdk_session_full_v1(u.sid) as f) t
   where jsonb_path_exists(t.f, '$.guestSettlements[0]') or coalesce(jsonb_typeof(t.f->'account'), 'null') <> 'null';

  select coalesce(array_agg(distinct m.club_schedule_id), '{}')
    into v_scheds
    from public.kdk_session_meta m
   where m.club_schedule_id is not null and m.session_id = any(v_sids);

  select coalesce(array_agg(distinct g.public_token), '{}')
    into v_tok_kdk
    from public.club_schedule_guest_passes g
   where g.is_active = true and coalesce(g.public_token, '') <> '' and g.schedule_id = any(v_scheds);

  select coalesce(array_agg(t.tok order by t.tok), '{}')
    into v_tok_all
    from (select distinct g.public_token as tok
            from public.club_schedule_guest_passes g
           where g.is_active = true and coalesce(g.public_token, '') <> '') t;

  select coalesce(array_agg(md5(coalesce(public.get_public_guest_pass(u.tok)::text, 'NULL')) order by u.ord), '{}')
    into v_gp_owner
    from unnest(v_tok_all) with ordinality u(tok, ord);

  v_res := v_res || jsonb_build_array(jsonb_build_object(
    'ord', 1, 'check_name', 'E0 검사 대상 존재(공식 세션 · 연결 정모 1개 이상)',
    'ok', cardinality(v_sids) > 0 and cardinality(v_scheds) > 0, 'eb', true, 'ea', true,
    'n', cardinality(v_sids),
    'detail', format('공식 세션 %s · 연결 정모 %s · 공식 KDK 연결 Guest Pass %s · 활성 Guest Pass %s · 원본 기준 재무 포함 세션 %s',
                     cardinality(v_sids), cardinality(v_scheds), cardinality(v_tok_kdk), cardinality(v_tok_all), v_fin_before)));

  -- ── anon / authenticated 실행(하위 트랜잭션 · 끝에서 강제 ROLLBACK) ──────────
  begin
    set local role anon;
    v_role := current_user;
    v_res := v_res || jsonb_build_array(jsonb_build_object(
      'ord', 2, 'check_name', 'R0 실행 역할 = anon(실제 비로그인 권한으로 호출)',
      'ok', v_role = 'anon', 'eb', true, 'ea', true, 'n', null, 'detail', 'current_user=' || v_role));

    -- E1 공개 KDK 상세: 공식 세션 전체
    n := 0; nn := 0; ok_n := 0; fin_n := 0;
    foreach x in array v_sids loop
      n := n + 1;
      r := public.get_public_kdk_session(x);
      if r is not null and jsonb_typeof(r) = 'object' then
        nn := nn + 1;
        if r->>'state' = 'finished' then fin_n := fin_n + 1; end if;
        if r->'guestSettlements' = '[]'::jsonb
           and r->'account' = 'null'::jsonb
           and coalesce((r->>'guestSettlementTotal')::numeric, -1) = 0
           and not jsonb_path_exists(r, '$.**.accountNumber')
           and not jsonb_path_exists(r, '$.**.guestSettlements[0]') then
          ok_n := ok_n + 1;
        end if;
      end if;
    end loop;
    v_res := v_res || jsonb_build_array(jsonb_build_object(
      'ord', 10, 'check_name', 'E1 anon 공개 KDK 상세(get_public_kdk_session): 공식 세션 전체 응답 O · 정산 [] · 합계 0 · 계좌 null',
      'ok', n > 0 and nn = n and ok_n = n, 'eb', true, 'ea', true, 'n', n,
      'detail', format('응답 %s/%s · finished %s · 재무 없음 %s', nn, n, fin_n, ok_n)));

    -- E1b 공개 목록 → 상세(비로그인 사용자가 실제로 들어가는 경로)
    v_list := public.get_public_kdk_sessions(30);
    n := 0; ok_n := 0;
    if v_list is not null and jsonb_typeof(v_list) = 'array' then
      for x in select e->>'sessionId' from jsonb_array_elements(v_list) e loop
        n := n + 1;
        r := public.get_public_kdk_session(x);
        if r is not null and r->'guestSettlements' = '[]'::jsonb and r->'account' = 'null'::jsonb
           and not jsonb_path_exists(r, '$.**.accountNumber') and not jsonb_path_exists(r, '$.**.guestSettlements[0]') then
          ok_n := ok_n + 1;
        end if;
      end loop;
    end if;
    v_res := v_res || jsonb_build_array(jsonb_build_object(
      'ord', 11, 'check_name', 'E1b anon 공개 목록(get_public_kdk_sessions 30) → 상세: 전부 재무 없음',
      'ok', n > 0 and ok_n = n, 'eb', true, 'ea', true, 'n', n,
      'detail', format('목록 %s · 재무 없음 %s', n, ok_n)));

    -- E2 일정 id 경유(get_public_schedule_kdk_state): 공식 세션이 연결된 정모 전체
    n := 0; nn := 0; ok_n := 0; fin_n := 0;
    foreach s in array v_scheds loop
      n := n + 1;
      r := public.get_public_schedule_kdk_state(s);
      if r is not null and jsonb_typeof(r) = 'object' then
        nn := nn + 1;
        if r->>'state' = 'finished' then fin_n := fin_n + 1; end if;
        if not jsonb_path_exists(r, '$.**.accountNumber') and not jsonb_path_exists(r, '$.**.guestSettlements[0]')
           and (r->>'state' is distinct from 'finished' or (r->'guestSettlements' = '[]'::jsonb and r->'account' = 'null'::jsonb)) then
          ok_n := ok_n + 1;
        end if;
      end if;
    end loop;
    v_res := v_res || jsonb_build_array(jsonb_build_object(
      'ord', 20, 'check_name', 'E2 anon 일정 id 경유(get_public_schedule_kdk_state): 연결 정모 전체 응답 O · 재무 없음',
      'ok', n > 0 and nn = n and ok_n = n, 'eb', true, 'ea', true, 'n', n,
      'detail', format('응답 %s/%s · finished %s · 재무 없음 %s', nn, n, fin_n, ok_n)));

    -- E3 유효한 Guest Pass 토큰 경유 KDK(get_public_guest_pass_kdk_state): 공식 KDK 가 연결된 활성 토큰 전체
    n := 0; nn := 0; ok_n := 0; fin_n := 0;
    foreach x in array v_tok_kdk loop
      n := n + 1;
      r := public.get_public_guest_pass_kdk_state(x);
      if r is not null and jsonb_typeof(r) = 'object' then
        nn := nn + 1;
        if r->>'state' = 'finished' then fin_n := fin_n + 1; end if;
        if not jsonb_path_exists(r, '$.**.accountNumber') and not jsonb_path_exists(r, '$.**.guestSettlements[0]')
           and (r->>'state' is distinct from 'finished' or (r->'guestSettlements' = '[]'::jsonb and r->'account' = 'null'::jsonb)) then
          ok_n := ok_n + 1;
        end if;
      end if;
    end loop;
    v_res := v_res || jsonb_build_array(jsonb_build_object(
      'ord', 30, 'check_name', 'E3 anon Guest Pass 토큰 경유 KDK(get_public_guest_pass_kdk_state): 응답 O · 재무 없음',
      'ok', case when n = 0 then null else nn = n and ok_n = n end, 'eb', true, 'ea', true, 'n', n,
      'detail', case when n = 0 then '대상 0개 — 판정 불가(공식 KDK 가 연결된 활성 Guest Pass 없음 · 화면 QA 로 대체 필요)'
                     else format('응답 %s/%s · finished %s · 재무 없음 %s', nn, n, fin_n, ok_n) end));

    -- E4 Guest Pass 초대 · 입금 안내(get_public_guest_pass): 활성 토큰 전체 · 소유자 호출 결과와 완전 동일 · 계좌 안내 유지
    n := 0; nn := 0; same_n := 0; bank_n := 0; bank_ok := 0; i := 0;
    foreach x in array v_tok_all loop
      i := i + 1; n := n + 1;
      r := public.get_public_guest_pass(x);
      if md5(coalesce(r::text, 'NULL')) = v_gp_owner[i] then same_n := same_n + 1; end if;
      if r is not null and jsonb_typeof(r) = 'object' then
        nn := nn + 1;
        if coalesce((r->>'showBankAccount')::boolean, false) then
          bank_n := bank_n + 1;
          if coalesce(r#>>'{fee,bank,accountNumber}', '') <> '' then bank_ok := bank_ok + 1; end if;
        end if;
      end if;
    end loop;
    v_res := v_res || jsonb_build_array(jsonb_build_object(
      'ord', 40, 'check_name', 'E4 anon Guest Pass 초대 · 입금 안내(get_public_guest_pass): 전 토큰 소유자 호출과 동일 · 응답 1개 이상 · 계좌 공개 ON 이면 계좌 안내 유지',
      'ok', case when n = 0 then null else nn >= 1 and same_n = n and bank_ok = bank_n end, 'eb', true, 'ea', true, 'n', n,
      'detail', case when n = 0 then '대상 0개 — 판정 불가(활성 Guest Pass 없음)'
                     else format('응답 %s/%s · 소유자 결과와 동일 %s · 계좌 공개 ON %s 중 계좌 안내 있음 %s', nn, n, same_n, bank_n, bank_ok) end));

    -- E5 보존 원본 직접 호출 차단(anon)
    begin
      perform public._get_public_kdk_session_full_v1(coalesce(v_sids[1], 'x'));
      v_flag := false; v_msg := '호출됨';
    exception when insufficient_privilege then
      v_flag := true; v_msg := 'permission denied';
    end;
    v_res := v_res || jsonb_build_array(jsonb_build_object(
      'ord', 50, 'check_name', 'E5 anon 보존 원본(_get_public_kdk_session_full_v1) 직접 호출 차단',
      'ok', v_flag, 'eb', true, 'ea', true, 'n', 1, 'detail', v_msg));

    -- E6 anon kdk_session_meta 공개 7개 컬럼 조회(전광판 · 일정 연결) — B 전후 모두 가능해야 함
    begin
      select count(*) into n
        from (select session_id, club_id, club_schedule_id, court_count, group_courts, ticker_message, updated_at
                from public.kdk_session_meta) t;
      v_flag := n > 0; v_msg := format('조회 가능 · %s행', n);
    exception when insufficient_privilege then
      v_flag := false; v_msg := 'permission denied'; n := 0;
    end;
    v_res := v_res || jsonb_build_array(jsonb_build_object(
      'ord', 60, 'check_name', 'E6 anon kdk_session_meta 공개 7개 컬럼 조회 가능(행 1개 이상)',
      'ok', v_flag, 'eb', true, 'ea', true, 'n', n, 'detail', v_msg));

    -- E7 anon guest_fee 직접 조회 차단 — B 전 FALSE 정상 · B 후 TRUE
    begin
      perform t.guest_fee from public.kdk_session_meta t limit 1;
      v_flag := false; v_msg := '조회 가능(B 미적용)';
    exception when insufficient_privilege then
      v_flag := true; v_msg := 'permission denied(B 적용됨)';
    end;
    v_res := v_res || jsonb_build_array(jsonb_build_object(
      'ord', 70, 'check_name', 'E7 anon kdk_session_meta.guest_fee 직접 조회 차단  [B 전 FALSE 정상 · B 후 TRUE]',
      'ok', v_flag, 'eb', false, 'ea', true, 'n', 1, 'detail', v_msg));

    -- E8 anon select * — B 전 TRUE 정상 · B 후 FALSE(앱은 select * 미사용)
    begin
      perform t.* from public.kdk_session_meta t limit 1;
      v_flag := true; v_msg := 'select * 동작(B 미적용)';
    exception when insufficient_privilege then
      v_flag := false; v_msg := 'permission denied(B 적용됨 · 앱 영향 없음)';
    end;
    v_res := v_res || jsonb_build_array(jsonb_build_object(
      'ord', 80, 'check_name', 'E8 anon kdk_session_meta select * 동작  [B 전 TRUE 정상 · B 후 FALSE]',
      'ok', v_flag, 'eb', true, 'ea', false, 'n', 1, 'detail', v_msg));

    -- E9 보존 원본 직접 호출 차단(authenticated · 로그인 사용자)
    reset role;
    set local role authenticated;
    begin
      perform public._get_public_kdk_session_full_v1(coalesce(v_sids[1], 'x'));
      v_flag := false; v_msg := '호출됨';
    exception when insufficient_privilege then
      v_flag := true; v_msg := 'permission denied';
    end;
    v_res := v_res || jsonb_build_array(jsonb_build_object(
      'ord', 90, 'check_name', 'E9 authenticated 보존 원본 직접 호출 차단(current_user=' || current_user || ')',
      'ok', v_flag and current_user = 'authenticated', 'eb', true, 'ea', true, 'n', 1, 'detail', v_msg));

    -- 강제 ROLLBACK(이 블록 안의 모든 것 + 역할 전환 되돌림)
    raise exception using errcode = 'PKM05', message = 'pkm05: forced rollback';
  exception
    when sqlstate 'PKM05' then
      null;
    when others then
      get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
      v_res := v_res || jsonb_build_array(jsonb_build_object(
        'ord', 98, 'check_name', 'EX anon 검증 중 예상하지 못한 오류(이후 항목 미실행)',
        'ok', false, 'eb', true, 'ea', true, 'n', null, 'detail', v_state || ' · ' || left(v_msg, 160)));
  end;

  v_res := v_res || jsonb_build_array(jsonb_build_object(
    'ord', 99, 'check_name', 'Z ROLLBACK 후 역할 원상복구(current_user = 실행 전 사용자)',
    'ok', current_user = v_role0, 'eb', true, 'ea', true, 'n', null, 'detail', 'current_user=' || current_user));

  insert into pkm05_result (ord, check_name, ok, expect_before_b, expect_after_b, n_checked, detail)
  select t.ord, t.check_name, t.ok, t.eb, t.ea, t.n, t.detail
    from jsonb_to_recordset(v_res) as t(ord int, check_name text, ok boolean, eb boolean, ea boolean, n int, detail text);
end $$;

select check_name,
       ok,
       expect_before_b,
       expect_after_b,
       ok is not distinct from expect_before_b as pass_before_b,
       ok is not distinct from expect_after_b  as pass_after_b,
       n_checked,
       detail
  from pkm05_result
 order by ord;
