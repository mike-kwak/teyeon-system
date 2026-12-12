-- ============================================================================
-- rollback_friendship_f1_4_member_scoring.sql   (F1.4 되돌리기)
--   · 새 함수 3개만 지운다. 표 · 열 · 경기 · 점수 · 이력 행은 그대로 남는다(회원이 입력한 결과도 유지).
--   · 롤백 뒤 회원 로그인 입력은 불가(화면은 '입력 권한 확인 실패'로 조회 전용 동작). F1 ~ F1.3 객체는 건드리지 않는다.
-- [기록용 · 롤백 전 실행 권장] 회원 로그인으로 입력된 결과(actor 가 있는 participant 기록)
--   select match_id, at, actor, actor_player, new_score1, new_score2 from public.friendship_score_history
--    where actor_kind = 'participant' and actor is not null order by at;
-- ============================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';
do $$
begin
  if to_regprocedure('public.friendship_member_player(uuid)') is null then
    raise exception 'friendship F1.4 rollback: 적용 전 상태이거나 이미 롤백됨 — 중단';
  end if;
end $$;
drop function if exists public.friendship_member_submit_result(uuid, uuid, smallint, smallint, integer);
drop function if exists public.friendship_member_whoami(uuid);
drop function if exists public.friendship_member_player(uuid);
commit;

select 'R1 F1.4 함수 3개 없음' as check_name,
       not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
                    and p.proname in ('friendship_member_player', 'friendship_member_whoami', 'friendship_member_submit_result')) as ok
union all
select 'R2 기존 링크 · 운영진 RPC 그대로 존재',
       to_regprocedure('public.friendship_participant_submit_result(uuid,text,uuid,smallint,smallint,integer)') is not null
       and to_regprocedure('public.friendship_complete_match(uuid,smallint,smallint,integer)') is not null
       and to_regprocedure('public.friendship_amend_score(uuid,smallint,smallint,text,integer)') is not null;
