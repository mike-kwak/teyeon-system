-- ============================================================================
-- add_friendship_f1_2_safety.sql   (FRIENDSHIP F1.2 — 행사 전 최종 DB 안전성 보완 · F1 + F1.1 위에 추가)
--
--   선행: add_friendship_platform.sql(F1) · add_friendship_f1_1_safety.sql(F1.1) 운영 적용 완료.
--         F1 · F1.1 파일은 수정하지 않는다. 새 테이블 · 새 컬럼 없음.
--
--   이 파일이 하는 일
--     H1 전체 대진 교체(friendship_replace_draw): 같은 라운드에 같은 선수(stable player id) 2경기 이상 → 거부
--        · 기준 = F1.1 friendship_save_waiting_match · F3 화면(nameMatch)과 같다: (행사 · 라운드 · 선수 id). 그룹 무관.
--        · 검사를 '기존 대진 삭제 전'에 한다 → 실패하면 기존 대진은 그대로(부분 삭제 없음).
--        · 같은 경기 안 중복 · 팀 형식도 삭제 전에 검사(테이블 CHECK 제약은 그대로 최종 방어).
--     H2 취소 경기 복원(friendship_set_match_cancelled, p_cancel=false):
--        · 행사 상태 draw · live 에서만(finished 에서 직접 복원 금지 → '종료 취소 → 진행 → 복원' 순서)
--        · 비활성 선수 · 경기 그룹과 다른 그룹 선수 · split 그룹 없음 · split live 그룹 코트 없음 · 같은 라운드 선수 중복 → 거부
--        · 검사는 모두 쓰기 전에 → 실패 시 경기 · 이력 · version · 행사 상태 그대로.
--        · 취소(p_cancel=true) 규칙은 F1 그대로.
--     H3 종료 취소(finished → live): F1 트리거 friendship_tg_event_guard 의 live 진입 조건 중
--        '대기 경기 ≥1' 을 최초 운영 시작(draw → live)에만 적용한다. 규칙 설정 · 활성 코트 · split 그룹 조건은 그대로.
--        · 권한(행사 admin 이상) · 한 단계 전환 · archived 직접 live 금지 · expected_version 은 F1.1 update_event 그대로.
--     H4 종료(finished) 행사에서 경기가 대기 · 진행 상태가 되는 쓰기 차단(새 트리거 · RPC 우회 쓰기 포함).
--     H5 권한별 행사 목록 RPC friendship_list_admin_events() — CEO/ADMIN 전체 · 행사 운영진은 자기 행사만.
--        반환: event_id · slug · title · status · event_date · starts_at · venue · ops_mode · my_role · staff_role · updated_at.
--        선수 · 운영진 · 이메일 · 메모(rules_text · banner) 없음. 운영진 아닌 회원 → forbidden. anon 실행권 없음.
--
--   방식
--     · RPC 2개(replace_draw · set_match_cancelled) · 트리거 함수 1개(tg_event_guard)는 같은 signature 로 교체한다.
--       F1 원본 정의는 rollback_friendship_f1_2_safety.sql 에 글자 그대로 들어 있다. ACL(실행 권한)은 교체 시 유지된다.
--     · 새 함수 2개: friendship_tg_match_finished_guard(트리거) · friendship_list_admin_events(RPC).
--     · 미확정 정책(승리 점수 · 동점 · 클럽 스코어 · 운영 방식 · 코트 · 인원)은 건드리지 않는다. 실제 행사 데이터를 만들지 않는다.
--
--   상태: 검토용 DRAFT. 운영 미적용. 승인 전 실행 금지. 재실행 안전(idempotent).
--   순서: verify_friendship_f1_2_preflight_READONLY.sql → 이 파일 → verify_friendship_f1_2_post_READONLY.sql
--         → verify_friendship_f1_2_permissions_ROLLBACK_ONLY.sql      롤백: rollback_friendship_f1_2_safety.sql
-- ============================================================================

begin;
set local lock_timeout = '5s';         -- 잠금을 5초 안에 못 얻으면 전체 롤백(운영 대기열을 붙잡지 않음)
set local statement_timeout = '60s';   -- 문장 하나가 60초를 넘으면 전체 롤백(정상 실행은 1초 안팎)

