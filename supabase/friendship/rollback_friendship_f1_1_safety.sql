-- ============================================================================
-- rollback_friendship_f1_1_safety.sql   (FRIENDSHIP F1.1 롤백 → F1 상태로 복귀)
--
--   add_friendship_f1_1_safety.sql 이 더한 것만 되돌린다. F1 테이블 · 데이터 · 나머지 함수는 그대로 둔다.
--     · 새 트리거 7개 · 새 함수(friendship_list_staff · friendship_save_waiting_match · friendship_status_transition_ok ·
--       friendship_tg_event_guard_v11 · friendship_tg_match_active_guard · friendship_tg_player_guard_v11 · friendship_tg_archived_lock) 제거
--     · 교체한 RPC 5개(update_event · upsert_players · start_match · get_public_friendship_event · get_admin_friendship_event)를
--       F1 원본 정의로 복원(아래 본문은 add_friendship_platform.sql 의 해당 구간을 글자 그대로 옮긴 것)
--     · friendship_events.starts_at · 날짜 일치 제약 · friendship_score_history.detail 제거, 이력 action 제약을 F1 값으로 복원
--
--   안전장치: 다음 중 하나라도 있으면 중단한다(사라지는 값이 생기므로).
--     · starts_at 이 입력된 행사 · draw_add/draw_edit 이력 · detail 이 있는 이력
--     실제로 지우려면 같은 세션에서 먼저  select set_config('friendship.force_rollback_f1_1', 'on', false);  실행.
--     강제 실행 시 draw_add/draw_edit 이력 행은 삭제된다(경기 자체는 남는다 — 추가 · 수정된 대기 경기는 그대로 유지).
--   다른 테이블(matches · kdk_* · hosted_tournament_* · teyeon_archive_v1 · members · profiles)은 건드리지 않는다.
--   상태: 검토용 DRAFT. 승인 전 실행 금지. 재실행 안전.
-- ============================================================================

begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if coalesce(current_setting('friendship.force_rollback_f1_1', true), '') <> 'on' and (
       (exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'friendship_events' and column_name = 'starts_at')
        and exists (select 1 from public.friendship_events where to_jsonb(friendship_events) ->> 'starts_at' is not null))
       or exists (select 1 from public.friendship_score_history where action in ('draw_add', 'draw_edit'))
       or (exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'friendship_score_history' and column_name = 'detail')
           and exists (select 1 from public.friendship_score_history h where to_jsonb(h) ->> 'detail' is not null))) then
    raise exception 'STOP friendship F1.1 rollback: 시작 시각 · 대기 경기 추가/수정 이력이 있습니다. 보존이 필요하면 백업 후 force_rollback_f1_1 설정으로 다시 실행하세요.';
  end if;
end $$;

-- 1. 새 트리거 · 트리거 함수 · 내부 함수 · 새 RPC 제거
drop trigger if exists friendship_events_guard_v11 on public.friendship_events;
drop trigger if exists friendship_matches_active_guard on public.friendship_matches;
drop trigger if exists friendship_players_guard_v11 on public.friendship_players;
drop trigger if exists friendship_clubs_archived_lock on public.friendship_clubs;
drop trigger if exists friendship_players_archived_lock on public.friendship_players;
drop trigger if exists friendship_courts_archived_lock on public.friendship_courts;
drop trigger if exists friendship_matches_archived_lock on public.friendship_matches;
drop function if exists public.friendship_tg_event_guard_v11();
drop function if exists public.friendship_tg_match_active_guard();
drop function if exists public.friendship_tg_player_guard_v11();
drop function if exists public.friendship_tg_archived_lock();
drop function if exists public.friendship_list_staff(uuid);
drop function if exists public.friendship_save_waiting_match(uuid, uuid, smallint, integer, text, text, jsonb, jsonb, integer, text);

-- 2. 교체한 RPC 5개 → F1 원본(add_friendship_platform.sql 원문 그대로)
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
      'slug', e.slug, 'title', e.title, 'status', e.status, 'event_date', e.event_date, 'venue', e.venue,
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

