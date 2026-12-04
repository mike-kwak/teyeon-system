-- ============================================================================
-- rollback_friendship_f1_2_safety.sql   (FRIENDSHIP F1.2 롤백 → F1.1 상태로 복귀)
--
--   add_friendship_f1_2_safety.sql 이 바꾼 것만 되돌린다. 테이블 · 데이터 · F1.1 함수 · 트리거는 그대로 둔다.
--     · 새 트리거 friendship_matches_finished_guard · 새 함수 friendship_tg_match_finished_guard 제거
--     · 새 RPC friendship_list_admin_events() 제거(이 함수를 호출하는 DB 객체는 없다 — 아래 0번에서 의존성 확인)
--     · 교체한 3개(friendship_tg_event_guard · friendship_set_match_cancelled · friendship_replace_draw)를
--       F1 원본 정의로 복원(아래 본문은 add_friendship_platform.sql 의 해당 구간을 글자 그대로 옮긴 것 · 줄 끝 CR 만 제거)
--     · 실행 권한(ACL)은 create or replace 로 유지된다. 마지막에 F1 · F1.1 과 같은 값으로 다시 명시한다.
--
--   데이터 충돌 검토(F1.2 에서만 허용된 데이터가 F1.1 규칙과 충돌하는가)
--     · F1.2 는 규칙을 '좁히기'만 했다(대진 · 복원 중복 거부 · 종료 행사 경기 대기/진행 금지).
--       유일하게 넓힌 것은 '대기 경기 0 인 종료 취소(finished → live)' 하나다. 그렇게 live 가 된 행사는
--       F1.1 규칙에서도 정상 상태(live 진입 조건은 '전환 순간'에만 검사)이므로 롤백 후에도 그대로 둔다.
--     · 따라서 롤백 때 지우거나 바꾸는 행사 · 경기 · 이력 데이터는 없다(안전장치: 0번에서 행 수 기록 · 롤백 뒤 비교).
--   다른 테이블(matches · kdk_* · hosted_tournament_* · teyeon_archive_v1 · members · profiles)은 건드리지 않는다.
--   상태: 검토용 DRAFT. 운영 롤백은 별도 승인 전 실행 금지. 재실행 안전.
-- ============================================================================

begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- 0. 선행 확인 — F1.1 이 없으면 중단(F1.2 만 되돌린다) · friendship_list_admin_events 를 참조하는 다른 DB 함수 · 뷰가 없는지 확인
do $$
begin
  if to_regprocedure('public.friendship_save_waiting_match(uuid,uuid,smallint,integer,text,text,jsonb,jsonb,integer,text)') is null
     or not exists (select 1 from pg_trigger where not tgisinternal and tgname = 'friendship_events_guard_v11') then
    raise exception 'STOP F1.2 rollback: F1.1 이 적용되어 있지 않습니다(이 파일은 F1.2 → F1.1 복귀 전용).';
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname <> 'friendship_list_admin_events'
                and p.prosrc like '%friendship_list_admin_events%')
     or exists (select 1 from pg_views where schemaname = 'public' and definition like '%friendship_list_admin_events%') then
    raise exception 'STOP F1.2 rollback: friendship_list_admin_events 를 참조하는 다른 함수 · 뷰가 있습니다. 먼저 확인하세요.';
  end if;
  perform set_config('friendship.f12_rollback_counts',
    (select count(*) from public.friendship_events) || '/' || (select count(*) from public.friendship_matches) || '/'
    || (select count(*) from public.friendship_score_history) || '/' || (select count(*) from public.friendship_staff), true);
end $$;

-- 1. 새 트리거 · 트리거 함수 · 새 RPC 제거
drop trigger if exists friendship_matches_finished_guard on public.friendship_matches;
drop function if exists public.friendship_tg_match_finished_guard();
drop function if exists public.friendship_list_admin_events();

