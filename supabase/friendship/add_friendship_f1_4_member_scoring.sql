-- ============================================================================
-- add_friendship_f1_4_member_scoring.sql   (FRIENDSHIP F1.4 — TEYEON 회원 로그인 기반 최초 결과 입력)
--
--   선행: F1 · F1.1 · F1.2 · F1.3 운영 적용 완료. 기존 표 · 기존 함수 · 기존 트리거는 수정하지 않는다(새 함수 3개만 추가).
--
--   운영 정책(F24)
--     · TEYEON 참가자 = 기존 TEYEON 앱 로그인 계정으로, 본인이 출전한 '진행 중' 경기의 최초 결과를 입력(이긴 팀 · 진 팀 모두 가능).
--     · MINAMZ 참가자 = 공개 화면 조회만. MINAMZ끼리의 경기 · 입력이 어려운 경우 = 운영진 대리 입력(기존 friendship_complete_match).
--     · 저장된 결과의 정정 · 취소 = 기존 운영진 권한 그대로(friendship_amend_score · friendship_set_match_cancelled).
--     · 기존 개인 링크(F1.3)는 이 파일이 바꾸지 않는다. 링크 폐기는 별도 승인 후 기존 friendship_revoke_player_passes 로.
--
--   권한 판정(서버 단독 · 클라이언트가 보낸 이름 · 선수 id 는 근거로 쓰지 않는다)
--     auth.uid() → members.auth_user_id(기존 KDK · 출석과 같은 연결 기준, 이메일 추정 없음)
--               → friendship_players.member_id (같은 행사 · 선수 active)
--     거부: 비로그인 · profiles.role = GUEST · 연결된 members 행 어디든 '탈회' 토큰 · 연결 없음 · 한 계정이 같은 행사 선수 2명 이상(모호)
--
--   결과 제출(friendship_member_submit_result) 서버 검증 순서 — F1.3 참가자 RPC 와 같은 잠금 순서 · 같은 점수 규칙
--     잠금 ① 행사 advisory → 회원 → 선수 연결 → ② 경기 행 FOR UPDATE → 같은 행사 경기 · 출전 선수 → 행사 live
--     → 이미 완료면 'already_complete'(현재 점수 포함) → playing · expected_version → 점수 범위 · 동점 불가 · 승리 점수(win_score)
--     → 완료 저장(updated_by = 입력 회원) · 이력(actor = 입력 회원 auth uid · actor_kind = 'participant' · actor_player = 선수).
--     ※ 승리팀 제한 없음(F1.3 의 not_winner 검사를 두지 않는다 — 정책상 진 팀도 입력 가능).
--     같은 경기 동시 제출 · 운영진 완료 · 링크 제출과 경합 → advisory + 행 잠금 직렬화로 1건만 성공(나머지 already_complete / stale).
--
--   감사 이력: actor_kind 는 기존 허용값('participant')을 그대로 쓴다(이력 표 제약 변경 없음).
--     구분: 링크 입력 = actor NULL · 회원 입력 = actor = 회원 auth uid. 운영진 확인 목록(friendship_list_participant_results)에 그대로 보인다.
--
--   새 함수
--     friendship_member_player(uuid)               — 내부 판정(실행권 없음 · 다른 DEFINER 함수 안에서만)
--     friendship_member_whoami(uuid)               — authenticated 만 · 내 선수 · 지금 진행 중인 내 경기(version)
--     friendship_member_submit_result(uuid, uuid, smallint, smallint, integer) — authenticated 만
--
--   상태: 검토용 DRAFT. 운영 미적용. 승인 전 실행 금지. 재실행 시 '이미 적용됨'으로 중단.
--   순서: verify_friendship_f1_4_preflight_READONLY.sql → 이 파일 → verify_friendship_f1_4_post_READONLY.sql
--   롤백: rollback_friendship_f1_4_member_scoring.sql (함수 3개만 제거 · 경기 · 점수 · 이력 행은 그대로)
-- ============================================================================

begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if to_regprocedure('public.friendship_participant_submit_result(uuid,text,uuid,smallint,smallint,integer)') is null
     or to_regprocedure('public.friendship_lock_event(uuid)') is null
     or to_regprocedure('public.friendship_status_allows(text,text)') is null
     or not exists (select 1 from information_schema.columns where table_schema = 'public'
                     and table_name = 'friendship_score_history' and column_name = 'actor_kind') then
    raise exception 'friendship F1.4: F1 ~ F1.3 가 적용되지 않음 — 중단';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public'
                  and table_name = 'members' and column_name = 'auth_user_id') then
    raise exception 'friendship F1.4: members.auth_user_id 열 없음 — 중단';
  end if;
  if to_regprocedure('public.friendship_member_player(uuid)') is not null
     or to_regprocedure('public.friendship_member_whoami(uuid)') is not null
     or to_regprocedure('public.friendship_member_submit_result(uuid,uuid,smallint,smallint,integer)') is not null then
    raise exception 'friendship F1.4: 이미 적용됨 — 중단';
  end if;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. 내부: 로그인 회원 → 이 행사의 선수 id. 거부 사유를 함께 돌려준다(reason NULL = 통과).
-- ─────────────────────────────────────────────────────────────────────────────
create function public.friendship_member_player(p_event uuid, out player_id uuid, out reason text)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_uid text := auth.uid()::text;
  v_role text;
  v_n integer;
begin
  player_id := null;
  if v_uid is null or p_event is null then reason := 'login_required'; return; end if;
  select upper(btrim(coalesce(p.role::text, ''))) into v_role from public.profiles p where p.id::text = v_uid;
  if v_role = 'GUEST' then reason := 'not_linked'; return; end if;
  -- 연결된 members 행 어디든 '탈회' 토큰(쉼표 다중값 · trim 후 정확 일치)이면 거부
  if exists (select 1 from public.members m, unnest(string_to_array(coalesce(m.role::text, ''), ',')) r(v)
              where m.auth_user_id::text = v_uid and btrim(r.v) = '탈회') then
    reason := 'not_linked'; return;
  end if;
  select count(*), min(pl.id::text)::uuid into v_n, player_id
    from public.friendship_players pl
    join public.members m on m.id = pl.member_id
   where pl.event_id = p_event and pl.active and m.auth_user_id::text = v_uid;
  if v_n = 1 then reason := null; return; end if;
  player_id := null;
  reason := case when v_n = 0 then 'not_linked' else 'ambiguous_member' end;
