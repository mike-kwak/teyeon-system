-- ============================================================================
-- add_friendship_f1_1_safety.sql   (FRIENDSHIP F1.1 — DB/RPC 안전성 보완 · F1 위에 추가)
--
--   선행: add_friendship_platform.sql(F1) 운영 적용 완료. F1 파일은 수정하지 않는다.
--   이 파일이 하는 일(G 번호 = 통합 불일치 목록)
--     G1  행사 시작 시각 starts_at(timestamptz) 추가 · 행사 날짜(event_date)와 서울 기준 날짜 일치 강제
--     G4  waiting · playing 경기가 남아 있으면 finished 전환 차단(cancelled 는 제외)
--     G5  상태 전환 그래프 고정(건너뛰기 금지) · live→draw 는 진행 · 완료 경기 0 일 때만 ·
--         archived 진입/해제는 CEO/ADMIN 만 · archived 행사 하위 기록 쓰기 차단
--     G8  운영 payload 에 전체 관리자 여부(is_full_admin) · 행사 운영진 역할(staff_role) 추가(my_role 은 그대로)
--     G3  운영진 목록 조회 RPC friendship_list_staff — user_id · 역할 · 닉네임 · 부여 시각만(이메일 등 없음)
--     G11 공개 payload 에 event_id(Realtime 행사별 구독 키) · starts_at 추가
--     G9  운영 payload 에 그룹별 순위 ranking_groups 추가(공개 payload 와 같은 서버 계산 friendship_ranking)
--     G17 대기 경기에 배정된 선수 비활성화 차단 · start_match 가 선수 active 재확인 · 비활성 선수 경기의 대기/진행 진입 차단
--     G16 대기(waiting) 경기 1건 추가 · 수정 RPC friendship_save_waiting_match(행사 admin 이상 · version 잠금 · 이력)
--
--   방식
--     · 새 규칙은 '새 트리거 함수'로 더한다(F1 트리거 함수는 그대로 둔다).
--     · RPC 5개(update_event · upsert_players · start_match · get_public · get_admin)는 같은 signature 로 교체한다.
--       F1 원본 정의는 rollback_friendship_f1_1_safety.sql 에 그대로 들어 있다.
--     · 미확정 정책(승리 점수 · 동점 · 클럽 스코어 산식 · 운영 방식 · 코트 · 인원)은 건드리지 않는다. 실제 행사 데이터를 만들지 않는다.
--
--   상태: 검토용 DRAFT. 운영 미적용. 승인 전 실행 금지. 재실행 안전(idempotent).
--   순서: verify_friendship_f1_1_preflight_READONLY.sql → 이 파일 → verify_friendship_f1_1_post_READONLY.sql
--         → verify_friendship_f1_1_permissions_ROLLBACK_ONLY.sql      롤백: rollback_friendship_f1_1_safety.sql
-- ============================================================================

begin;
set local lock_timeout = '5s';         -- 잠금을 5초 안에 못 얻으면 전체 롤백(운영 대기열을 붙잡지 않음)
set local statement_timeout = '60s';   -- 문장 하나가 60초를 넘으면 전체 롤백(정상 실행은 1초 안팎)

-- ─────────────────────────────────────────────────────────────────────────────
-- 0. 선행 확인 — F1 이 없으면 중단
-- ─────────────────────────────────────────────────────────────────────────────
do $$
begin
  if to_regclass('public.friendship_events') is null or to_regclass('public.friendship_matches') is null
     or to_regprocedure('public.friendship_can_manage(uuid)') is null then
    raise exception 'STOP F1.1: F1(add_friendship_platform.sql)이 적용되어 있지 않습니다.';
  end if;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. 스키마 추가(G1 · G16 이력)
-- ─────────────────────────────────────────────────────────────────────────────
-- 1-1 행사 시작 시각. 입력은 반드시 시간대 포함(+09:00) — RPC 가 검사. 날짜는 서울 기준으로 event_date 와 같아야 한다.
alter table public.friendship_events add column if not exists starts_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.friendship_events'::regclass
                  and conname = 'friendship_events_starts_at_date_chk') then
    alter table public.friendship_events add constraint friendship_events_starts_at_date_chk
      check (starts_at is null or event_date is null or (starts_at at time zone 'Asia/Seoul')::date = event_date);
  end if;
end $$;

-- 1-2 이력: 대기 경기 추가 · 수정(draw_add · draw_edit) 기록 + 변경 전후 선수 스냅샷(detail)
alter table public.friendship_score_history add column if not exists detail jsonb;

do $$
begin
  if exists (select 1 from pg_constraint where conrelid = 'public.friendship_score_history'::regclass
              and conname = 'friendship_score_history_action_check'
              and pg_get_constraintdef(oid) not like '%draw_edit%') then
    alter table public.friendship_score_history drop constraint friendship_score_history_action_check;
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.friendship_score_history'::regclass
                  and conname = 'friendship_score_history_action_check') then
    alter table public.friendship_score_history add constraint friendship_score_history_action_check
      check (action in ('start', 'return', 'complete', 'amend', 'cancel', 'restore', 'draw_add', 'draw_edit'));
  end if;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. 내부 함수 · 새 트리거(최종 방어 — RPC 를 우회한 쓰기에도 적용)
-- ─────────────────────────────────────────────────────────────────────────────
-- 2-1 상태 전환 그래프(단일 정의). 같은 상태로의 '전환'은 호출하는 쪽에서 제외한다.
--   draft ⇄ roster ⇄ draw ⇄ live → finished ⇄ archived,  finished → live(종료 취소)
create or replace function public.friendship_status_transition_ok(p_from text, p_to text)
returns boolean language sql immutable set search_path = public, pg_temp as $$
  select (coalesce(p_from, '') || '>' || coalesce(p_to, '')) = any (array[
    'draft>roster', 'roster>draft', 'roster>draw', 'draw>roster', 'draw>live', 'live>draw',
    'live>finished', 'finished>live', 'finished>archived', 'archived>finished']);
