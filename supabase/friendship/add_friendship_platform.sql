-- ============================================================================
-- add_friendship_platform.sql   (FRIENDSHIP-002 — 교류전 전용 데이터 · RPC)
--
--   TEYEON × MINAMZ FRIENDSHIP MATCH 등 '클럽 교류전' 전용 스키마.
--   · 기존 KDK(matches · kdk_*) · TEYEON OPEN(hosted_tournament_*) · 공식 Ranking/Archive(teyeon_archive_v1) ·
--     Finance 테이블을 읽거나 쓰지 않는다. 공식 집계는 archive_type='kdk' AND is_official 기준이라 자동 제외된다.
--   · 모든 테이블 RLS ON. anon/authenticated 의 직접 테이블 권한은 전부 회수(TRUNCATE 포함).
--     읽기 = 공개 RPC(SECURITY DEFINER) · 쓰기 = 운영 RPC(SECURITY DEFINER + 권한 검사)만.
--     예외: friendship_event_ticks — 점수 없는 Realtime 신호(event_id · version · updated_at)만 SELECT 허용.
--   · 미확정 정책은 하드코딩하지 않는다: 승리 점수 · 동점 처리 · 클럽 스코어 산식 · 운영 모드는 행사 설정값(NULL=미정).
--
--   상태: 검토용 DRAFT. 운영 미적용. 승인 전 실행 금지. 재실행 안전(idempotent).
--   롤백: rollback_friendship_platform.sql · 검증: verify_friendship_platform_{pre,post}_READONLY.sql
--   선행 의존: public.profiles(id uuid, role text) · public.members(id uuid) · auth.uid() · pgcrypto(gen_random_uuid)
-- ============================================================================

begin;
set local lock_timeout = '5s';

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. 테이블
-- ─────────────────────────────────────────────────────────────────────────────

-- 1-1 행사
create table if not exists public.friendship_events (
  id                uuid primary key default gen_random_uuid(),
  slug              text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) between 3 and 60),
  title             text not null check (length(btrim(title)) between 1 and 120),
  status            text not null default 'draft'
                      check (status in ('draft', 'roster', 'draw', 'live', 'finished', 'archived')),
  event_date        date,
  venue             text check (venue is null or length(venue) <= 200),
  -- 운영 모드: unified(통합 대기열) / split(그룹별 독립 코트·대기열). NULL 아님 — 기본 unified.
  ops_mode          text not null default 'unified' check (ops_mode in ('unified', 'split')),
  -- 미확정 정책(NULL = 미정)
  win_score         smallint check (win_score is null or win_score between 1 and 99),
  tie_policy        text check (tie_policy is null or tie_policy in ('reject', 'exclude')),
  club_score_rule   text check (club_score_rule is null or club_score_rule in ('club_battle_only', 'per_player_team_games')),
  club_score_public boolean not null default false,
  rules_text        text check (rules_text is null or length(rules_text) <= 4000),
  -- 메인 배너
  banner_enabled    boolean not null default false,
  banner_text       text check (banner_text is null or length(banner_text) <= 120),
  banner_starts_at  timestamptz,
  banner_ends_at    timestamptz,
  version           integer not null default 1,
  created_by        uuid,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  check (banner_ends_at is null or banner_starts_at is null or banner_ends_at > banner_starts_at)
);

-- 1-2 참가 클럽(행사당 보통 2개)
create table if not exists public.friendship_clubs (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references public.friendship_events(id) on delete cascade,
  code        text not null check (code ~ '^[A-Z0-9_]{2,20}$'),
  name        text not null check (length(btrim(name)) between 1 and 60),
  short_name  text check (short_name is null or length(short_name) <= 20),
  color       text not null default '#1F5FB5' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  logo_url    text check (logo_url is null or (length(logo_url) <= 500 and logo_url ~ '^(/|https://)')),
  sort        smallint not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (event_id, code),
  unique (event_id, id)            -- 복합 FK 대상(행사 간 참조 차단)
);

-- 1-3 참가 선수(고정 player id). 출생연도·연락처 등 개인정보 컬럼 없음.
create table if not exists public.friendship_players (
  id               uuid primary key default gen_random_uuid(),
  event_id         uuid not null references public.friendship_events(id) on delete cascade,
  club_id          uuid not null,
  display_name     text not null check (length(btrim(display_name)) between 1 and 30),
  normalized_name  text generated always as (lower(regexp_replace(btrim(display_name), '\s+', '', 'g'))) stored,
  member_id        uuid references public.members(id) on delete set null,   -- TEYEON 회원 연결(외부 선수는 NULL)
  star_level       smallint not null default 0 check (star_level between 0 and 2),  -- 0 일반 · 1 입상 · 2 오픈부/우승
  group_label      text check (group_label is null or group_label ~ '^[A-Z]$'),
  active           boolean not null default true,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (event_id, normalized_name),   -- 동명이인은 표시 이름을 구분해 등록(관리자 확인 필수)
  unique (event_id, id),
  foreign key (event_id, club_id) references public.friendship_clubs(event_id, id)
);
create unique index if not exists friendship_players_event_member_uniq
  on public.friendship_players (event_id, member_id) where member_id is not null;

