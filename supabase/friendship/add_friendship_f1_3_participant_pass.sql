-- ============================================================================
-- add_friendship_f1_3_participant_pass.sql   (FRIENDSHIP F1.3 — 참가자 개인 입력 링크 · 승리팀 최초 결과 입력)
--
--   선행: F1(add_friendship_platform) · F1.1 · F1.2 운영 적용 완료. 기존 파일 · 기존 함수는 수정하지 않는다.
--
--   운영 정책: "경기 운영은 운영진이, 경기 결과는 승자가."
--     · 운영진이 코트 배정 · 경기 시작. 경기 후 양 팀이 점수 확인 → 승리팀 대표 1명이 최초 결과 입력.
--     · 최초 결과 저장 뒤 수정 · 취소 · 재완료는 운영진만(기존 friendship_amend_score · set_match_cancelled 그대로).
--     · TEYEON · MINAMZ 참가자 동일 방식. 회원가입 · 앱 설치 불필요.
--
--   인증 방식: 참가자별 개인 입력 링크(행사 운영진이 발급)
--     · 토큰 = 'fm1_' + 64자리 16진수(gen_random_uuid 2개 · 약 244비트 난수). 추측 · 무차별 대입 불가 수준.
--     · DB 에는 sha256 해시만 저장(원문 저장 안 함). 원문은 발급 응답에서 운영진에게 한 번만 보인다.
--     · 행사 · 선수 범위 고정, 유효기간(기본 3일, 1~30일), 폐기 · 재발급(재발급 시 이전 링크 즉시 무효).
--     · 링크는 URL 해시(#pass=…)로 전달 → 서버 요청 · Referrer · 서버 로그에 실리지 않는다(화면이 읽고 즉시 주소에서 지움).
--     · 공개 RPC 응답(get_public_friendship_event 등)에는 토큰 · 해시가 포함되지 않는다(이 파일은 공개 RPC 를 바꾸지 않음).
--     · 인증 실패는 이유를 구분하지 않고 'invalid_pass' 하나로만 답한다.
--
--   새 객체
--     표   friendship_player_passes   — RLS on · anon/authenticated 직접 접근 권한 없음(RPC 로만)
--     열   friendship_score_history.actor_kind('staff' | 'participant' | NULL=기존 운영진 기록) · actor_player(제출 선수 id)
--     함수 friendship_pass_player(내부 · 실행권 없음) · friendship_issue_player_passes · friendship_revoke_player_passes
--          · friendship_list_player_passes(행사 admin 이상) · friendship_list_participant_results(scorer 이상) · friendship_participant_whoami · friendship_participant_submit_result(anon 포함)
--
--   참가자 결과 제출(friendship_participant_submit_result) 서버 검증 순서
--     잠금 ① 행사 advisory(기존 RPC 와 같은 키 · 같은 순서) → 인증(유효 · 미폐기 · 미만료 · 같은 행사 · 선수 active)
--     → ② 경기 행 FOR UPDATE → 같은 행사 경기 · 출전 선수 → 행사 live → 이미 완료면 'already_complete'(현재 점수 포함)
--     → playing · expected_version → 점수 범위 · 동점(참가자는 동점 입력 불가: 운영진 처리) · 승리 점수(win_score)
--     → 제출자 팀 = 승리팀 → 완료 저장 · 이력(actor_kind='participant') · 링크 마지막 사용 시각.
--     같은 경기 동시 제출 · 운영진 완료와 경합 → advisory + 행 잠금 직렬화로 1건만 성공(나머지 already_complete).
--
--   상태: 검토용 DRAFT. 운영 미적용. 승인 전 실행 금지. 재실행 시 '이미 적용됨'으로 중단.
--   순서: verify_friendship_f1_3_preflight_READONLY.sql → 이 파일 → verify_friendship_f1_3_post_READONLY.sql
--         → verify_friendship_f1_3_permissions_ROLLBACK_ONLY.sql      롤백: rollback_friendship_f1_3_participant_pass.sql
-- ============================================================================

begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if to_regprocedure('public.friendship_complete_match(uuid,smallint,smallint,integer)') is null
     or to_regprocedure('public.friendship_list_admin_events()') is null
     or to_regprocedure('public.friendship_lock_event(uuid)') is null
     or to_regprocedure('public.friendship_can_manage(uuid)') is null then
    raise exception 'friendship F1.3: F1 · F1.1 · F1.2 가 적용되지 않음 — 중단';
  end if;
  if to_regclass('public.friendship_player_passes') is not null
     or exists (select 1 from information_schema.columns where table_schema = 'public'
                 and table_name = 'friendship_score_history' and column_name in ('actor_kind', 'actor_player')) then
    raise exception 'friendship F1.3: 이미 적용됨(friendship_player_passes 또는 이력 열 존재) — 중단';
  end if;
  if to_regprocedure('sha256(bytea)') is null then
    raise exception 'friendship F1.3: sha256(bytea) 없음 — 중단';
  end if;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. 표 · 열
-- ─────────────────────────────────────────────────────────────────────────────
create table public.friendship_player_passes (
  id           uuid primary key default gen_random_uuid(),
  event_id     uuid not null references public.friendship_events(id) on delete cascade,
  player_id    uuid not null,
  token_hash   bytea not null unique check (length(token_hash) = 32),
  issued_at    timestamptz not null default now(),
  issued_by    uuid,
  expires_at   timestamptz not null,
  revoked_at   timestamptz,
  revoked_by   uuid,
  last_used_at timestamptz,
  foreign key (event_id, player_id) references public.friendship_players(event_id, id) on delete cascade,
  check (expires_at > issued_at)
);
create unique index friendship_player_passes_one_active on public.friendship_player_passes (event_id, player_id) where revoked_at is null;
alter table public.friendship_player_passes enable row level security;   -- 정책 없음 = 직접 접근 불가
revoke all on table public.friendship_player_passes from public, anon, authenticated;

alter table public.friendship_score_history
  add column actor_kind text check (actor_kind is null or actor_kind in ('staff', 'participant')),
  add column actor_player uuid;
comment on column public.friendship_score_history.actor_kind is 'NULL = 기존 운영진 기록(F1~F1.2 RPC) · participant = 참가자 개인 링크 최초 결과 입력';

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. 내부: 토큰 → 선수 id (실행 권한 없음 · 다른 SECURITY DEFINER 함수 안에서만 사용)
-- ─────────────────────────────────────────────────────────────────────────────
create function public.friendship_pass_player(p_event uuid, p_token text)
returns uuid language sql stable security definer set search_path = public, pg_temp as $$
  select pp.player_id
    from public.friendship_player_passes pp
    join public.friendship_players pl on pl.event_id = pp.event_id and pl.id = pp.player_id
   where p_token ~ '^fm1_[0-9a-f]{64}$'
     and pp.token_hash = sha256(convert_to(p_token, 'UTF8'))
     and pp.event_id = p_event
     and pp.revoked_at is null
     and pp.expires_at > now()
     and pl.active
   limit 1;
$$;
revoke all on function public.friendship_pass_player(uuid, text) from public, anon, authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. 운영진(행사 admin 이상) RPC
-- ─────────────────────────────────────────────────────────────────────────────
-- 발급: p_players NULL = 행사의 활성 선수 전체. 이미 유효한 링크가 있으면 p_reissue=true 일 때만 폐기 후 새로 발급.
--   반환 tokens 는 이 응답에서만 볼 수 있다(DB 에는 해시만).
create function public.friendship_issue_player_passes(p_event uuid, p_players uuid[] default null, p_reissue boolean default false, p_valid_days integer default 3)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_status text;
  r record;
  v_token text;
  v_issued jsonb := '[]'::jsonb;
  v_skipped integer := 0;
  v_days integer := coalesce(p_valid_days, 3);
begin
  if not public.friendship_can_manage(p_event) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if v_days < 1 or v_days > 30 then return jsonb_build_object('ok', false, 'reason', 'invalid_days'); end if;
  perform public.friendship_lock_event(p_event);                       -- 잠금 순서 ① advisory
  select status into v_status from public.friendship_events where id = p_event for update;   -- ② 행사 행
  if v_status is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_status in ('finished', 'archived') then return jsonb_build_object('ok', false, 'reason', 'event_status_not_allowed', 'status', v_status); end if;
  for r in
    select pl.id, pl.display_name,
           exists (select 1 from public.friendship_player_passes pp
                    where pp.event_id = p_event and pp.player_id = pl.id and pp.revoked_at is null and pp.expires_at > now()) as has_valid
      from public.friendship_players pl
     where pl.event_id = p_event and pl.active
       and (p_players is null or pl.id = any(p_players))
     order by pl.display_name, pl.id
  loop
    if r.has_valid and not coalesce(p_reissue, false) then
      v_skipped := v_skipped + 1;
      continue;
    end if;
    update public.friendship_player_passes set revoked_at = now(), revoked_by = auth.uid()
     where event_id = p_event and player_id = r.id and revoked_at is null;
    v_token := 'fm1_' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
    insert into public.friendship_player_passes (event_id, player_id, token_hash, issued_by, expires_at)
    values (p_event, r.id, sha256(convert_to(v_token, 'UTF8')), auth.uid(), now() + make_interval(days => v_days));
    v_issued := v_issued || jsonb_build_array(jsonb_build_object('player_id', r.id, 'name', r.display_name, 'token', v_token));
  end loop;
  return jsonb_build_object('ok', true, 'issued', v_issued, 'skipped', v_skipped, 'valid_days', v_days);
end $$;

create function public.friendship_revoke_player_passes(p_event uuid, p_players uuid[] default null)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_n integer;
begin
  if not public.friendship_can_manage(p_event) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  perform public.friendship_lock_event(p_event);
  update public.friendship_player_passes set revoked_at = now(), revoked_by = auth.uid()
   where event_id = p_event and revoked_at is null and (p_players is null or player_id = any(p_players));
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', true, 'revoked', v_n);
end $$;

-- 현황: 선수별 유효 링크 여부 · 발급 · 만료 · 마지막 사용(토큰 · 해시 없음)
create function public.friendship_list_player_passes(p_event uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public.friendship_can_manage(p_event) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  return jsonb_build_object('ok', true, 'players', coalesce((
    select jsonb_agg(jsonb_build_object(
             'player_id', pl.id, 'name', pl.display_name, 'active', pl.active,
             'valid', v.id is not null, 'issued_at', v.issued_at, 'expires_at', v.expires_at, 'last_used_at', v.last_used_at)
           order by pl.display_name, pl.id)
      from public.friendship_players pl
      left join lateral (select pp.* from public.friendship_player_passes pp
                          where pp.event_id = pl.event_id and pp.player_id = pl.id and pp.revoked_at is null and pp.expires_at > now()
                          order by pp.issued_at desc limit 1) v on true
     where pl.event_id = p_event), '[]'::jsonb));
end $$;

-- 운영진(scorer 이상) 확인용: 참가자가 최초 입력한 경기 목록(경기 id · 제출 선수 · 시각). 토큰 · 해시 없음.
create function public.friendship_list_participant_results(p_event uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public.friendship_can_score(p_event) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  return jsonb_build_object('ok', true, 'results', coalesce((
    select jsonb_agg(jsonb_build_object('match_id', h.match_id, 'player_id', h.actor_player, 'name', pl.display_name,
                                        'score1', h.new_score1, 'score2', h.new_score2, 'at', h.at) order by h.at)
      from public.friendship_score_history h
      left join public.friendship_players pl on pl.event_id = h.event_id and pl.id = h.actor_player
     where h.event_id = p_event and h.actor_kind = 'participant' and h.action = 'complete'), '[]'::jsonb));
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. 참가자 RPC(anon 포함) — 인증정보는 매 요청마다 서버에서 다시 검증
-- ─────────────────────────────────────────────────────────────────────────────
create function public.friendship_participant_whoami(p_event uuid, p_token text)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_player uuid; pl public.friendship_players%rowtype; v_exp timestamptz;
begin
  v_player := public.friendship_pass_player(p_event, p_token);
  if v_player is null then return jsonb_build_object('ok', false, 'reason', 'invalid_pass'); end if;
  select * into pl from public.friendship_players where event_id = p_event and id = v_player;
  select expires_at into v_exp from public.friendship_player_passes
   where event_id = p_event and player_id = v_player and revoked_at is null order by issued_at desc limit 1;
  -- 지금 진행 중인 내 경기(최대 1개 · 트리거가 한 선수 동시 2경기를 막는다) — 결과 제출 화면이 expected_version 으로 쓴다
  return jsonb_build_object('ok', true, 'player_id', pl.id, 'name', pl.display_name, 'club_id', pl.club_id, 'expires_at', v_exp,
    'playing', (select jsonb_build_object('match_id', m.id, 'version', m.version, 'court_no', m.court_no, 'started_at', m.started_at)
                  from public.friendship_matches m
                 where m.event_id = p_event and m.status = 'playing' and v_player in (m.t1p1, m.t1p2, m.t2p1, m.t2p2)
                 order by m.started_at desc nulls last limit 1));
end $$;

create function public.friendship_participant_submit_result(p_event uuid, p_token text, p_match uuid,
                                                           p_score1 smallint, p_score2 smallint, p_expected_version integer)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_player uuid;
  m public.friendship_matches%rowtype;
  e public.friendship_events%rowtype;
  v_side smallint;
begin
  if p_event is null or p_match is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  perform public.friendship_lock_event(p_event);                       -- 잠금 순서 ① advisory(기존 운영 RPC 와 같은 키)
  v_player := public.friendship_pass_player(p_event, p_token);
  if v_player is null then return jsonb_build_object('ok', false, 'reason', 'invalid_pass'); end if;
  select * into m from public.friendship_matches where id = p_match and event_id = p_event for update;   -- ② 경기 행
  if m.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  v_side := case when v_player in (m.t1p1, m.t1p2) then 1 when v_player in (m.t2p1, m.t2p2) then 2 else null end;
  if v_side is null then return jsonb_build_object('ok', false, 'reason', 'not_in_match'); end if;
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
  if p_score1 = p_score2 then
    -- 승자가 없는 결과는 참가자가 입력하지 않는다(동점 허용 행사라도 운영진이 직접 처리)
    return jsonb_build_object('ok', false, 'reason', 'tie_requires_staff');
  end if;
  if e.win_score is not null and greatest(p_score1, p_score2) <> e.win_score then
    return jsonb_build_object('ok', false, 'reason', 'win_score_mismatch', 'win_score', e.win_score);
  end if;
  if (v_side = 1 and p_score1 < p_score2) or (v_side = 2 and p_score2 < p_score1) then
    return jsonb_build_object('ok', false, 'reason', 'not_winner');
  end if;
  update public.friendship_matches
     set status = 'complete', score1 = p_score1, score2 = p_score2, completed_at = now(), updated_by = null
   where id = m.id;
  insert into public.friendship_score_history (event_id, match_id, action, old_status, new_status, new_score1, new_score2,
                                              court_no, actor, actor_kind, actor_player)
  values (m.event_id, m.id, 'complete', 'playing', 'complete', p_score1, p_score2, m.court_no, null, 'participant', v_player);
  update public.friendship_player_passes set last_used_at = now()
   where event_id = p_event and player_id = v_player and revoked_at is null;
  return jsonb_build_object('ok', true, 'version', m.version + 1, 'score1', p_score1, 'score2', p_score2);
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. 실행 권한(PUBLIC 기본 실행권 제거 → 필요한 역할만)
-- ─────────────────────────────────────────────────────────────────────────────
revoke all on function public.friendship_issue_player_passes(uuid, uuid[], boolean, integer) from public, anon;
revoke all on function public.friendship_revoke_player_passes(uuid, uuid[]) from public, anon;
revoke all on function public.friendship_list_player_passes(uuid) from public, anon;
revoke all on function public.friendship_list_participant_results(uuid) from public, anon;
revoke all on function public.friendship_participant_whoami(uuid, text) from public;
revoke all on function public.friendship_participant_submit_result(uuid, text, uuid, smallint, smallint, integer) from public;
grant execute on function public.friendship_issue_player_passes(uuid, uuid[], boolean, integer) to authenticated;
grant execute on function public.friendship_revoke_player_passes(uuid, uuid[]) to authenticated;
grant execute on function public.friendship_list_player_passes(uuid) to authenticated;
grant execute on function public.friendship_list_participant_results(uuid) to authenticated;
grant execute on function public.friendship_participant_whoami(uuid, text) to anon, authenticated;
grant execute on function public.friendship_participant_submit_result(uuid, text, uuid, smallint, smallint, integer) to anon, authenticated;

commit;

-- 적용 결과 요약(이 표 하나가 SQL Editor 결과로 보임 · 모든 ok = true 기대)
select 'S1 표 friendship_player_passes: RLS on · anon/authenticated 직접 SELECT 없음' as check_name,
       (select relrowsecurity from pg_class where oid = 'public.friendship_player_passes'::regclass)
       and not has_table_privilege('anon', 'public.friendship_player_passes', 'select')
       and not has_table_privilege('authenticated', 'public.friendship_player_passes', 'select') as ok
union all
select 'S2 내부 함수 friendship_pass_player: anon · authenticated 실행 불가',
       not has_function_privilege('anon', 'public.friendship_pass_player(uuid,text)', 'execute')
       and not has_function_privilege('authenticated', 'public.friendship_pass_player(uuid,text)', 'execute')
union all
select 'S3 운영진 RPC 3개: anon 실행 불가 · authenticated 실행 가능(서버에서 행사 admin 이상 검사)',
       not has_function_privilege('anon', 'public.friendship_issue_player_passes(uuid,uuid[],boolean,integer)', 'execute')
       and not has_function_privilege('anon', 'public.friendship_revoke_player_passes(uuid,uuid[])', 'execute')
       and not has_function_privilege('anon', 'public.friendship_list_player_passes(uuid)', 'execute')
       and has_function_privilege('authenticated', 'public.friendship_issue_player_passes(uuid,uuid[],boolean,integer)', 'execute')
union all
select 'S4 참가자 RPC 2개: anon · authenticated 실행 가능',
       has_function_privilege('anon', 'public.friendship_participant_whoami(uuid,text)', 'execute')
       and has_function_privilege('anon', 'public.friendship_participant_submit_result(uuid,text,uuid,smallint,smallint,integer)', 'execute')
union all
select 'S5 새 함수 7개 모두 SECURITY DEFINER · search_path=public,pg_temp',
       (select count(*) = 7 and bool_and(p.prosecdef and array_to_string(p.proconfig, ',') ~ 'search_path=public,\s*pg_temp')
          from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public' and p.proname in ('friendship_pass_player', 'friendship_issue_player_passes', 'friendship_revoke_player_passes',
               'friendship_list_player_passes', 'friendship_list_participant_results', 'friendship_participant_whoami', 'friendship_participant_submit_result'))
union all
select 'S6 이력 열 actor_kind · actor_player 추가(기존 행은 NULL = 운영진 기록)',
       (select count(*) = 2 from information_schema.columns where table_schema = 'public'
         and table_name = 'friendship_score_history' and column_name in ('actor_kind', 'actor_player'));