$$;

-- 2-2 행사 상태 전환 보호(G4 · G5)
create or replace function public.friendship_tg_event_guard_v11()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if new.status is distinct from old.status then
    if not public.friendship_status_transition_ok(old.status, new.status) then
      raise exception 'friendship: 행사 상태를 % 에서 % 로 바로 바꿀 수 없습니다', old.status, new.status using errcode = '23514';
    end if;
    if new.status = 'finished' and exists (select 1 from public.friendship_matches m
                                            where m.event_id = old.id and m.status in ('waiting', 'playing')) then
      raise exception 'friendship: 대기 · 진행 중 경기가 남아 있어 행사를 종료할 수 없습니다' using errcode = '23514';
    end if;
    -- live → draw 는 진행 · 완료 경기가 하나도 없을 때만(시작 전 되돌리기). 당일 대진 변경은 friendship_save_waiting_match.
    if old.status = 'live' and new.status = 'draw' and exists (select 1 from public.friendship_matches m
                                                                where m.event_id = old.id and m.status in ('playing', 'complete')) then
      raise exception 'friendship: 진행 · 완료 경기가 있어 대진 단계로 되돌릴 수 없습니다' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;

-- 2-3 비활성 선수가 포함된 경기는 대기 · 진행 상태가 될 수 없다(G17)
create or replace function public.friendship_tg_match_active_guard()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if new.status in ('waiting', 'playing')
     and (tg_op = 'INSERT' or old.status is distinct from new.status
          or row(new.t1p1, new.t1p2, new.t2p1, new.t2p2) is distinct from row(old.t1p1, old.t1p2, old.t2p1, old.t2p2)) then
    if exists (select 1 from public.friendship_players p
                where p.event_id = new.event_id and p.id in (new.t1p1, new.t1p2, new.t2p1, new.t2p2) and not p.active) then
      raise exception 'friendship: 비활성 선수가 포함된 경기는 대기 · 진행 상태가 될 수 없습니다' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;

-- 2-4 선수 보호 추가(G17): 대기 경기 선수 비활성화 금지 · 그룹이 지정된 대기 경기와 다른 그룹으로 이동 금지
--   (진행 · 완료 경기 선수의 소속 · 그룹 · 활성 변경 금지는 F1 friendship_tg_player_guard 가 계속 담당)
create or replace function public.friendship_tg_player_guard_v11()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if old.active and not new.active and exists (
       select 1 from public.friendship_matches m
        where m.event_id = old.event_id and m.status = 'waiting' and old.id in (m.t1p1, m.t1p2, m.t2p1, m.t2p2)) then
    raise exception 'friendship: 대기 경기에 배정된 선수는 비활성화할 수 없습니다(먼저 그 경기를 취소하거나 선수를 바꿔 주세요)' using errcode = '23514';
  end if;
  if new.group_label is not null and new.group_label is distinct from old.group_label and exists (
       select 1 from public.friendship_matches m
        where m.event_id = old.event_id and m.status = 'waiting' and m.group_label is not null
          and m.group_label <> new.group_label and old.id in (m.t1p1, m.t1p2, m.t2p1, m.t2p2)) then
    raise exception 'friendship: 다른 그룹의 대기 경기에 배정된 선수는 그룹을 바꿀 수 없습니다' using errcode = '23514';
  end if;
  return new;
end $$;

-- 2-5 보관(archived) 행사의 하위 기록 쓰기 차단(G5). DELETE 는 막지 않는다(행사 삭제 cascade 보존).
create or replace function public.friendship_tg_archived_lock()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if exists (select 1 from public.friendship_events e where e.id = new.event_id and e.status = 'archived') then
    raise exception 'friendship: 보관(archived)된 행사의 기록은 바꿀 수 없습니다' using errcode = '23514';
  end if;
  return new;
end $$;

drop trigger if exists friendship_events_guard_v11 on public.friendship_events;
create trigger friendship_events_guard_v11 before update on public.friendship_events
  for each row execute function public.friendship_tg_event_guard_v11();
drop trigger if exists friendship_matches_active_guard on public.friendship_matches;
create trigger friendship_matches_active_guard before insert or update on public.friendship_matches
  for each row execute function public.friendship_tg_match_active_guard();
drop trigger if exists friendship_players_guard_v11 on public.friendship_players;
create trigger friendship_players_guard_v11 before update on public.friendship_players
  for each row execute function public.friendship_tg_player_guard_v11();
drop trigger if exists friendship_clubs_archived_lock on public.friendship_clubs;
create trigger friendship_clubs_archived_lock before insert or update on public.friendship_clubs
  for each row execute function public.friendship_tg_archived_lock();
drop trigger if exists friendship_players_archived_lock on public.friendship_players;
create trigger friendship_players_archived_lock before insert or update on public.friendship_players
  for each row execute function public.friendship_tg_archived_lock();
drop trigger if exists friendship_courts_archived_lock on public.friendship_courts;
create trigger friendship_courts_archived_lock before insert or update on public.friendship_courts
  for each row execute function public.friendship_tg_archived_lock();