create or replace function public.friendship_update_event(p_event uuid, p_patch jsonb, p_expected_version integer)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  e public.friendship_events%rowtype;
  k text;
  allowed constant text[] := array['title', 'status', 'event_date', 'venue', 'ops_mode', 'win_score', 'tie_policy',
                                   'club_score_rule', 'club_score_public', 'rules_text', 'banner_enabled', 'banner_text',
                                   'banner_starts_at', 'banner_ends_at'];
begin
  if not exists (select 1 from public.friendship_events where id = p_event) then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if not public.friendship_can_manage(p_event) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  perform public.friendship_lock_event(p_event);                     -- 잠금 순서 ① advisory
  select * into e from public.friendship_events where id = p_event for update;   -- ② 행사 행
  if p_expected_version is distinct from e.version then return jsonb_build_object('ok', false, 'reason', 'stale', 'version', e.version); end if;
  if jsonb_typeof(p_patch) <> 'object' then return jsonb_build_object('ok', false, 'reason', 'invalid_patch'); end if;
  -- archived 행사의 상태 되돌리기는 CEO/ADMIN 만(그 외 필드는 트리거가 거부)
  if e.status = 'archived' and not public.friendship_is_full_admin() then
    return jsonb_build_object('ok', false, 'reason', 'archived_locked');
  end if;
  for k in select jsonb_object_keys(p_patch) loop
    if not (k = any(allowed)) then return jsonb_build_object('ok', false, 'reason', 'unknown_field', 'field', k); end if;
  end loop;
  update public.friendship_events set
    title             = case when p_patch ? 'title' then p_patch->>'title' else title end,
    status            = case when p_patch ? 'status' then p_patch->>'status' else status end,
    event_date        = case when p_patch ? 'event_date' then (p_patch->>'event_date')::date else event_date end,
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

create or replace function public.friendship_upsert_players(p_event uuid, p_players jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  r jsonb;
  v_issues jsonb := '[]'::jsonb;
  v_club uuid;
  v_norm text;
  i int := 0;
  v_ids uuid[] := '{}';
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
    'clubs', coalesce((select jsonb_agg(to_jsonb(c) order by c.sort, c.code) from public.friendship_clubs c where c.event_id = e.id), '[]'::jsonb),
    'courts', coalesce((select jsonb_agg(to_jsonb(k) order by k.court_no) from public.friendship_courts k where k.event_id = e.id), '[]'::jsonb),
    'players', coalesce((select jsonb_agg(to_jsonb(p) order by p.display_name collate "C") from public.friendship_players p where p.event_id = e.id), '[]'::jsonb),
    'matches', coalesce((select jsonb_agg(to_jsonb(m) order by m.round, m.seq) from public.friendship_matches m where m.event_id = e.id), '[]'::jsonb),
    'ranking_all', coalesce((select jsonb_agg(to_jsonb(r) order by r.rank) from public.friendship_ranking(e.id, null) r), '[]'::jsonb),
    'club_scores', coalesce((select jsonb_agg(to_jsonb(s)) from public.friendship_club_scores(e.id) s), '[]'::jsonb),
    'tick', (select t.version from public.friendship_event_ticks t where t.event_id = e.id));
end $$;

-- F1 원본 update_event 가 쓰던 friendship_status_transition_ok 는 없다 → 위 복원 뒤에 제거
drop function if exists public.friendship_status_transition_ok(text, text);

-- 3. 스키마 복원
delete from public.friendship_score_history where action in ('draw_add', 'draw_edit');   -- 안전장치 통과(또는 강제) 시에만 도달
alter table public.friendship_score_history drop constraint if exists friendship_score_history_action_check;
alter table public.friendship_score_history add constraint friendship_score_history_action_check
  check (action in ('start', 'return', 'complete', 'amend', 'cancel', 'restore'));
alter table public.friendship_score_history drop column if exists detail;
alter table public.friendship_events drop constraint if exists friendship_events_starts_at_date_chk;
alter table public.friendship_events drop column if exists starts_at;

-- 4. EXECUTE 권한 = F1 과 같은 목록(복원 함수는 기존 권한이 유지되지만 재확인)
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

notify pgrst, 'reload schema';
commit;
-- ============================================================================