-- 2. 교체한 3개 → F1 원본(add_friendship_platform.sql 원문 그대로)
create or replace function public.friendship_tg_event_guard()
returns trigger language plpgsql set search_path = public, pg_temp as $$
declare v_has_complete boolean;
begin
  if new.ops_mode is distinct from old.ops_mode and exists (
       select 1 from public.friendship_matches m where m.event_id = old.id and m.status = 'playing') then
    raise exception 'friendship: 진행 중 경기가 있어 운영 모드를 바꿀 수 없습니다' using errcode = '23514';
  end if;
  v_has_complete := exists (select 1 from public.friendship_matches m where m.event_id = old.id and m.status = 'complete');
  if v_has_complete and (new.win_score is distinct from old.win_score or new.tie_policy is distinct from old.tie_policy) then
    raise exception 'friendship: 완료 경기가 있어 승리 점수 · 동점 규칙을 바꿀 수 없습니다' using errcode = '23514';
  end if;
  if old.club_score_public and new.club_score_rule is distinct from old.club_score_rule then
    raise exception 'friendship: 클럽 스코어 공개 중에는 산식을 바꿀 수 없습니다(먼저 숨김)' using errcode = '23514';
  end if;
  if old.status = 'archived' and (to_jsonb(new) - 'status' - 'version' - 'updated_at') <> (to_jsonb(old) - 'status' - 'version' - 'updated_at') then
    raise exception 'friendship: 보관(archived)된 행사는 수정할 수 없습니다' using errcode = '23514';
  end if;
  if new.status = 'live' and old.status <> 'live' then
    if new.win_score is null or new.tie_policy is null then
      raise exception 'friendship: 승리 점수 · 동점 규칙이 정해지지 않아 경기를 시작할 수 없습니다' using errcode = '23514';
    end if;
    if not exists (select 1 from public.friendship_courts k where k.event_id = old.id and k.active) then
      raise exception 'friendship: 활성 코트가 없어 live 로 바꿀 수 없습니다' using errcode = '23514';
    end if;
    if not exists (select 1 from public.friendship_matches m where m.event_id = old.id and m.status = 'waiting') then
      raise exception 'friendship: 대기 경기가 없어 live 로 바꿀 수 없습니다' using errcode = '23514';
    end if;
    if new.ops_mode = 'split' and (
         exists (select 1 from public.friendship_matches m where m.event_id = old.id and m.status <> 'cancelled' and m.group_label is null)
         or exists (select 1 from (select distinct m.group_label g from public.friendship_matches m
                                    where m.event_id = old.id and m.status <> 'cancelled' and m.group_label is not null) x
                     where not exists (select 1 from public.friendship_courts k
                                        where k.event_id = old.id and k.active and k.group_label = x.g))) then
      raise exception 'friendship: split 모드 — 그룹 없는 경기 또는 코트가 없는 그룹이 있습니다' using errcode = '23514';
    end if;
  end if;
  new.version := old.version + 1;
  new.updated_at := now();
  return new;
end $$;

create or replace function public.friendship_set_match_cancelled(p_match uuid, p_cancel boolean, p_reason text, p_expected_version integer)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  m public.friendship_matches%rowtype;
  v_event uuid;
  v_status text;
begin
  select event_id into v_event from public.friendship_matches where id = p_match;
  if v_event is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if not public.friendship_can_manage(v_event) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  perform public.friendship_lock_event(v_event);                     -- 잠금 순서 ① advisory
  select * into m from public.friendship_matches where id = p_match for update;   -- ② 경기 행
  select status into v_status from public.friendship_events where id = v_event;
  if not public.friendship_status_allows(v_status, 'amend') then
    return jsonb_build_object('ok', false, 'reason', 'event_status_not_allowed', 'status', v_status);
  end if;
  if p_expected_version is distinct from m.version then return jsonb_build_object('ok', false, 'reason', 'stale', 'version', m.version); end if;
  if p_cancel and m.status <> 'waiting' then return jsonb_build_object('ok', false, 'reason', 'only_waiting_can_cancel'); end if;
  if not p_cancel and m.status <> 'cancelled' then return jsonb_build_object('ok', false, 'reason', 'not_cancelled'); end if;
  update public.friendship_matches set status = case when p_cancel then 'cancelled' else 'waiting' end, updated_by = auth.uid()
   where id = m.id;
  insert into public.friendship_score_history (event_id, match_id, action, old_status, new_status, reason, actor)
  values (m.event_id, m.id, case when p_cancel then 'cancel' else 'restore' end, m.status,
          case when p_cancel then 'cancelled' else 'waiting' end, nullif(btrim(coalesce(p_reason, '')), ''), auth.uid());
  return jsonb_build_object('ok', true, 'version', m.version + 1);