drop trigger if exists friendship_matches_archived_lock on public.friendship_matches;
create trigger friendship_matches_archived_lock before insert or update on public.friendship_matches
  for each row execute function public.friendship_tg_archived_lock();

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. 교체 RPC(같은 signature · F1 원본은 rollback 파일에 보존)
-- ─────────────────────────────────────────────────────────────────────────────
-- 3-1 행사 설정 변경 — starts_at 허용 · 상태 전환 사전 검사(G1 · G4 · G5)
--   새 reason: invalid_status_transition · archive_requires_full_admin · unfinished_matches · has_progress_matches ·
--              starts_at_date_mismatch · invalid_value(field='starts_at': 시간대 누락)
create or replace function public.friendship_update_event(p_event uuid, p_patch jsonb, p_expected_version integer)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  e public.friendship_events%rowtype;
  k text;
  allowed constant text[] := array['title', 'status', 'event_date', 'venue', 'ops_mode', 'win_score', 'tie_policy',
                                   'club_score_rule', 'club_score_public', 'rules_text', 'banner_enabled', 'banner_text',
                                   'banner_starts_at', 'banner_ends_at', 'starts_at'];
  v_to      text;
  v_waiting  integer;
  v_playing  integer;
  v_complete integer;
  v_date     date;
  v_start   timestamptz;
begin
  if not exists (select 1 from public.friendship_events where id = p_event) then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if not public.friendship_can_manage(p_event) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  perform public.friendship_lock_event(p_event);                     -- 잠금 순서 ① advisory
  select * into e from public.friendship_events where id = p_event for update;   -- ② 행사 행
  if p_expected_version is distinct from e.version then return jsonb_build_object('ok', false, 'reason', 'stale', 'version', e.version); end if;
  if jsonb_typeof(p_patch) <> 'object' then return jsonb_build_object('ok', false, 'reason', 'invalid_patch'); end if;
  -- archived 행사는 CEO/ADMIN 만(그 외 필드는 F1 트리거가 거부)
  if e.status = 'archived' and not public.friendship_is_full_admin() then
    return jsonb_build_object('ok', false, 'reason', 'archived_locked');
  end if;
  for k in select jsonb_object_keys(p_patch) loop
    if not (k = any(allowed)) then return jsonb_build_object('ok', false, 'reason', 'unknown_field', 'field', k); end if;
  end loop;

  -- 상태 전환(같은 상태는 변경 아님)
  if p_patch ? 'status' then
    v_to := p_patch->>'status';
    if v_to is distinct from e.status then
      if v_to is null or not public.friendship_status_transition_ok(e.status, v_to) then
        return jsonb_build_object('ok', false, 'reason', 'invalid_status_transition', 'from', e.status, 'to', v_to);
      end if;
      if (v_to = 'archived' or e.status = 'archived') and not public.friendship_is_full_admin() then
        return jsonb_build_object('ok', false, 'reason', 'archive_requires_full_admin');
      end if;
      select count(*) filter (where m.status = 'waiting'), count(*) filter (where m.status = 'playing'),
             count(*) filter (where m.status = 'complete')
        into v_waiting, v_playing, v_complete
        from public.friendship_matches m where m.event_id = p_event;
      if v_to = 'finished' and (v_waiting > 0 or v_playing > 0) then
        return jsonb_build_object('ok', false, 'reason', 'unfinished_matches', 'waiting', v_waiting, 'playing', v_playing);
      end if;
      -- live → draw: 진행 · 완료 경기가 있으면 거부(당일 대진 변경은 friendship_save_waiting_match)
      if e.status = 'live' and v_to = 'draw' and (v_playing > 0 or v_complete > 0) then
        return jsonb_build_object('ok', false, 'reason', 'has_progress_matches', 'playing', v_playing, 'complete', v_complete);
      end if;
    end if;
  end if;

  -- 시작 시각: 시간대(Z · ±hh:mm) 필수(서버 기본 시간대로 해석되는 사고 방지) · 서울 기준 날짜 = event_date
  if p_patch ? 'starts_at' and p_patch->>'starts_at' is not null
     and (p_patch->>'starts_at') !~ '(Z|z|[+-][0-9]{2}(:?[0-9]{2})?)$' then
    return jsonb_build_object('ok', false, 'reason', 'invalid_value', 'field', 'starts_at',
                              'detail', 'friendship: 시작 시각에는 시간대(+09:00)가 있어야 합니다');
  end if;
  v_date  := case when p_patch ? 'event_date' then (p_patch->>'event_date')::date else e.event_date end;
  v_start := case when p_patch ? 'starts_at' then (p_patch->>'starts_at')::timestamptz else e.starts_at end;
  if v_date is not null and v_start is not null and (v_start at time zone 'Asia/Seoul')::date <> v_date then
    return jsonb_build_object('ok', false, 'reason', 'starts_at_date_mismatch',
                              'event_date', v_date, 'starts_at_seoul_date', (v_start at time zone 'Asia/Seoul')::date);
  end if;

  update public.friendship_events set
    title             = case when p_patch ? 'title' then p_patch->>'title' else title end,
    status            = case when p_patch ? 'status' then p_patch->>'status' else status end,
    event_date        = case when p_patch ? 'event_date' then (p_patch->>'event_date')::date else event_date end,
    starts_at         = case when p_patch ? 'starts_at' then (p_patch->>'starts_at')::timestamptz else starts_at end,
    venue             = case when p_patch ? 'venue' then p_patch->>'venue' else venue end,
    ops_mode          = case when p_patch ? 'ops_mode' then p_patch->>'ops_mode' else ops_mode end,
    win_score         = case when p_patch ? 'win_score' then (p_patch->>'win_score')::smallint else win_score end,
    tie_policy        = case when p_patch ? 'tie_policy' then p_patch->>'tie_policy' else tie_policy end,
    club_score_rule   = case when p_patch ? 'club_score_rule' then p_patch->>'club_score_rule' else club_score_rule end,
    club_score_public = case when p_patch ? 'club_score_public' then (p_patch->>'club_score_public')::boolean else club_score_public end,
    rules_text        = case when p_patch ? 'rules_text' then p_patch->>'rules_text' else rules_text end,
    banner_enabled    = case when p_patch ? 'banner_enabled' then (p_patch->>'banner_enabled')::boolean else banner_enabled end,
    banner_text       = case when p_patch ? 'banner_text' then p_patch->>'banner_text' else banner_text end,
    banner_starts_at  = case when p_patch ? 'banner_starts_at' then (p_patch->>'banner_starts_at')::timestamptz else banner_starts_at end,
    banner_ends_at    = case when p_patch ? 'banner_ends_at' then (p_patch->>'banner_ends_at')::timestamptz else banner_ends_at end
   where id = p_event;
  return jsonb_build_object('ok', true, 'version', e.version + 1);