-- 1-4 코트(실제 코트 번호 유지 · split 모드의 그룹 배정)
create table if not exists public.friendship_courts (
  event_id     uuid not null references public.friendship_events(id) on delete cascade,
  court_no     smallint not null check (court_no between 1 and 20),
  group_label  text check (group_label is null or group_label ~ '^[A-Z]$'),   -- NULL = 그룹 공용(unified)
  active       boolean not null default true,
  updated_at   timestamptz not null default now(),
  primary key (event_id, court_no)
);

-- 1-5 경기
create table if not exists public.friendship_matches (
  id            uuid primary key default gen_random_uuid(),
  event_id      uuid not null references public.friendship_events(id) on delete cascade,
  round         smallint not null check (round between 1 and 99),
  seq           integer not null check (seq between 1 and 9999),
  group_label   text check (group_label is null or group_label ~ '^[A-Z]$'),
  kind          text not null default 'mixed' check (kind in ('mixed', 'club_battle')),
  status        text not null default 'waiting' check (status in ('waiting', 'playing', 'complete', 'cancelled')),
  court_no      smallint,
  t1p1 uuid not null, t1p2 uuid not null, t2p1 uuid not null, t2p2 uuid not null,
  score1        smallint check (score1 is null or score1 between 0 and 99),
  score2        smallint check (score2 is null or score2 between 0 and 99),
  started_at    timestamptz,
  completed_at  timestamptz,
  version       integer not null default 1,
  updated_by    uuid,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (event_id, seq),
  -- 같은 경기 안 선수 중복 금지
  check (t1p1 <> t1p2 and t1p1 <> t2p1 and t1p1 <> t2p2 and t1p2 <> t2p1 and t1p2 <> t2p2 and t2p1 <> t2p2),
  -- 상태별 불변식
  check (status <> 'playing'  or (court_no is not null and started_at is not null)),
  check (status <> 'waiting'  or (court_no is null and score1 is null and score2 is null)),
  check (status <> 'complete' or (score1 is not null and score2 is not null and completed_at is not null)),
  -- 행사 간 참조 차단(선수 · 코트가 같은 행사 소속)
  foreign key (event_id, t1p1) references public.friendship_players(event_id, id),
  foreign key (event_id, t1p2) references public.friendship_players(event_id, id),
  foreign key (event_id, t2p1) references public.friendship_players(event_id, id),
  foreign key (event_id, t2p2) references public.friendship_players(event_id, id),
  foreign key (event_id, court_no) references public.friendship_courts(event_id, court_no)
);
-- 같은 코트에 진행 중 경기 2개 금지(DB 최종 방어)
create unique index if not exists friendship_matches_playing_court_uniq
  on public.friendship_matches (event_id, court_no) where status = 'playing';
create index if not exists friendship_matches_event_status_idx on public.friendship_matches (event_id, status);
create index if not exists friendship_matches_event_group_idx on public.friendship_matches (event_id, group_label, round, seq);

-- 1-6 점수 · 상태 변경 감사 기록
create table if not exists public.friendship_score_history (
  id          bigint generated always as identity primary key,
  event_id    uuid not null references public.friendship_events(id) on delete cascade,
  match_id    uuid not null references public.friendship_matches(id) on delete cascade,
  action      text not null check (action in ('start', 'return', 'complete', 'amend', 'cancel', 'restore')),
  old_status  text, new_status text,
  old_score1  smallint, old_score2 smallint, new_score1 smallint, new_score2 smallint,
  court_no    smallint,
  reason      text check (reason is null or length(reason) <= 300),
  actor       uuid,
  at          timestamptz not null default now()
);
create index if not exists friendship_score_history_match_idx on public.friendship_score_history (match_id, at);

-- 1-7 행사별 운영진(admin: 행사 관리 / scorer: 경기 투입·점수)
create table if not exists public.friendship_staff (
  event_id    uuid not null references public.friendship_events(id) on delete cascade,
  user_id     uuid not null,
  role        text not null check (role in ('admin', 'scorer')),
  granted_by  uuid,
  granted_at  timestamptz not null default now(),
  primary key (event_id, user_id)
);

-- 1-8 Realtime 신호(점수 없음)
create table if not exists public.friendship_event_ticks (
  event_id    uuid primary key references public.friendship_events(id) on delete cascade,
  version     bigint not null default 1,
  updated_at  timestamptz not null default now()
);

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. 권한 판정 함수
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.friendship_is_full_admin()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and exists (
    select 1 from public.profiles p
     where p.id::text = auth.uid()::text and upper(btrim(coalesce(p.role::text, ''))) in ('CEO', 'ADMIN'));