-- ─────────────────────────────────────────────────────────────────────────────
-- 0. 선행 확인 — F1 · F1.1 이 없으면 중단. 교체할 함수 signature 확인.
-- ─────────────────────────────────────────────────────────────────────────────
do $$
begin
  if to_regclass('public.friendship_events') is null or to_regclass('public.friendship_matches') is null
     or to_regclass('public.friendship_staff') is null
     or to_regprocedure('public.friendship_can_manage(uuid)') is null
     or to_regprocedure('public.friendship_is_full_admin()') is null
     or to_regprocedure('public.friendship_lock_event(uuid)') is null
     or to_regprocedure('public.friendship_status_allows(text,text)') is null then
    raise exception 'STOP F1.2: F1(add_friendship_platform.sql)이 적용되어 있지 않습니다.';
  end if;
  if to_regprocedure('public.friendship_save_waiting_match(uuid,uuid,smallint,integer,text,text,jsonb,jsonb,integer,text)') is null
     or to_regprocedure('public.friendship_status_transition_ok(text,text)') is null
     or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'friendship_events' and column_name = 'starts_at')
     or not exists (select 1 from pg_trigger where not tgisinternal and tgname = 'friendship_events_guard_v11') then
    raise exception 'STOP F1.2: F1.1(add_friendship_f1_1_safety.sql)이 적용되어 있지 않습니다.';
  end if;
  if to_regprocedure('public.friendship_replace_draw(uuid,jsonb)') is null
     or to_regprocedure('public.friendship_set_match_cancelled(uuid,boolean,text,integer)') is null
     or to_regprocedure('public.friendship_tg_event_guard()') is null
     or not exists (select 1 from pg_trigger where not tgisinternal and tgname = 'friendship_events_guard') then
    raise exception 'STOP F1.2: 교체할 함수 · 트리거의 signature 가 예상과 다릅니다(replace_draw · set_match_cancelled · tg_event_guard).';
  end if;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. H3 — 행사 설정 보호 트리거(F1 friendship_tg_event_guard 교체 · 같은 이름 · 같은 트리거에 연결된 그대로)
--    바뀐 곳: live 진입 조건의 '대기 경기 ≥1' 을 old.status <> 'finished'(= 최초 운영 시작)일 때만 본다.
--    나머지(운영 모드 · 규칙 잠금 · 클럽 스코어 · archived · 규칙/코트/split 조건 · version)는 F1 과 글자 그대로.
-- ─────────────────────────────────────────────────────────────────────────────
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
    -- F1.2(H3): 대기 경기 조건은 최초 운영 시작(draw → live)에만. 종료 취소(finished → live)는 대기 0 이어도 허용 —
    --           진행으로 돌아온 뒤 대기 경기 추가(save_waiting_match) · 취소 경기 복원으로 이어 간다.
    if old.status <> 'finished'
       and not exists (select 1 from public.friendship_matches m where m.event_id = old.id and m.status = 'waiting') then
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

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. H4 — 종료(finished) 행사에서 경기가 대기 · 진행 상태가 되는 쓰기 차단(새 트리거 · RPC 우회 쓰기 포함)
--    '종료인데 대기 경기가 있는' 중간 상태를 만들지 않는다. 종료 후 정정(complete → complete)은 막지 않는다.
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.friendship_tg_match_finished_guard()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if new.status in ('waiting', 'playing')
     and (tg_op = 'INSERT' or old.status is distinct from new.status)
     and exists (select 1 from public.friendship_events e where e.id = new.event_id and e.status = 'finished') then
    raise exception 'friendship: 종료된 행사에서는 경기를 대기 · 진행 상태로 바꿀 수 없습니다(먼저 종료 취소)' using errcode = '23514';
  end if;
  return new;
end $$;