exception
  when check_violation or invalid_text_representation or datetime_field_overflow or invalid_datetime_format or numeric_value_out_of_range then
    return jsonb_build_object('ok', false, 'reason', 'invalid_value', 'detail', sqlerrm);
end $$;

-- 3-2 선수 일괄 등록 · 수정 — 비활성화 사전 검사 추가(G17). 새 issue: deactivate_blocked {status}
create or replace function public.friendship_upsert_players(p_event uuid, p_players jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  r jsonb;
  v_issues jsonb := '[]'::jsonb;
  v_club uuid;
  v_norm text;
  i int := 0;
  v_ids uuid[] := '{}';
  v_busy text;
begin
  if not public.friendship_can_manage(p_event) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if jsonb_typeof(p_players) <> 'array' or jsonb_array_length(p_players) = 0 or jsonb_array_length(p_players) > 300 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_payload');
  end if;
  perform public.friendship_lock_event(p_event);
  if not public.friendship_status_allows((select status from public.friendship_events where id = p_event), 'setup') then
    return jsonb_build_object('ok', false, 'reason', 'event_status_not_allowed');
  end if;

  -- 1) 입력 내부 검증
  for r in select * from jsonb_array_elements(p_players) loop
    i := i + 1;
    v_norm := lower(regexp_replace(btrim(coalesce(r->>'name', '')), '\s+', '', 'g'));
    select c.id into v_club from public.friendship_clubs c where c.event_id = p_event and c.code = r->>'club';
    v_busy := null;
    if r->>'id' is not null and coalesce((r->>'active')::boolean, true) = false then
      select m.status into v_busy from public.friendship_matches m
       join public.friendship_players p on p.id::text = r->>'id' and p.event_id = p_event and p.active
       where m.event_id = p_event and m.status in ('waiting', 'playing', 'complete')
         and p.id in (m.t1p1, m.t1p2, m.t2p1, m.t2p2)
       order by case m.status when 'playing' then 1 when 'waiting' then 2 else 3 end
       limit 1;
    end if;
    if v_norm = '' then v_issues := v_issues || jsonb_build_object('row', i, 'issue', 'name_required');
    elsif v_club is null then v_issues := v_issues || jsonb_build_object('row', i, 'issue', 'unknown_club', 'club', r->>'club');
    elsif coalesce((r->>'stars')::int, 0) not between 0 and 2 then v_issues := v_issues || jsonb_build_object('row', i, 'issue', 'invalid_stars');
    elsif r ? 'member_id' and r->>'member_id' is not null
          and not exists (select 1 from public.members mm where mm.id::text = r->>'member_id') then
      v_issues := v_issues || jsonb_build_object('row', i, 'issue', 'unknown_member');
    elsif (select count(*) from jsonb_array_elements(p_players) x
            where lower(regexp_replace(btrim(coalesce(x->>'name', '')), '\s+', '', 'g')) = v_norm) > 1 then
      v_issues := v_issues || jsonb_build_object('row', i, 'issue', 'duplicate_in_batch', 'name', r->>'name');
    elsif exists (select 1 from public.friendship_players p where p.event_id = p_event and p.normalized_name = v_norm
                   and (r->>'id' is null or p.id::text <> r->>'id')) then
      v_issues := v_issues || jsonb_build_object('row', i, 'issue', 'duplicate_existing', 'name', r->>'name');
    elsif r->>'id' is not null and not exists (select 1 from public.friendship_players p where p.event_id = p_event and p.id::text = r->>'id') then
      v_issues := v_issues || jsonb_build_object('row', i, 'issue', 'unknown_player_id');
    elsif v_busy is not null then
      v_issues := v_issues || jsonb_build_object('row', i, 'issue', 'deactivate_blocked', 'name', r->>'name', 'status', v_busy);
    end if;
  end loop;
  if jsonb_array_length(v_issues) > 0 then return jsonb_build_object('ok', false, 'reason', 'validation', 'issues', v_issues); end if;

  -- 2) 반영
  for r in select * from jsonb_array_elements(p_players) loop
    select c.id into v_club from public.friendship_clubs c where c.event_id = p_event and c.code = r->>'club';
    if r->>'id' is null then
      insert into public.friendship_players (event_id, club_id, display_name, member_id, star_level, group_label, active)
      values (p_event, v_club, btrim(r->>'name'), nullif(r->>'member_id', '')::uuid, coalesce((r->>'stars')::smallint, 0),
              nullif(r->>'group', ''), coalesce((r->>'active')::boolean, true))
      returning id into v_club;   -- 재사용: 새 player id
      v_ids := v_ids || v_club;
    else
      update public.friendship_players
         set club_id = v_club, display_name = btrim(r->>'name'), member_id = nullif(r->>'member_id', '')::uuid,
             star_level = coalesce((r->>'stars')::smallint, 0), group_label = nullif(r->>'group', ''),
             active = coalesce((r->>'active')::boolean, true)
       where id = (r->>'id')::uuid and event_id = p_event;
      v_ids := v_ids || (r->>'id')::uuid;
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'player_ids', to_jsonb(v_ids));
exception
  when unique_violation then return jsonb_build_object('ok', false, 'reason', 'duplicate', 'detail', sqlerrm);
  when check_violation or invalid_text_representation then return jsonb_build_object('ok', false, 'reason', 'invalid_value', 'detail', sqlerrm);
  when raise_exception then return jsonb_build_object('ok', false, 'reason', 'blocked', 'detail', sqlerrm);