$$;

create or replace function public.friendship_can_manage(p_event uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and (
    public.friendship_is_full_admin()
    or exists (select 1 from public.friendship_staff s
                where s.event_id = p_event and s.user_id::text = auth.uid()::text and s.role = 'admin'));
$$;

create or replace function public.friendship_can_score(p_event uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and (
    public.friendship_can_manage(p_event)
    or exists (select 1 from public.friendship_staff s
                where s.event_id = p_event and s.user_id::text = auth.uid()::text and s.role = 'scorer'));
$$;

-- 행사 단위 직렬화 잠금 — 모든 쓰기 RPC 가 '가장 먼저' 잡는다(잠금 순서: advisory → 행사 행 → 경기 행).
--   같은 순서를 지켜 RPC 간 교착(deadlock)을 막는다. 트리거도 같은 키를 다시 잡지만 같은 트랜잭션이라 재진입된다.
create or replace function public.friendship_lock_event(p_event uuid)
returns void language sql volatile security definer set search_path = public, pg_temp as $$
  select pg_advisory_xact_lock(hashtextextended('friendship:' || p_event::text, 0));
$$;

-- 행사 상태별 허용 범위(단일 정의)
--   setup  : 클럽 · 코트 · 선수 · 행사 설정      — draft/roster/draw/live (finished · archived 불가)
--   draw   : 대진 교체                          — draft/roster/draw 만
--   play   : 투입 · 복귀 · 완료                  — live 만
--   amend  : 점수 정정 · 경기 취소/복원           — draw/live/finished (archived 불가)
create or replace function public.friendship_status_allows(p_status text, p_op text)
returns boolean language sql immutable set search_path = public, pg_temp as $$
  select case p_op
    when 'setup' then p_status in ('draft', 'roster', 'draw', 'live')
    when 'draw'  then p_status in ('draft', 'roster', 'draw')
    when 'play'  then p_status = 'live'
    when 'amend' then p_status in ('draw', 'live', 'finished')
    else false end;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. 트리거: updated_at · version · 경기 무결성 · Realtime 신호
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.friendship_tg_touch()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  new.updated_at := now();
  return new;
end $$;

create or replace function public.friendship_bump_tick(p_event uuid)
returns void language sql security definer set search_path = public, pg_temp as $$
  insert into public.friendship_event_ticks as t (event_id, version, updated_at)
  values (p_event, 1, now())
  on conflict (event_id) do update set version = t.version + 1, updated_at = now();
$$;

create or replace function public.friendship_tg_tick()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_event uuid;
begin
  if tg_table_name = 'friendship_events' then
    v_event := case when tg_op = 'DELETE' then null else new.id end;
  else
    v_event := case when tg_op = 'DELETE' then old.event_id else new.event_id end;
  end if;
  if v_event is not null and exists (select 1 from public.friendship_events where id = v_event) then
    perform public.friendship_bump_tick(v_event);
  end if;
  return null;
end $$;

-- 경기 무결성(RPC 를 우회한 쓰기에도 적용되는 최종 방어)
create or replace function public.friendship_tg_match_guard()
returns trigger language plpgsql set search_path = public, pg_temp as $$
declare
  v_mode   text;
  v_court  record;
  v_busy   integer;
  v_pgroup integer;
begin
  if tg_op = 'UPDATE' then
    new.version := old.version + 1;
    new.updated_at := now();
    if new.event_id <> old.event_id then
      raise exception 'friendship: event_id 변경 금지' using errcode = '23514';
    end if;
  end if;

  -- 선수 그룹 일치: 경기에 group_label 이 있으면 4명 모두 같은 그룹(선수 그룹 미지정은 허용)
  if new.group_label is not null then
    select count(*) into v_pgroup from public.friendship_players p
     where p.event_id = new.event_id and p.id in (new.t1p1, new.t1p2, new.t2p1, new.t2p2)
       and p.group_label is not null and p.group_label <> new.group_label;
    if v_pgroup > 0 then
      raise exception 'friendship: 경기 그룹(%)과 다른 그룹 선수 포함', new.group_label using errcode = '23514';
    end if;
  end if;

  if new.status = 'playing' and (tg_op = 'INSERT' or old.status <> 'playing' or old.court_no is distinct from new.court_no) then
    -- 행사 단위 직렬화: 동시 투입 경쟁 제거
    perform pg_advisory_xact_lock(hashtextextended('friendship:' || new.event_id::text, 0));
    select ops_mode into v_mode from public.friendship_events where id = new.event_id;
    select * into v_court from public.friendship_courts where event_id = new.event_id and court_no = new.court_no;
    if not found or not v_court.active then
      raise exception 'friendship: 사용할 수 없는 코트 %', new.court_no using errcode = '23514';
    end if;
    if v_mode = 'split' and (new.group_label is null or v_court.group_label is distinct from new.group_label) then
      raise exception 'friendship: split 모드 — % 조 경기는 % 조 코트에서만', new.group_label, new.group_label using errcode = '23514';
    end if;
    -- 같은 선수 동시 경기 금지
    select count(*) into v_busy from public.friendship_matches m
     where m.event_id = new.event_id and m.status = 'playing' and m.id <> new.id
       and (m.t1p1 in (new.t1p1, new.t1p2, new.t2p1, new.t2p2) or m.t1p2 in (new.t1p1, new.t1p2, new.t2p1, new.t2p2)
         or m.t2p1 in (new.t1p1, new.t1p2, new.t2p1, new.t2p2) or m.t2p2 in (new.t1p1, new.t1p2, new.t2p1, new.t2p2));
    if v_busy > 0 then
      raise exception 'friendship: 이미 경기 중인 선수 포함' using errcode = '23505';
    end if;
  end if;
  return new;
end $$;

-- 코트 그룹 변경 · 비활성화 보호: 진행 중 경기가 있는 코트는 변경 금지
create or replace function public.friendship_tg_court_guard()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if tg_op in ('UPDATE', 'DELETE') and exists (
       select 1 from public.friendship_matches m
        where m.event_id = old.event_id and m.court_no = old.court_no and m.status = 'playing')
     and (tg_op = 'DELETE' or new.group_label is distinct from old.group_label or new.active is distinct from old.active) then
    raise exception 'friendship: 진행 중 경기가 있는 코트(%)는 변경할 수 없습니다', old.court_no using errcode = '23514';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  new.updated_at := now();
  return new;
end $$;

-- 행사 설정 보호 · version 증가
--   ① 진행 중 경기가 있으면 ops_mode 변경 금지
--   ② 완료 경기가 1건이라도 있으면 win_score · tie_policy 변경 금지(과거 결과와 규칙 불일치 방지)
--   ③ 클럽 스코어가 이미 공개(old.club_score_public)된 상태에서는 club_score_rule 변경 금지(공개 합계 급변 방지)
--   ④ live 진입 조건: win_score · tie_policy 설정 · 활성 코트 ≥1 · waiting 경기 ≥1 ·
--      split 이면 모든 경기에 그룹 + 경기 그룹마다 그 그룹 활성 코트 ≥1
--   ⑤ archived 는 종단 상태 — status 외 변경 금지(status 변경 권한은 RPC 가 CEO/ADMIN 으로 제한)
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

-- 선수 보호(집계 오염 방지)
--   · 진행 중 경기 선수: 그룹 변경 금지
--   · 진행 중 · 완료 경기에 나온 선수: 클럽 변경 · 그룹 변경 · 비활성화 금지(개인/그룹 순위 · 클럽 스코어가 소급 변동되므로)
--   · 표시 이름 · 별 등급 · 회원 연결은 언제든 수정 가능(집계 키가 아님)
create or replace function public.friendship_tg_player_guard()
returns trigger language plpgsql set search_path = public, pg_temp as $$
declare v_used boolean;
begin
  if new.club_id is distinct from old.club_id or new.group_label is distinct from old.group_label
     or (old.active and not new.active) then
    v_used := exists (select 1 from public.friendship_matches m
                       where m.event_id = old.event_id and m.status in ('playing', 'complete')
                         and old.id in (m.t1p1, m.t1p2, m.t2p1, m.t2p2));
    if v_used then
      raise exception 'friendship: 경기에 참여한 선수의 소속 · 그룹 · 활성 상태는 바꿀 수 없습니다' using errcode = '23514';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists friendship_events_guard on public.friendship_events;
create trigger friendship_events_guard before update on public.friendship_events
  for each row execute function public.friendship_tg_event_guard();
drop trigger if exists friendship_clubs_touch on public.friendship_clubs;
create trigger friendship_clubs_touch before update on public.friendship_clubs
  for each row execute function public.friendship_tg_touch();
drop trigger if exists friendship_players_guard on public.friendship_players;
create trigger friendship_players_guard before update on public.friendship_players
  for each row execute function public.friendship_tg_player_guard();
drop trigger if exists friendship_courts_guard on public.friendship_courts;
create trigger friendship_courts_guard before update or delete on public.friendship_courts
  for each row execute function public.friendship_tg_court_guard();
drop trigger if exists friendship_matches_guard on public.friendship_matches;
create trigger friendship_matches_guard before insert or update on public.friendship_matches
  for each row execute function public.friendship_tg_match_guard();

drop trigger if exists friendship_events_tick on public.friendship_events;
create trigger friendship_events_tick after insert or update on public.friendship_events
  for each row execute function public.friendship_tg_tick();
drop trigger if exists friendship_clubs_tick on public.friendship_clubs;
create trigger friendship_clubs_tick after insert or update or delete on public.friendship_clubs
  for each row execute function public.friendship_tg_tick();
drop trigger if exists friendship_players_tick on public.friendship_players;
create trigger friendship_players_tick after insert or update or delete on public.friendship_players
  for each row execute function public.friendship_tg_tick();
drop trigger if exists friendship_courts_tick on public.friendship_courts;
create trigger friendship_courts_tick after insert or update or delete on public.friendship_courts
  for each row execute function public.friendship_tg_tick();
drop trigger if exists friendship_matches_tick on public.friendship_matches;
create trigger friendship_matches_tick after insert or update or delete on public.friendship_matches
  for each row execute function public.friendship_tg_tick();

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. 계산 함수(내부) — 개인 순위 · 클럽 스코어
-- ─────────────────────────────────────────────────────────────────────────────
-- 개인 순위: 승수 ↓ → 득실 ↓ → 이름 ↑(COLLATE "C" = 가나다) → id ↑. p_group NULL = 전체 통합.
--   동점 경기: tie_policy='exclude' 로 저장된 동점은 순위 집계에서 제외(KDK aggregate 와 같은 규칙).
create or replace function public.friendship_ranking(p_event uuid, p_group text default null)
returns table (player_id uuid, display_name text, club_code text, star_level smallint, group_label text,
               games integer, wins integer, losses integer, points_for integer, points_against integer, diff integer, rank integer)
language sql stable security definer set search_path = public, pg_temp as $$
  with done as (
    select m.* from public.friendship_matches m
     where m.event_id = p_event and m.status = 'complete' and m.score1 <> m.score2
  ),
  slots as (
    select t1p1 as pid, score1 as pf, score2 as pa from done union all
    select t1p2, score1, score2 from done union all
    select t2p1, score2, score1 from done union all
    select t2p2, score2, score1 from done
  ),
  agg as (
    select pid, count(*)::int as games,
           count(*) filter (where pf > pa)::int as wins,
           count(*) filter (where pf < pa)::int as losses,
           coalesce(sum(pf), 0)::int as pf, coalesce(sum(pa), 0)::int as pa
      from slots group by pid
  )
  select p.id, p.display_name, c.code, p.star_level, p.group_label,
         coalesce(a.games, 0), coalesce(a.wins, 0), coalesce(a.losses, 0), coalesce(a.pf, 0), coalesce(a.pa, 0),
         coalesce(a.pf, 0) - coalesce(a.pa, 0),
         (row_number() over (order by coalesce(a.wins, 0) desc, coalesce(a.pf, 0) - coalesce(a.pa, 0) desc,
                                      p.display_name collate "C" asc, p.id asc))::int
    from public.friendship_players p
    join public.friendship_clubs c on c.id = p.club_id
    left join agg a on a.pid = p.id
   where p.event_id = p_event and p.active
     and (p_group is null or p.group_label = p_group);
$$;

-- 클럽 스코어(규칙 미정이면 빈 결과). 반환 = 클럽별 누적 게임 수.
--   club_battle_only      : kind='club_battle' 경기만. 각 팀 게임 수를 그 팀 선수의 클럽에 귀속(팀 내 클럽이 섞이면 제외).
--   per_player_team_games : 모든 완료 경기. 선수 1명당 자기 팀 게임 수를 그 선수 클럽에 귀속(혼합 팀은 양 클럽 모두 가산).
create or replace function public.friendship_club_scores(p_event uuid)
returns table (club_code text, club_name text, games integer, matches integer)
language sql stable security definer set search_path = public, pg_temp as $$
  with ev as (select club_score_rule as rule from public.friendship_events where id = p_event),
  done as (
    select m.* from public.friendship_matches m
     where m.event_id = p_event and m.status = 'complete'
  ),
  battle as (   -- 팀 단위(클럽 단일 팀만)
    select c1.id as club_id, d.score1 as g from done d
      join public.friendship_players a on a.id = d.t1p1 join public.friendship_players b on b.id = d.t1p2
      join public.friendship_clubs c1 on c1.id = a.club_id
     where d.kind = 'club_battle' and a.club_id = b.club_id
    union all
    select c2.id, d.score2 from done d
      join public.friendship_players a on a.id = d.t2p1 join public.friendship_players b on b.id = d.t2p2
      join public.friendship_clubs c2 on c2.id = a.club_id
     where d.kind = 'club_battle' and a.club_id = b.club_id
  ),
  perplayer as (
    select p.club_id, s.g from (
      select t1p1 as pid, score1 as g from done union all select t1p2, score1 from done union all
      select t2p1, score2 from done union all select t2p2, score2 from done) s
    join public.friendship_players p on p.id = s.pid
  ),
  pick as (
    select club_id, g from battle where (select rule from ev) = 'club_battle_only'
    union all
    select club_id, g from perplayer where (select rule from ev) = 'per_player_team_games'
  )
  select c.code, c.name, coalesce(sum(k.g), 0)::int, count(k.g)::int
    from public.friendship_clubs c
    left join pick k on k.club_id = c.id
   where c.event_id = p_event and (select rule from ev) is not null
   group by c.id, c.code, c.name, c.sort
   order by c.sort, c.code;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. 공개 RPC(anon · authenticated)
-- ─────────────────────────────────────────────────────────────────────────────
-- 행사 공개 payload. draft 행사는 비공개. member_id · created_by · staff 등 내부 정보 미포함.
-- 클럽 스코어: club_score_public=true AND 산식 설정 시에만 'club_scores' 키 포함(숨김이면 키 자체 없음).
--   ⚠ 개별 경기 점수와 선수 소속이 공개되므로 합계는 역산 가능하다(설계 문서 참조).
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

-- 메인 배너용 — 노출 중인 행사만(최소 필드)
create or replace function public.get_friendship_banners()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'slug', e.slug, 'title', e.title, 'status', e.status, 'event_date', e.event_date, 'text', e.banner_text,
           'clubs', (select coalesce(jsonb_agg(jsonb_build_object('code', c.code, 'name', c.name, 'color', c.color, 'logo_url', c.logo_url)
                                     order by c.sort, c.code), '[]'::jsonb)
                       from public.friendship_clubs c where c.event_id = e.id))
           order by e.event_date nulls last, e.created_at), '[]'::jsonb)
    from public.friendship_events e
   where e.banner_enabled and e.status not in ('draft', 'archived')
     and (e.banner_starts_at is null or e.banner_starts_at <= now())
     and (e.banner_ends_at is null or e.banner_ends_at > now());
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 6. 운영 RPC — 경기 진행(scorer 이상). 반환: jsonb {ok, reason, ...}
-- ─────────────────────────────────────────────────────────────────────────────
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