drop trigger if exists friendship_matches_finished_guard on public.friendship_matches;
create trigger friendship_matches_finished_guard before insert or update on public.friendship_matches
  for each row execute function public.friendship_tg_match_finished_guard();

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. H1 — 전체 대진 교체(F1 friendship_replace_draw 교체 · 같은 signature)
--    삭제 전 검사(실패 시 아무것도 바뀌지 않음):
--      · 각 경기: round · seq 필수 · team1/team2 = 선수 id 2개씩 · 4명 서로 다름
--      · 같은 행사 · 같은 라운드에 같은 선수 id 2경기 이상 → player_round_conflict {round, seq(먼저 나온 경기), seq2, player_id}
--    그 밖(권한 · 상태 · 진행/완료 경기 잠금 · 삽입 · 비활성 선수 · 예외 처리)은 F1 과 같다.
--    입력 순서 · 경기 번호 · 라운드 · 그룹은 그대로 저장한다(정렬 · 재번호 없음).
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.friendship_replace_draw(p_event uuid, p_matches jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  r jsonb;
  n int := 0;
  i int := 0;
  v_ids uuid[];
  v_dup record;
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

  -- F1.2(H1) 삭제 전 검사 ① 형식 · 같은 경기 안 중복
  for r in select * from jsonb_array_elements(p_matches) loop
    i := i + 1;
    if jsonb_typeof(r) <> 'object' or (r->>'round') is null or (r->>'seq') is null
       or jsonb_typeof(r->'team1') is distinct from 'array' or jsonb_typeof(r->'team2') is distinct from 'array'
       or jsonb_array_length(r->'team1') <> 2 or jsonb_array_length(r->'team2') <> 2 then
      return jsonb_build_object('ok', false, 'reason', 'invalid_value', 'field', 'teams', 'row', i);
    end if;
    v_ids := array[(r->'team1'->>0)::uuid, (r->'team1'->>1)::uuid, (r->'team2'->>0)::uuid, (r->'team2'->>1)::uuid];
    if array_position(v_ids, null) is not null then
      return jsonb_build_object('ok', false, 'reason', 'invalid_value', 'field', 'teams', 'row', i);
    end if;
    if (select count(distinct x) from unnest(v_ids) x) <> 4 then
      return jsonb_build_object('ok', false, 'reason', 'invalid_match', 'row', i, 'seq', (r->>'seq')::int,
                                'detail', 'friendship: 한 경기에 같은 선수가 두 번 들어갔습니다');
    end if;
  end loop;

  -- F1.2(H1) 삭제 전 검사 ② 같은 라운드 같은 선수(stable player id · 행사 단위 · 그룹 무관 = save_waiting_match 와 같은 기준)
  select x.round, x.pid, min(x.ord) as first_ord, (array_agg(x.seq order by x.ord))[1] as seq1, (array_agg(x.seq order by x.ord))[2] as seq2
    into v_dup
    from (select (t.e->>'round')::int as round, (t.e->>'seq')::int as seq, t.ord, p.pid
            from jsonb_array_elements(p_matches) with ordinality as t(e, ord)
            cross join lateral (values ((t.e->'team1'->>0)::uuid), ((t.e->'team1'->>1)::uuid),
                                       ((t.e->'team2'->>0)::uuid), ((t.e->'team2'->>1)::uuid)) as p(pid)) x
   group by x.round, x.pid
  having count(*) > 1
   order by min(x.ord), x.pid
   limit 1;
  if found then
    return jsonb_build_object('ok', false, 'reason', 'player_round_conflict', 'round', v_dup.round, 'seq', v_dup.seq1,
                              'seq2', v_dup.seq2, 'player_ids', jsonb_build_array(v_dup.pid));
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

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. H2 — 대기 경기 취소 · 취소 경기 복원(F1 friendship_set_match_cancelled 교체 · 같은 signature)
--    취소(p_cancel=true): F1 그대로(행사 draw · live · finished · 대기 경기만).
--    복원(p_cancel=false): 행사 draw · live 에서만 + 쓰기 전 검사(save_waiting_match 와 같은 순서 · 같은 reason):
--      inactive_player → group_required(split) → group_mismatch → group_has_no_court(split live) → player_round_conflict
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.friendship_set_match_cancelled(p_match uuid, p_cancel boolean, p_reason text, p_expected_version integer)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  m public.friendship_matches%rowtype;
  e public.friendship_events%rowtype;
  v_event uuid;
  v_status text;
  v_ids uuid[];
  v_bad jsonb;
  v_seq integer;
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
  -- F1.2(H2): 복원은 draw · live 에서만(finished 는 '종료 취소 → 진행' 뒤에 복원)
  if p_cancel is not true and v_status not in ('draw', 'live') then
    return jsonb_build_object('ok', false, 'reason', 'event_status_not_allowed', 'status', v_status, 'op', 'restore');
  end if;
  if p_expected_version is distinct from m.version then return jsonb_build_object('ok', false, 'reason', 'stale', 'version', m.version); end if;
  if p_cancel and m.status <> 'waiting' then return jsonb_build_object('ok', false, 'reason', 'only_waiting_can_cancel'); end if;
  if not p_cancel and m.status <> 'cancelled' then return jsonb_build_object('ok', false, 'reason', 'not_cancelled'); end if;

  if not p_cancel then
    select * into e from public.friendship_events where id = v_event;
    v_ids := array[m.t1p1, m.t1p2, m.t2p1, m.t2p2];
    select jsonb_agg(p.id) into v_bad from public.friendship_players p where p.event_id = v_event and p.id = any(v_ids) and not p.active;
    if v_bad is not null then return jsonb_build_object('ok', false, 'reason', 'inactive_player', 'player_ids', v_bad); end if;
    if e.ops_mode = 'split' and m.group_label is null then return jsonb_build_object('ok', false, 'reason', 'group_required'); end if;
    if m.group_label is not null then
      select jsonb_agg(p.id) into v_bad from public.friendship_players p
       where p.event_id = v_event and p.id = any(v_ids) and p.group_label is not null and p.group_label <> m.group_label;
      if v_bad is not null then return jsonb_build_object('ok', false, 'reason', 'group_mismatch', 'group', m.group_label, 'player_ids', v_bad); end if;
    end if;
    if e.ops_mode = 'split' and e.status = 'live' and not exists (
         select 1 from public.friendship_courts k where k.event_id = v_event and k.active and k.group_label = m.group_label) then
      return jsonb_build_object('ok', false, 'reason', 'group_has_no_court', 'group', m.group_label);
    end if;
    select x.seq into v_seq from public.friendship_matches x
     where x.event_id = v_event and x.round = m.round and x.status <> 'cancelled' and x.id <> m.id
       and (x.t1p1 = any(v_ids) or x.t1p2 = any(v_ids) or x.t2p1 = any(v_ids) or x.t2p2 = any(v_ids))
     order by x.seq limit 1;
    if v_seq is not null then
      return jsonb_build_object('ok', false, 'reason', 'player_round_conflict', 'round', m.round, 'seq', v_seq);
    end if;
  end if;

  update public.friendship_matches set status = case when p_cancel then 'cancelled' else 'waiting' end, updated_by = auth.uid()
   where id = m.id;
  insert into public.friendship_score_history (event_id, match_id, action, old_status, new_status, reason, actor)
  values (m.event_id, m.id, case when p_cancel then 'cancel' else 'restore' end, m.status,
          case when p_cancel then 'cancelled' else 'waiting' end, nullif(btrim(coalesce(p_reason, '')), ''), auth.uid());
  return jsonb_build_object('ok', true, 'version', m.version + 1);
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. H5 — 권한별 행사 목록(새 RPC · 읽기 전용 · {ok, reason} 봉투)
--    CEO/ADMIN: 전체 행사(draft ~ archived) · my_role='admin'
--    행사 운영진(friendship_staff): 자기 행사만 · my_role = staff 역할
--    그 밖(운영진 지정이 하나도 없는 회원): forbidden.  anon: 실행권 없음(아래 grant).
--    최대 200건 · 정렬: 행사 날짜 최신 → 생성 최신.
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.friendship_list_admin_events()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_uid  text := auth.uid()::text;
  v_full boolean;
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  v_full := public.friendship_is_full_admin();
  if not v_full and not exists (select 1 from public.friendship_staff s where s.user_id::text = v_uid) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  return jsonb_build_object('ok', true, 'is_full_admin', v_full, 'events', coalesce((
    select jsonb_agg(jsonb_build_object(
             'event_id', x.id, 'slug', x.slug, 'title', x.title, 'status', x.status,
             'event_date', x.event_date, 'starts_at', x.starts_at, 'venue', x.venue, 'ops_mode', x.ops_mode,
             'my_role', case when v_full or x.staff_role = 'admin' then 'admin' else 'scorer' end,
             'staff_role', x.staff_role, 'updated_at', x.updated_at)
           order by x.event_date desc nulls last, x.created_at desc, x.slug)
      from (select e.id, e.slug, e.title, e.status, e.event_date, e.starts_at, e.venue, e.ops_mode, e.updated_at, e.created_at,
                   s.role as staff_role
              from public.friendship_events e
              left join public.friendship_staff s on s.event_id = e.id and s.user_id::text = v_uid
             where v_full or s.role is not null
             order by e.event_date desc nulls last, e.created_at desc, e.slug
             limit 200) x), '[]'::jsonb));
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 6. 함수 EXECUTE — 새 함수 2개만 정리(교체한 3개는 create or replace 로 기존 ACL 유지).
--    Supabase 기본 권한으로 새 함수에 붙는 public · anon · authenticated 실행권을 먼저 회수한다.
-- ─────────────────────────────────────────────────────────────────────────────
revoke all on function public.friendship_list_admin_events() from public, anon, authenticated;
revoke all on function public.friendship_tg_match_finished_guard() from public, anon, authenticated;
grant execute on function public.friendship_list_admin_events() to authenticated;
-- 교체한 RPC 2개의 실행권(F1 · F1.1 과 같게) — 재실행 안전을 위해 다시 명시
revoke all on function public.friendship_replace_draw(uuid, jsonb) from public, anon;
revoke all on function public.friendship_set_match_cancelled(uuid, boolean, text, integer) from public, anon;
grant execute on function public.friendship_replace_draw(uuid, jsonb) to authenticated;
grant execute on function public.friendship_set_match_cancelled(uuid, boolean, text, integer) to authenticated;
revoke all on function public.friendship_tg_event_guard() from public, anon, authenticated;

notify pgrst, 'reload schema';
commit;
-- ============================================================================