end $$;

-- 3-3 경기 투입 — 선수 active 재확인(G17). 새 reason: inactive_player
create or replace function public.friendship_start_match(p_match uuid, p_court smallint default null, p_expected_version integer default null)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  m public.friendship_matches%rowtype;
  e public.friendship_events%rowtype;
  v_court smallint;
  v_event uuid;
begin
  select event_id into v_event from public.friendship_matches where id = p_match;
  if v_event is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if not public.friendship_can_score(v_event) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  perform public.friendship_lock_event(v_event);                     -- 잠금 순서 ① advisory
  select * into m from public.friendship_matches where id = p_match for update;   -- ② 경기 행
  select * into e from public.friendship_events where id = m.event_id;
  if not public.friendship_status_allows(e.status, 'play') then return jsonb_build_object('ok', false, 'reason', 'event_not_live'); end if;
  if e.win_score is null or e.tie_policy is null then return jsonb_build_object('ok', false, 'reason', 'rules_not_set'); end if;
  if p_expected_version is not null and p_expected_version <> m.version then
    return jsonb_build_object('ok', false, 'reason', 'stale', 'version', m.version);
  end if;
  if m.status <> 'waiting' then return jsonb_build_object('ok', false, 'reason', 'not_waiting', 'status', m.status); end if;
  if exists (select 1 from public.friendship_players p
              where p.event_id = m.event_id and p.id in (m.t1p1, m.t1p2, m.t2p1, m.t2p2) and not p.active) then
    return jsonb_build_object('ok', false, 'reason', 'inactive_player');
  end if;
  if exists (select 1 from public.friendship_matches x
              where x.event_id = m.event_id and x.status = 'playing'
                and (x.t1p1 in (m.t1p1, m.t1p2, m.t2p1, m.t2p2) or x.t1p2 in (m.t1p1, m.t1p2, m.t2p1, m.t2p2)
                  or x.t2p1 in (m.t1p1, m.t1p2, m.t2p1, m.t2p2) or x.t2p2 in (m.t1p1, m.t1p2, m.t2p1, m.t2p2))) then
    return jsonb_build_object('ok', false, 'reason', 'player_busy');
  end if;

  if p_court is not null then
    v_court := p_court;
    if not exists (select 1 from public.friendship_courts k where k.event_id = m.event_id and k.court_no = v_court and k.active
                    and (e.ops_mode = 'unified' or k.group_label = m.group_label)) then
      return jsonb_build_object('ok', false, 'reason', 'court_not_allowed');
    end if;
    if exists (select 1 from public.friendship_matches x where x.event_id = m.event_id and x.status = 'playing' and x.court_no = v_court) then
      return jsonb_build_object('ok', false, 'reason', 'court_busy');
    end if;
  else
    -- 허용 코트 중 빈 최저 번호(unified: 전체 활성 코트 / split: 경기 그룹 코트)
    select k.court_no into v_court from public.friendship_courts k
     where k.event_id = m.event_id and k.active
       and (e.ops_mode = 'unified' or k.group_label = m.group_label)
       and not exists (select 1 from public.friendship_matches x
                        where x.event_id = m.event_id and x.status = 'playing' and x.court_no = k.court_no)
     order by k.court_no limit 1;
    if v_court is null then return jsonb_build_object('ok', false, 'reason', 'no_free_court', 'group', m.group_label); end if;
  end if;

  begin
    update public.friendship_matches
       set status = 'playing', court_no = v_court, started_at = now(), updated_by = auth.uid()
     where id = m.id;
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'reason', 'court_conflict');
  end;
  insert into public.friendship_score_history (event_id, match_id, action, old_status, new_status, court_no, actor)
  values (m.event_id, m.id, 'start', 'waiting', 'playing', v_court, auth.uid());
  return jsonb_build_object('ok', true, 'court', v_court, 'version', m.version + 1);
end $$;

-- 3-4 공개 payload — event.event_id(Realtime 행사별 구독 키 · G11) · event.starts_at(G1) 추가. 나머지는 F1 과 같다.
--   event_id 는 ticks 테이블(anon SELECT 허용)에 이미 보이는 값이다. 운영 RPC 는 모두 권한 검사를 하므로 새로 열리는 권한은 없다.
create or replace function public.get_public_friendship_event(p_slug text)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  e public.friendship_events%rowtype;
  v jsonb;