create or replace function public.friendship_return_match(p_match uuid, p_expected_version integer)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  m public.friendship_matches%rowtype;
  v_event uuid;
  v_status text;
begin
  select event_id into v_event from public.friendship_matches where id = p_match;
  if v_event is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if not public.friendship_can_score(v_event) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  perform public.friendship_lock_event(v_event);                     -- 잠금 순서 ① advisory
  select * into m from public.friendship_matches where id = p_match for update;   -- ② 경기 행
  select status into v_status from public.friendship_events where id = v_event;
  if not public.friendship_status_allows(v_status, 'play') then
    return jsonb_build_object('ok', false, 'reason', 'event_status_not_allowed', 'status', v_status);
  end if;
  if p_expected_version is distinct from m.version then return jsonb_build_object('ok', false, 'reason', 'stale', 'version', m.version); end if;
  if m.status <> 'playing' then return jsonb_build_object('ok', false, 'reason', 'not_playing'); end if;
  update public.friendship_matches
     set status = 'waiting', court_no = null, started_at = null, updated_by = auth.uid()
   where id = m.id;
  insert into public.friendship_score_history (event_id, match_id, action, old_status, new_status, court_no, actor)
  values (m.event_id, m.id, 'return', 'playing', 'waiting', m.court_no, auth.uid());
  return jsonb_build_object('ok', true, 'version', m.version + 1);
