-- ============================================================================
-- verify_friendship_f1_4_preflight_READONLY.sql   (F1.4 적용 전 점검 · 읽기 전용 · 아무것도 바꾸지 않음)
--   결과 1: 적용 조건(P1~P5) — 모두 ok = true 여야 적용 가능
--   결과 2: friendship-2026 TEYEON 참가자 계정 연결 현황(선수별 1행) — status = 'OK' 인 선수만 앱 로그인 입력 가능
--   ※ SQL Editor 는 마지막 결과만 보여 줄 수 있다 → 두 부분을 나눠 실행해도 된다.
-- ============================================================================

-- [1] 적용 조건
select 'P1 F1.3 적용됨(링크 RPC · 이력 actor_kind 열)' as check_name,
       to_regprocedure('public.friendship_participant_submit_result(uuid,text,uuid,smallint,smallint,integer)') is not null
       and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'friendship_score_history' and column_name = 'actor_kind') as ok
union all
select 'P2 F1.4 미적용(새 함수 3개 없음)',
       to_regprocedure('public.friendship_member_player(uuid)') is null
       and to_regprocedure('public.friendship_member_whoami(uuid)') is null
       and to_regprocedure('public.friendship_member_submit_result(uuid,uuid,smallint,smallint,integer)') is null
union all
select 'P3 members.auth_user_id · role · friendship_players.member_id 열 존재',
       exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'members' and column_name = 'auth_user_id')
       and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'members' and column_name = 'role')
       and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'friendship_players' and column_name = 'member_id')
union all
select 'P4 friendship-2026 존재 · 상태(draw 또는 live)',
       exists (select 1 from public.friendship_events where slug = 'friendship-2026' and status in ('draw', 'live'))
union all
select 'P5 friendship-2026 완료 경기 0(결과 입력 전)',
       not exists (select 1 from public.friendship_matches m join public.friendship_events e on e.id = m.event_id
                    where e.slug = 'friendship-2026' and m.status = 'complete');

-- [2] TEYEON 참가자 계정 연결 현황(선수별)
--   status: OK · NO_MEMBER_LINK(선수에 회원 미연결) · NO_AUTH_LINK(회원에 로그인 계정 미연결) · WITHDRAWN(탈회) · GUEST · INACTIVE · AMBIGUOUS(한 계정이 선수 2명)
with ev as (select id from public.friendship_events where slug = 'friendship-2026'),
pl as (
  select p.id, p.display_name, p.active, p.member_id, c.code as club
    from public.friendship_players p join public.friendship_clubs c on c.event_id = p.event_id and c.id = p.club_id
   where p.event_id = (select id from ev)
)
select pl.club, pl.display_name,
       m.nickname as member_nickname,
       (m.auth_user_id is not null) as has_login_account,
       case
         when not pl.active then 'INACTIVE'
         when pl.member_id is null then 'NO_MEMBER_LINK'
         when m.id is null then 'NO_MEMBER_LINK'
         when m.auth_user_id is null then 'NO_AUTH_LINK'
         when exists (select 1 from public.members m2, unnest(string_to_array(coalesce(m2.role::text, ''), ',')) r(v)
                       where m2.auth_user_id::text = m.auth_user_id::text and btrim(r.v) = '탈회') then 'WITHDRAWN'
         when upper(btrim(coalesce((select pr.role::text from public.profiles pr where pr.id::text = m.auth_user_id::text), ''))) = 'GUEST' then 'GUEST'
         when (select count(*) from pl pl2 join public.members m3 on m3.id = pl2.member_id
                where pl2.active and m3.auth_user_id::text = m.auth_user_id::text) > 1 then 'AMBIGUOUS'
         else 'OK'
       end as status
  from pl left join public.members m on m.id = pl.member_id
 order by pl.club desc, status, pl.display_name;