begin
  select * into e from public.friendship_events where slug = p_slug and status <> 'draft';
  if not found then return null; end if;

  v := jsonb_build_object(
    'event', jsonb_build_object(
      'event_id', e.id,
      'slug', e.slug, 'title', e.title, 'status', e.status, 'event_date', e.event_date, 'starts_at', e.starts_at, 'venue', e.venue,
      'ops_mode', e.ops_mode, 'win_score', e.win_score, 'rules_text', e.rules_text,
      'club_score_public', e.club_score_public, 'club_score_configured', e.club_score_rule is not null,
      'version', (select t.version from public.friendship_event_ticks t where t.event_id = e.id)),
    'clubs', coalesce((select jsonb_agg(jsonb_build_object('code', c.code, 'name', c.name, 'short_name', c.short_name,
                         'color', c.color, 'logo_url', c.logo_url) order by c.sort, c.code)
                         from public.friendship_clubs c where c.event_id = e.id), '[]'::jsonb),
    'courts', coalesce((select jsonb_agg(jsonb_build_object('court_no', k.court_no, 'group_label', k.group_label) order by k.court_no)
                          from public.friendship_courts k where k.event_id = e.id and k.active), '[]'::jsonb),
    'players', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.display_name, 'club', c.code,
                           'stars', p.star_level, 'group', p.group_label) order by p.display_name collate "C")
                           from public.friendship_players p join public.friendship_clubs c on c.id = p.club_id
                          where p.event_id = e.id and p.active), '[]'::jsonb),
    'matches', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'round', m.round, 'seq', m.seq, 'group', m.group_label,
                           'kind', m.kind, 'status', m.status, 'court', m.court_no,
                           'team1', jsonb_build_array(m.t1p1, m.t1p2), 'team2', jsonb_build_array(m.t2p1, m.t2p2),
                           'score1', m.score1, 'score2', m.score2, 'started_at', m.started_at, 'completed_at', m.completed_at)
                           order by m.round, m.seq)
                           from public.friendship_matches m where m.event_id = e.id and m.status <> 'cancelled'), '[]'::jsonb),
    'ranking', jsonb_build_object(
      'all', coalesce((select jsonb_agg(to_jsonb(r) - 'club_code' || jsonb_build_object('club', r.club_code) order by r.rank)
                         from public.friendship_ranking(e.id, null) r), '[]'::jsonb),
      'groups', coalesce((select jsonb_object_agg(g.group_label, (
                            select coalesce(jsonb_agg(to_jsonb(r) - 'club_code' || jsonb_build_object('club', r.club_code) order by r.rank), '[]'::jsonb)
                              from public.friendship_ranking(e.id, g.group_label) r))
                            from (select distinct p.group_label from public.friendship_players p
                                   where p.event_id = e.id and p.active and p.group_label is not null) g), '{}'::jsonb))
  );
  if e.club_score_public and e.club_score_rule is not null then
    v := v || jsonb_build_object('club_scores',
           coalesce((select jsonb_agg(to_jsonb(s)) from public.friendship_club_scores(e.id) s), '[]'::jsonb));
  end if;
  return v;
end $$;