end $$;

create or replace function public.friendship_complete_match(p_match uuid, p_score1 smallint, p_score2 smallint, p_expected_version integer)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  m public.friendship_matches%rowtype;
  v_event uuid;
  v_status text;
  e public.friendship_events%rowtype;
begin
  select event_id into v_event from public.friendship_matches where id = p_match;
  if v_event is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if not public.friendship_can_score(v_event) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  perform public.friendship_lock_event(v_event);                     -- 잠금 순서 ① advisory
  select * into m from public.friendship_matches where id = p_match for update;   -- ② 경기 행
  select status into v_status from public.friendship_events where id = v_event;
  if not public.friendship_status_allows(v_status, 'play') then
    return jsonb_build_object('ok', false, 'reason', 'event_status_not_allowed', 'status', v_status);
  end if;
  if p_expected_version is distinct from m.version then return jsonb_build_object('ok', false, 'reason', 'stale', 'version', m.version); end if;
  if m.status <> 'playing' then return jsonb_build_object('ok', false, 'reason', 'not_playing'); end if;
  if p_score1 is null or p_score2 is null or p_score1 < 0 or p_score2 < 0 or p_score1 > 99 or p_score2 > 99 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_score');
  end if;
  select * into e from public.friendship_events where id = m.event_id;
  -- 동점: tie_policy='exclude' 일 때만 저장(순위 집계 제외). 미정(NULL) 또는 'reject' 는 거부.
  if p_score1 = p_score2 and coalesce(e.tie_policy, 'reject') <> 'exclude' then
    return jsonb_build_object('ok', false, 'reason', 'tie_not_allowed');
  end if;
  -- 승리 점수 설정 시: 승자 점수 = win_score(동점 제외 시)
  if e.win_score is not null and p_score1 <> p_score2 and greatest(p_score1, p_score2) <> e.win_score then
    return jsonb_build_object('ok', false, 'reason', 'win_score_mismatch', 'win_score', e.win_score);
  end if;
  update public.friendship_matches
     set status = 'complete', score1 = p_score1, score2 = p_score2, completed_at = now(), updated_by = auth.uid()
   where id = m.id;
  insert into public.friendship_score_history (event_id, match_id, action, old_status, new_status, new_score1, new_score2, court_no, actor)
  values (m.event_id, m.id, 'complete', 'playing', 'complete', p_score1, p_score2, m.court_no, auth.uid());
  return jsonb_build_object('ok', true, 'version', m.version + 1);
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 7. 관리 RPC(admin 이상, 일부 CEO/ADMIN 전용)
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.friendship_amend_score(p_match uuid, p_score1 smallint, p_score2 smallint, p_reason text, p_expected_version integer)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  m public.friendship_matches%rowtype;
  v_event uuid;
  v_status text;
  e public.friendship_events%rowtype;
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
  if m.status <> 'complete' then return jsonb_build_object('ok', false, 'reason', 'not_complete'); end if;
  if p_reason is null or length(btrim(p_reason)) = 0 then return jsonb_build_object('ok', false, 'reason', 'reason_required'); end if;
  if p_score1 is null or p_score2 is null or p_score1 < 0 or p_score2 < 0 or p_score1 > 99 or p_score2 > 99 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_score');
  end if;
  select * into e from public.friendship_events where id = m.event_id;
  if p_score1 = p_score2 and coalesce(e.tie_policy, 'reject') <> 'exclude' then
    return jsonb_build_object('ok', false, 'reason', 'tie_not_allowed');
  end if;
  if e.win_score is not null and p_score1 <> p_score2 and greatest(p_score1, p_score2) <> e.win_score then
    return jsonb_build_object('ok', false, 'reason', 'win_score_mismatch', 'win_score', e.win_score);
  end if;
  update public.friendship_matches set score1 = p_score1, score2 = p_score2, updated_by = auth.uid() where id = m.id;
  insert into public.friendship_score_history (event_id, match_id, action, old_status, new_status,
         old_score1, old_score2, new_score1, new_score2, court_no, reason, actor)
  values (m.event_id, m.id, 'amend', 'complete', 'complete', m.score1, m.score2, p_score1, p_score2, m.court_no, btrim(p_reason), auth.uid());
  return jsonb_build_object('ok', true, 'version', m.version + 1);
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