end $$;

create or replace function public.friendship_replace_draw(p_event uuid, p_matches jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  r jsonb;
  n int := 0;
begin
  if not public.friendship_can_manage(p_event) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if jsonb_typeof(p_matches) <> 'array' or jsonb_array_length(p_matches) = 0 or jsonb_array_length(p_matches) > 500 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_payload');
  end if;
  perform public.friendship_lock_event(p_event);
  if not public.friendship_status_allows((select status from public.friendship_events where id = p_event), 'draw') then
    return jsonb_build_object('ok', false, 'reason', 'event_status_not_allowed');
  end if;
  if exists (select 1 from public.friendship_matches where event_id = p_event and status in ('playing', 'complete')) then
    return jsonb_build_object('ok', false, 'reason', 'draw_locked_has_progress');
  end if;
  delete from public.friendship_matches where event_id = p_event;
  for r in select * from jsonb_array_elements(p_matches) loop
    insert into public.friendship_matches (event_id, round, seq, group_label, kind, t1p1, t1p2, t2p1, t2p2)
    values (p_event, (r->>'round')::smallint, (r->>'seq')::int, nullif(r->>'group', ''), coalesce(r->>'kind', 'mixed'),
            (r->'team1'->>0)::uuid, (r->'team1'->>1)::uuid, (r->'team2'->>0)::uuid, (r->'team2'->>1)::uuid);
    n := n + 1;
  end loop;
  -- 비활성 선수 포함 금지
  if exists (select 1 from public.friendship_matches m join public.friendship_players p
               on p.id in (m.t1p1, m.t1p2, m.t2p1, m.t2p2)
              where m.event_id = p_event and not p.active) then
    raise exception 'friendship: 비활성 선수가 대진에 포함됨' using errcode = '23514';
  end if;
  return jsonb_build_object('ok', true, 'matches', n);
exception
  when foreign_key_violation then return jsonb_build_object('ok', false, 'reason', 'unknown_player_or_cross_event', 'detail', sqlerrm);
  when check_violation then return jsonb_build_object('ok', false, 'reason', 'invalid_match', 'detail', sqlerrm);
  when unique_violation then return jsonb_build_object('ok', false, 'reason', 'duplicate_seq', 'detail', sqlerrm);
  when invalid_text_representation or not_null_violation or numeric_value_out_of_range then
    return jsonb_build_object('ok', false, 'reason', 'invalid_value', 'detail', sqlerrm);
end $$;

-- 3. 실행 권한 — F1 · F1.1 과 같게(트리거 함수는 실행권 없음)
revoke all on function public.friendship_replace_draw(uuid, jsonb) from public, anon;
revoke all on function public.friendship_set_match_cancelled(uuid, boolean, text, integer) from public, anon;
grant execute on function public.friendship_replace_draw(uuid, jsonb) to authenticated;
grant execute on function public.friendship_set_match_cancelled(uuid, boolean, text, integer) to authenticated;
revoke all on function public.friendship_tg_event_guard() from public, anon, authenticated;

-- 4. 데이터 불변 확인(롤백은 함수만 바꾼다)
do $$
begin
  if current_setting('friendship.f12_rollback_counts', true) is distinct from
     ((select count(*) from public.friendship_events) || '/' || (select count(*) from public.friendship_matches) || '/'
      || (select count(*) from public.friendship_score_history) || '/' || (select count(*) from public.friendship_staff)) then
    raise exception 'STOP F1.2 rollback: friendship 행 수가 바뀌었습니다(예상 밖). 전체 롤백합니다.';
  end if;
end $$;

notify pgrst, 'reload schema';
commit;
-- ============================================================================