-- 3-5 운영 payload — is_full_admin · staff_role(G8) · ranking_groups(G9) 추가. event 에는 starts_at 이 자동 포함(to_jsonb).
--   my_role 은 F1 과 같다('admin' = 행사 관리 가능 · 'scorer').
create or replace function public.get_admin_friendship_event(p_slug text)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  e public.friendship_events%rowtype;
begin
  select * into e from public.friendship_events where slug = p_slug;
  if not found or not public.friendship_can_score(e.id) then return null; end if;
  return jsonb_build_object(
    'event', to_jsonb(e) - 'created_by',
    'my_role', case when public.friendship_can_manage(e.id) then 'admin' else 'scorer' end,
    'is_full_admin', public.friendship_is_full_admin(),
    'staff_role', (select s.role from public.friendship_staff s where s.event_id = e.id and s.user_id::text = auth.uid()::text),
    'clubs', coalesce((select jsonb_agg(to_jsonb(c) order by c.sort, c.code) from public.friendship_clubs c where c.event_id = e.id), '[]'::jsonb),
    'courts', coalesce((select jsonb_agg(to_jsonb(k) order by k.court_no) from public.friendship_courts k where k.event_id = e.id), '[]'::jsonb),
    'players', coalesce((select jsonb_agg(to_jsonb(p) order by p.display_name collate "C") from public.friendship_players p where p.event_id = e.id), '[]'::jsonb),
    'matches', coalesce((select jsonb_agg(to_jsonb(m) order by m.round, m.seq) from public.friendship_matches m where m.event_id = e.id), '[]'::jsonb),
    'ranking_all', coalesce((select jsonb_agg(to_jsonb(r) order by r.rank) from public.friendship_ranking(e.id, null) r), '[]'::jsonb),
    'ranking_groups', coalesce((select jsonb_object_agg(g.group_label, (
                          select coalesce(jsonb_agg(to_jsonb(r) order by r.rank), '[]'::jsonb)
                            from public.friendship_ranking(e.id, g.group_label) r))
                          from (select distinct p.group_label from public.friendship_players p
                                 where p.event_id = e.id and p.active and p.group_label is not null) g), '{}'::jsonb),
    'club_scores', coalesce((select jsonb_agg(to_jsonb(s)) from public.friendship_club_scores(e.id) s), '[]'::jsonb),
    'tick', (select t.version from public.friendship_event_ticks t where t.event_id = e.id));
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. 새 RPC
-- ─────────────────────────────────────────────────────────────────────────────
-- 4-1 운영진 목록(G3) — 행사 admin 이상(같은 행사만). 반환: {ok, staff:[{user_id, role, nickname, granted_at}]}
--   이메일 · 연락처 · 부여자 등은 반환하지 않는다. 닉네임은 profiles.nickname(없으면 null).
create or replace function public.friendship_list_staff(p_event uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public.friendship_can_manage(p_event) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if not exists (select 1 from public.friendship_events where id = p_event) then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  return jsonb_build_object('ok', true, 'staff', coalesce((
    select jsonb_agg(jsonb_build_object('user_id', s.user_id, 'role', s.role,
                                        'nickname', to_jsonb(p) ->> 'nickname', 'granted_at', s.granted_at)
                     order by s.role, (to_jsonb(p) ->> 'nickname') collate "C" nulls last, s.user_id)
      from public.friendship_staff s
      left join public.profiles p on p.id::text = s.user_id::text
     where s.event_id = p_event), '[]'::jsonb));
end $$;

-- 4-2 대기 경기 1건 추가 · 수정(G16) — 행사 admin 이상. scorer 불가.
--   p_match = null → 추가(새 경기는 waiting) · 값 → 그 대기 경기 수정(p_expected_version 필수).
--   진행 · 완료 · 취소 경기는 바꾸지 않는다(not_waiting). 점수 · 기존 기록은 건드리지 않는다.
--   검사: 행사 상태(draft~live) · 선수 4명 서로 다름 · 같은 행사 · 활성 · split 이면 그룹 필수 ·
--         선수 그룹 일치 · 경기 번호(seq) 중복 · 같은 라운드에 같은 선수 중복. 이력 = draw_add / draw_edit(+ 변경 전후 detail).
create or replace function public.friendship_save_waiting_match(
  p_event uuid, p_match uuid, p_round smallint, p_seq integer, p_group text, p_kind text,
  p_team1 jsonb, p_team2 jsonb, p_expected_version integer, p_note text default null)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  e       public.friendship_events%rowtype;
  m       public.friendship_matches%rowtype;
  v_group text := nullif(btrim(coalesce(p_group, '')), '');
  v_kind  text := coalesce(nullif(btrim(coalesce(p_kind, '')), ''), 'mixed');
  v_ids   uuid[];
  v_bad   jsonb;
  v_seq   integer;
  v_id    uuid;
  v_ver   integer;
begin
  if p_event is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if not public.friendship_can_manage(p_event) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  perform public.friendship_lock_event(p_event);                     -- 잠금 순서 ① advisory
  select * into e from public.friendship_events where id = p_event;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if not public.friendship_status_allows(e.status, 'setup') then
    return jsonb_build_object('ok', false, 'reason', 'event_status_not_allowed', 'status', e.status);
  end if;
  if p_match is not null then
    select * into m from public.friendship_matches where id = p_match and event_id = p_event for update;   -- ② 경기 행
    if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
    if p_expected_version is distinct from m.version then return jsonb_build_object('ok', false, 'reason', 'stale', 'version', m.version); end if;
    if m.status <> 'waiting' then return jsonb_build_object('ok', false, 'reason', 'not_waiting', 'status', m.status); end if;
  end if;

  -- 입력 형식
  if p_round is null or p_round not between 1 and 99 then return jsonb_build_object('ok', false, 'reason', 'invalid_value', 'field', 'round'); end if;
  if p_seq is null or p_seq not between 1 and 9999 then return jsonb_build_object('ok', false, 'reason', 'invalid_value', 'field', 'seq'); end if;
  if v_kind not in ('mixed', 'club_battle') then return jsonb_build_object('ok', false, 'reason', 'invalid_value', 'field', 'kind'); end if;
  if v_group is not null and v_group !~ '^[A-Z]$' then return jsonb_build_object('ok', false, 'reason', 'invalid_value', 'field', 'group'); end if;
  if jsonb_typeof(p_team1) is distinct from 'array' or jsonb_typeof(p_team2) is distinct from 'array'
     or jsonb_array_length(p_team1) <> 2 or jsonb_array_length(p_team2) <> 2 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_value', 'field', 'teams');
  end if;
  v_ids := array[(p_team1->>0)::uuid, (p_team1->>1)::uuid, (p_team2->>0)::uuid, (p_team2->>1)::uuid];
  if array_position(v_ids, null) is not null then return jsonb_build_object('ok', false, 'reason', 'invalid_value', 'field', 'teams'); end if;
  if (select count(distinct x) from unnest(v_ids) x) <> 4 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_match', 'detail', 'friendship: 한 경기에 같은 선수가 두 번 들어갔습니다');
  end if;

  -- 선수: 같은 행사 · 활성 · 그룹
  if (select count(*) from public.friendship_players p where p.event_id = p_event and p.id = any(v_ids)) <> 4 then
    return jsonb_build_object('ok', false, 'reason', 'unknown_player_or_cross_event');
  end if;
  select jsonb_agg(p.id) into v_bad from public.friendship_players p where p.event_id = p_event and p.id = any(v_ids) and not p.active;
  if v_bad is not null then return jsonb_build_object('ok', false, 'reason', 'inactive_player', 'player_ids', v_bad); end if;
  if e.ops_mode = 'split' and v_group is null then return jsonb_build_object('ok', false, 'reason', 'group_required'); end if;
  if v_group is not null then
    select jsonb_agg(p.id) into v_bad from public.friendship_players p
     where p.event_id = p_event and p.id = any(v_ids) and p.group_label is not null and p.group_label <> v_group;
    if v_bad is not null then return jsonb_build_object('ok', false, 'reason', 'group_mismatch', 'group', v_group, 'player_ids', v_bad); end if;
  end if;
  if e.ops_mode = 'split' and e.status = 'live' and not exists (
       select 1 from public.friendship_courts k where k.event_id = p_event and k.active and k.group_label = v_group) then
    return jsonb_build_object('ok', false, 'reason', 'group_has_no_court', 'group', v_group);
  end if;

  -- 경기 번호 · 같은 라운드 선수 중복(취소 경기 제외)
  if exists (select 1 from public.friendship_matches x where x.event_id = p_event and x.seq = p_seq
              and x.id is distinct from p_match) then
    return jsonb_build_object('ok', false, 'reason', 'duplicate_seq', 'seq', p_seq);
  end if;
  select x.seq into v_seq from public.friendship_matches x
   where x.event_id = p_event and x.round = p_round and x.status <> 'cancelled' and x.id is distinct from p_match
     and (x.t1p1 = any(v_ids) or x.t1p2 = any(v_ids) or x.t2p1 = any(v_ids) or x.t2p2 = any(v_ids))
   order by x.seq limit 1;
  if v_seq is not null then
    return jsonb_build_object('ok', false, 'reason', 'player_round_conflict', 'round', p_round, 'seq', v_seq);
  end if;

  if p_match is null then
    insert into public.friendship_matches (event_id, round, seq, group_label, kind, t1p1, t1p2, t2p1, t2p2, updated_by)
    values (p_event, p_round, p_seq, v_group, v_kind, v_ids[1], v_ids[2], v_ids[3], v_ids[4], auth.uid())
    returning id, version into v_id, v_ver;
    insert into public.friendship_score_history (event_id, match_id, action, old_status, new_status, reason, actor, detail)
    values (p_event, v_id, 'draw_add', null, 'waiting', nullif(btrim(coalesce(p_note, '')), ''), auth.uid(),
            jsonb_build_object('after', jsonb_build_object('round', p_round, 'seq', p_seq, 'group', v_group, 'kind', v_kind,
                                                           'team1', jsonb_build_array(v_ids[1], v_ids[2]),
                                                           'team2', jsonb_build_array(v_ids[3], v_ids[4]))));
  else
    update public.friendship_matches
       set round = p_round, seq = p_seq, group_label = v_group, kind = v_kind,
           t1p1 = v_ids[1], t1p2 = v_ids[2], t2p1 = v_ids[3], t2p2 = v_ids[4], updated_by = auth.uid()
     where id = m.id
    returning id, version into v_id, v_ver;
    insert into public.friendship_score_history (event_id, match_id, action, old_status, new_status, reason, actor, detail)
    values (p_event, v_id, 'draw_edit', 'waiting', 'waiting', nullif(btrim(coalesce(p_note, '')), ''), auth.uid(),
            jsonb_build_object(
              'before', jsonb_build_object('round', m.round, 'seq', m.seq, 'group', m.group_label, 'kind', m.kind,
                                           'team1', jsonb_build_array(m.t1p1, m.t1p2), 'team2', jsonb_build_array(m.t2p1, m.t2p2)),
              'after', jsonb_build_object('round', p_round, 'seq', p_seq, 'group', v_group, 'kind', v_kind,
                                          'team1', jsonb_build_array(v_ids[1], v_ids[2]), 'team2', jsonb_build_array(v_ids[3], v_ids[4]))));
  end if;
  return jsonb_build_object('ok', true, 'match_id', v_id, 'version', v_ver);
exception
  when invalid_text_representation or numeric_value_out_of_range then
    return jsonb_build_object('ok', false, 'reason', 'invalid_value', 'detail', sqlerrm);
  when foreign_key_violation then return jsonb_build_object('ok', false, 'reason', 'unknown_player_or_cross_event', 'detail', sqlerrm);
  when unique_violation then return jsonb_build_object('ok', false, 'reason', 'duplicate_seq', 'detail', sqlerrm);
  when check_violation then return jsonb_build_object('ok', false, 'reason', 'invalid_match', 'detail', sqlerrm);
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. 함수 EXECUTE — 전체 회수 후 역할별 재부여(F1 목록 + F1.1 새 RPC 2개). 재실행 안전.
--   Supabase 기본 권한(default privileges)으로 새 함수에 붙는 anon · authenticated 실행권도 여기서 회수된다.
-- ─────────────────────────────────────────────────────────────────────────────
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and (p.proname like 'friendship\_%' or p.proname in
                  ('get_public_friendship_event', 'get_friendship_banners', 'get_admin_friendship_event')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;

grant execute on function public.get_public_friendship_event(text) to anon, authenticated;
grant execute on function public.get_friendship_banners() to anon, authenticated;
grant execute on function public.get_admin_friendship_event(text) to authenticated;
grant execute on function public.friendship_start_match(uuid, smallint, integer) to authenticated;
grant execute on function public.friendship_return_match(uuid, integer) to authenticated;
grant execute on function public.friendship_complete_match(uuid, smallint, smallint, integer) to authenticated;
grant execute on function public.friendship_amend_score(uuid, smallint, smallint, text, integer) to authenticated;
grant execute on function public.friendship_set_match_cancelled(uuid, boolean, text, integer) to authenticated;
grant execute on function public.friendship_create_event(text, text) to authenticated;
grant execute on function public.friendship_update_event(uuid, jsonb, integer) to authenticated;
grant execute on function public.friendship_upsert_club(uuid, text, text, text, text, text, smallint) to authenticated;
grant execute on function public.friendship_upsert_players(uuid, jsonb) to authenticated;
grant execute on function public.friendship_set_courts(uuid, jsonb) to authenticated;
grant execute on function public.friendship_replace_draw(uuid, jsonb) to authenticated;
grant execute on function public.friendship_set_staff(uuid, uuid, text) to authenticated;
grant execute on function public.friendship_list_staff(uuid) to authenticated;
grant execute on function public.friendship_save_waiting_match(uuid, uuid, smallint, integer, text, text, jsonb, jsonb, integer, text) to authenticated;
-- 내부 함수(friendship_status_transition_ok · friendship_tg_* 포함)는 EXECUTE 미부여.

notify pgrst, 'reload schema';
commit;
-- ============================================================================