-- 행사 생성(CEO/ADMIN 전용). 클럽 · 코트 · 선수는 별도 RPC.
create or replace function public.friendship_create_event(p_slug text, p_title text)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_id uuid;
begin
  if not public.friendship_is_full_admin() then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if exists (select 1 from public.friendship_events where slug = p_slug) then return jsonb_build_object('ok', false, 'reason', 'slug_taken'); end if;
  insert into public.friendship_events (slug, title, created_by) values (p_slug, p_title, auth.uid()) returning id into v_id;
  return jsonb_build_object('ok', true, 'event_id', v_id);
exception
  when check_violation or not_null_violation then return jsonb_build_object('ok', false, 'reason', 'invalid_value', 'detail', sqlerrm);
  when unique_violation then return jsonb_build_object('ok', false, 'reason', 'slug_taken');
end $$;

-- 행사 설정 변경 — 허용 키만. 진행 중 경기가 있으면 ops_mode 변경은 트리거가 거부.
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

-- 클럽 등록 · 수정(code 기준 upsert)
create or replace function public.friendship_upsert_club(p_event uuid, p_code text, p_name text, p_short_name text,
                                                         p_color text, p_logo_url text, p_sort smallint)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_id uuid;
begin
  if not public.friendship_can_manage(p_event) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  perform public.friendship_lock_event(p_event);
  if not public.friendship_status_allows((select status from public.friendship_events where id = p_event), 'setup') then
    return jsonb_build_object('ok', false, 'reason', 'event_status_not_allowed');
  end if;
  insert into public.friendship_clubs (event_id, code, name, short_name, color, logo_url, sort)
  values (p_event, p_code, p_name, p_short_name, coalesce(p_color, '#1F5FB5'), p_logo_url, coalesce(p_sort, 0))
  on conflict (event_id, code) do update
     set name = excluded.name, short_name = excluded.short_name, color = excluded.color,
         logo_url = excluded.logo_url, sort = excluded.sort
  returning id into v_id;
  return jsonb_build_object('ok', true, 'club_id', v_id);
