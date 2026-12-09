-- ============================================================================
-- rollback_friendship_f1_3_participant_pass.sql   (F1.3 되돌리기)
--   · 새 함수 7개 · friendship_player_passes 표(발급 링크 전부 무효) · 이력 열 2개를 지운다.
--   · 경기 · 점수 · 이력 행 자체는 그대로 남는다. 다만 '참가자가 입력한 결과' 표시(actor_kind · actor_player)는 사라진다
--     → 필요하면 롤백 전에 아래 [기록] 조회 결과를 보관한다.
--   · F1 · F1.1 · F1.2 객체는 건드리지 않는다.
-- [기록용 · 롤백 전 실행 권장]
--   select match_id, at, actor_player, new_score1, new_score2 from public.friendship_score_history where actor_kind = 'participant' order by at;
-- ============================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';
do $$
begin
  if to_regclass('public.friendship_player_passes') is null then
    raise exception 'friendship F1.3 rollback: 적용 전 상태이거나 이미 롤백됨 — 중단';
  end if;
end $$;
drop function if exists public.friendship_participant_submit_result(uuid, text, uuid, smallint, smallint, integer);
drop function if exists public.friendship_participant_whoami(uuid, text);
drop function if exists public.friendship_list_participant_results(uuid);
drop function if exists public.friendship_list_player_passes(uuid);
drop function if exists public.friendship_revoke_player_passes(uuid, uuid[]);
drop function if exists public.friendship_issue_player_passes(uuid, uuid[], boolean, integer);
drop function if exists public.friendship_pass_player(uuid, text);
drop table public.friendship_player_passes;
alter table public.friendship_score_history drop column if exists actor_player, drop column if exists actor_kind;
commit;

select 'R1 F1.3 객체 없음(표 · 함수 7 · 이력 열 2)' as check_name,
       to_regclass('public.friendship_player_passes') is null
       and not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
                        and p.proname in ('friendship_pass_player', 'friendship_issue_player_passes', 'friendship_revoke_player_passes',
                                          'friendship_list_player_passes', 'friendship_list_participant_results', 'friendship_participant_whoami', 'friendship_participant_submit_result'))
       and not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'friendship_score_history'
                        and column_name in ('actor_kind', 'actor_player')) as ok
union all
select 'R2 기존 운영 RPC(complete_match · amend_score) 그대로 존재',
       to_regprocedure('public.friendship_complete_match(uuid,smallint,smallint,integer)') is not null
       and to_regprocedure('public.friendship_amend_score(uuid,smallint,smallint,text,integer)') is not null;
