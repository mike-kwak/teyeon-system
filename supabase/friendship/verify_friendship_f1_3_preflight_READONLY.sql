-- verify_friendship_f1_3_preflight_READONLY.sql — F1.3 적용 전 점검(조회만 · 결과 표 1개 · 모든 ok = true 여야 적용)
with fn as (
  select p.proname::text n, md5(replace(p.prosrc, E'\r', '')) h from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
   where ns.nspname = 'public'
)
select 'P1 F1 · F1.1 · F1.2 적용됨(complete_match · lock_event · can_manage · list_admin_events)' as check_name,
       to_regprocedure('public.friendship_complete_match(uuid,smallint,smallint,integer)') is not null
       and to_regprocedure('public.friendship_lock_event(uuid)') is not null
       and to_regprocedure('public.friendship_can_manage(uuid)') is not null
       and to_regprocedure('public.friendship_list_admin_events()') is not null as ok,
       null::text as detail
union all
select 'P2 F1.3 미적용(표 · 이력 열 · 새 함수 없음)',
       to_regclass('public.friendship_player_passes') is null
       and not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'friendship_score_history'
                        and column_name in ('actor_kind', 'actor_player'))
       and not exists (select 1 from fn where n in ('friendship_pass_player', 'friendship_issue_player_passes', 'friendship_revoke_player_passes',
                        'friendship_list_player_passes', 'friendship_list_participant_results', 'friendship_participant_whoami', 'friendship_participant_submit_result')), null
union all
select 'P3 sha256(bytea) · gen_random_uuid() 사용 가능',
       to_regprocedure('sha256(bytea)') is not null and to_regprocedure('gen_random_uuid()') is not null, null
union all
select 'P4 friendship_score_history 기존 열(actor · action 제약) 그대로',
       exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'friendship_score_history' and column_name = 'actor'), null
union all
select 'P5 Realtime 발행 supabase_realtime 이 FOR ALL TABLES 아님(새 토큰 표가 자동 발행되지 않음)',
       not exists (select 1 from pg_publication where pubname = 'supabase_realtime' and puballtables), null
union all
select '[기록] 행 수: 행사 · 선수 · 경기 · 이력', null,
       format('events %s · players %s · matches %s · history %s', (select count(*) from public.friendship_events),
              (select count(*) from public.friendship_players), (select count(*) from public.friendship_matches),
              (select count(*) from public.friendship_score_history))
union all
select '[기록] complete_match · amend_score 본문 md5(적용 후 무변경 대조용)', null,
       (select string_agg(n || '=' || left(h, 8), ' · ' order by n) from fn where n in ('friendship_complete_match', 'friendship_amend_score'));