end $$;
revoke all on function public.friendship_member_player(uuid) from public, anon, authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. 회원 RPC(authenticated 만)
-- ─────────────────────────────────────────────────────────────────────────────
create function public.friendship_member_whoami(p_event uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare r record; pl public.friendship_players%rowtype;
begin
  select * into r from public.friendship_member_player(p_event);
  if r.reason is not null then return jsonb_build_object('ok', false, 'reason', r.reason); end if;
  select * into pl from public.friendship_players where event_id = p_event and id = r.player_id;
  return jsonb_build_object('ok', true, 'player_id', pl.id, 'name', pl.display_name, 'club_id', pl.club_id,
    'playing', (select jsonb_build_object('match_id', m.id, 'version', m.version, 'court_no', m.court_no, 'started_at', m.started_at)
                  from public.friendship_matches m
                 where m.event_id = p_event and m.status = 'playing' and pl.id in (m.t1p1, m.t1p2, m.t2p1, m.t2p2)
                 order by m.started_at desc nulls last limit 1));
end $$;

create function public.friendship_member_submit_result(p_event uuid, p_match uuid,
                                                      p_score1 smallint, p_score2 smallint, p_expected_version integer)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  r record;
  m public.friendship_matches%rowtype;
  e public.friendship_events%rowtype;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'reason', 'login_required'); end if;
  if p_event is null or p_match is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  perform public.friendship_lock_event(p_event);                       -- 잠금 순서 ① advisory(기존 운영 · 링크 RPC 와 같은 키)
  select * into r from public.friendship_member_player(p_event);
  if r.reason is not null then return jsonb_build_object('ok', false, 'reason', r.reason); end if;
  select * into m from public.friendship_matches where id = p_match and event_id = p_event for update;   -- ② 경기 행
  if m.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if r.player_id not in (m.t1p1, m.t1p2, m.t2p1, m.t2p2) then return jsonb_build_object('ok', false, 'reason', 'not_in_match'); end if;
  select * into e from public.friendship_events where id = p_event;
  if not public.friendship_status_allows(e.status, 'play') then
    return jsonb_build_object('ok', false, 'reason', 'event_status_not_allowed', 'status', e.status);
  end if;
  if m.status = 'complete' then
    return jsonb_build_object('ok', false, 'reason', 'already_complete', 'score1', m.score1, 'score2', m.score2, 'version', m.version);
  end if;
  if m.status <> 'playing' then return jsonb_build_object('ok', false, 'reason', 'not_playing', 'status', m.status); end if;
  if p_expected_version is distinct from m.version then return jsonb_build_object('ok', false, 'reason', 'stale', 'version', m.version); end if;
  if p_score1 is null or p_score2 is null or p_score1 < 0 or p_score2 < 0 or p_score1 > 99 or p_score2 > 99 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_score');
  end if;
  if p_score1 = p_score2 then return jsonb_build_object('ok', false, 'reason', 'tie_requires_staff'); end if;
  if e.win_score is not null and greatest(p_score1, p_score2) <> e.win_score then
    return jsonb_build_object('ok', false, 'reason', 'win_score_mismatch', 'win_score', e.win_score);
  end if;
  update public.friendship_matches
     set status = 'complete', score1 = p_score1, score2 = p_score2, completed_at = now(), updated_by = auth.uid()
   where id = m.id;
  insert into public.friendship_score_history (event_id, match_id, action, old_status, new_status, new_score1, new_score2,
                                              court_no, actor, actor_kind, actor_player)
  values (m.event_id, m.id, 'complete', 'playing', 'complete', p_score1, p_score2, m.court_no, auth.uid(), 'participant', r.player_id);
  return jsonb_build_object('ok', true, 'version', m.version + 1, 'score1', p_score1, 'score2', p_score2);
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. 실행 권한(anon 불가 · authenticated 만)
-- ─────────────────────────────────────────────────────────────────────────────
revoke all on function public.friendship_member_whoami(uuid) from public, anon;
revoke all on function public.friendship_member_submit_result(uuid, uuid, smallint, smallint, integer) from public, anon;
grant execute on function public.friendship_member_whoami(uuid) to authenticated;
grant execute on function public.friendship_member_submit_result(uuid, uuid, smallint, smallint, integer) to authenticated;

commit;

-- 적용 결과 요약(모든 ok = true 기대)
select 'M1 내부 함수 friendship_member_player: anon · authenticated 실행 불가' as check_name,
       not has_function_privilege('anon', 'public.friendship_member_player(uuid)', 'execute')
       and not has_function_privilege('authenticated', 'public.friendship_member_player(uuid)', 'execute') as ok
union all
select 'M2 회원 RPC 2개: anon 실행 불가 · authenticated 실행 가능',
       not has_function_privilege('anon', 'public.friendship_member_whoami(uuid)', 'execute')
       and not has_function_privilege('anon', 'public.friendship_member_submit_result(uuid,uuid,smallint,smallint,integer)', 'execute')
       and has_function_privilege('authenticated', 'public.friendship_member_whoami(uuid)', 'execute')
       and has_function_privilege('authenticated', 'public.friendship_member_submit_result(uuid,uuid,smallint,smallint,integer)', 'execute')
union all
select 'M3 새 함수 3개 모두 SECURITY DEFINER · search_path=public,pg_temp',
       (select count(*) = 3 and bool_and(p.prosecdef and array_to_string(p.proconfig, ',') ~ 'search_path=public,\s*pg_temp')
          from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public' and p.proname in ('friendship_member_player', 'friendship_member_whoami', 'friendship_member_submit_result'))
union all
select 'M4 기존 링크 RPC · 운영진 RPC 그대로 존재',
       to_regprocedure('public.friendship_participant_submit_result(uuid,text,uuid,smallint,smallint,integer)') is not null
       and to_regprocedure('public.friendship_complete_match(uuid,smallint,smallint,integer)') is not null
       and to_regprocedure('public.friendship_amend_score(uuid,smallint,smallint,text,integer)') is not null;