exception when check_violation or foreign_key_violation then
  return jsonb_build_object('ok', false, 'reason', 'invalid_value', 'detail', sqlerrm);
end $$;

-- 선수 일괄 등록 · 수정. p_players = [{id?, name, club, stars, group, member_id?, active?}]
--   전부 검증 후 한 번에 반영(하나라도 문제면 아무것도 바꾸지 않고 문제 목록 반환).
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

-- 코트 구성 교체. p_courts = [{court_no, group, active}]. 진행 중 경기가 있는 코트 변경은 트리거가 거부.
create or replace function public.friendship_set_courts(p_event uuid, p_courts jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare r jsonb;
begin
  if not public.friendship_can_manage(p_event) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if jsonb_typeof(p_courts) <> 'array' or jsonb_array_length(p_courts) = 0 or jsonb_array_length(p_courts) > 20 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_payload');
  end if;
  perform public.friendship_lock_event(p_event);
  if not public.friendship_status_allows((select status from public.friendship_events where id = p_event), 'setup') then
    return jsonb_build_object('ok', false, 'reason', 'event_status_not_allowed');
  end if;
  for r in select * from jsonb_array_elements(p_courts) loop
    insert into public.friendship_courts (event_id, court_no, group_label, active)
    values (p_event, (r->>'court_no')::smallint, nullif(r->>'group', ''), coalesce((r->>'active')::boolean, true))
    on conflict (event_id, court_no) do update set group_label = excluded.group_label, active = excluded.active;
  end loop;
  -- 목록에 없는 기존 코트는 비활성(삭제하지 않음 — 과거 경기 참조 보존)
  update public.friendship_courts k set active = false
   where k.event_id = p_event and k.active
     and k.court_no not in (select (x->>'court_no')::smallint from jsonb_array_elements(p_courts) x);
  return jsonb_build_object('ok', true);
exception
  when check_violation then return jsonb_build_object('ok', false, 'reason', 'blocked', 'detail', sqlerrm);
  when invalid_text_representation or numeric_value_out_of_range then return jsonb_build_object('ok', false, 'reason', 'invalid_value', 'detail', sqlerrm);
end $$;

-- 대진 교체(붙여넣기 저장). 시작 · 완료된 경기가 하나라도 있으면 거부(진행 중 데이터 보호).
--   p_matches = [{round, seq, group, kind, team1:[pid,pid], team2:[pid,pid]}] — 선수 매칭은 화면에서 관리자 확인 후 player id 로 전달.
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

-- 운영진 부여 · 회수(CEO/ADMIN 전용)
create or replace function public.friendship_set_staff(p_event uuid, p_user uuid, p_role text)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  if not public.friendship_is_full_admin() then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if p_role is null then
    delete from public.friendship_staff where event_id = p_event and user_id = p_user;
  elsif p_role in ('admin', 'scorer') then
    insert into public.friendship_staff (event_id, user_id, role, granted_by) values (p_event, p_user, p_role, auth.uid())
    on conflict (event_id, user_id) do update set role = excluded.role, granted_by = excluded.granted_by, granted_at = now();
  else
    return jsonb_build_object('ok', false, 'reason', 'invalid_role');
  end if;
  return jsonb_build_object('ok', true);
exception when foreign_key_violation then return jsonb_build_object('ok', false, 'reason', 'not_found');
end $$;

-- 운영 화면용 전체 payload(scorer 이상) — draft 포함, 클럽 스코어는 공개 여부와 무관하게 포함, member_id 포함.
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

-- ─────────────────────────────────────────────────────────────────────────────
-- 8. 권한: 테이블 직접 접근 차단 · RLS · 함수 EXECUTE
-- ─────────────────────────────────────────────────────────────────────────────
alter table public.friendship_events        enable row level security;
alter table public.friendship_clubs         enable row level security;
alter table public.friendship_players       enable row level security;
alter table public.friendship_courts        enable row level security;
alter table public.friendship_matches       enable row level security;
alter table public.friendship_score_history enable row level security;
alter table public.friendship_staff         enable row level security;
alter table public.friendship_event_ticks   enable row level security;

revoke all on table public.friendship_events, public.friendship_clubs, public.friendship_players, public.friendship_courts,
                    public.friendship_matches, public.friendship_score_history, public.friendship_staff,
                    public.friendship_event_ticks
  from public, anon, authenticated;

-- Realtime 신호 테이블만 공개 SELECT(점수 · 개인정보 없음)
grant select (event_id, version, updated_at) on public.friendship_event_ticks to anon, authenticated;
drop policy if exists friendship_event_ticks_read on public.friendship_event_ticks;
create policy friendship_event_ticks_read on public.friendship_event_ticks for select to anon, authenticated using (true);

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime'
                      and schemaname = 'public' and tablename = 'friendship_event_ticks') then
    execute 'alter publication supabase_realtime add table public.friendship_event_ticks';
  end if;
end $$;

-- 함수 EXECUTE: 기본 PUBLIC 실행권 회수 후 역할별 부여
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
-- 내부 함수(friendship_ranking · friendship_club_scores · friendship_can_* · friendship_is_full_admin ·
--   friendship_bump_tick · friendship_tg_*)는 EXECUTE 미부여 — 공개/운영 RPC 안에서만(정의자 권한) 호출된다.

notify pgrst, 'reload schema';
commit;
-- ============================================================================
