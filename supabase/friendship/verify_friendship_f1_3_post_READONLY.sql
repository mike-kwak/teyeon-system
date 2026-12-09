-- verify_friendship_f1_3_post_READONLY.sql — F1.3 적용 후 점검(조회만 · 결과 표 1개 · 모든 ok = true)
with fn as (
  select p.oid, p.proname::text n, p.prosecdef d, array_to_string(p.proconfig, ',') cfg, p.proacl, p.proowner
    from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace where ns.nspname = 'public'
     and p.proname in ('friendship_pass_player', 'friendship_issue_player_passes', 'friendship_revoke_player_passes',
                       'friendship_list_player_passes', 'friendship_list_participant_results', 'friendship_participant_whoami', 'friendship_participant_submit_result')
)
select 'Q1 새 함수 7개 · SECURITY DEFINER · search_path 고정' as check_name,
       (select count(*) = 7 and bool_and(d and cfg ~ 'search_path=public,\s*pg_temp') from fn) as ok
union all
select 'Q2 PUBLIC 실행 권한 없음(7개 모두)',
       not exists (select 1 from fn, aclexplode(coalesce(fn.proacl, acldefault('f', fn.proowner))) a where a.grantee = 0 and a.privilege_type = 'EXECUTE')
union all
select 'Q3 anon 실행 = 참가자 RPC 2개만(whoami · submit_result)',
       (select array_agg(n order by n) from fn where has_function_privilege('anon', oid, 'execute'))
       = array['friendship_participant_submit_result', 'friendship_participant_whoami']
union all
select 'Q4 내부 함수 friendship_pass_player: anon · authenticated 실행 불가',
       (select not has_function_privilege('anon', oid, 'execute') and not has_function_privilege('authenticated', oid, 'execute') from fn where n = 'friendship_pass_player')
union all
select 'Q5 friendship_player_passes: RLS on · 정책 0 · anon/authenticated 표 권한 없음',
       (select relrowsecurity from pg_class where oid = 'public.friendship_player_passes'::regclass)
       and not exists (select 1 from pg_policy where polrelid = 'public.friendship_player_passes'::regclass)
       and not (has_table_privilege('anon', 'public.friendship_player_passes', 'select,insert,update,delete')
                or has_table_privilege('authenticated', 'public.friendship_player_passes', 'select,insert,update,delete'))
union all
select 'Q6 토큰 원문 열 없음(해시만 · 32바이트)',
       not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'friendship_player_passes' and column_name ~ '^token$|raw|plain')
       and not exists (select 1 from public.friendship_player_passes where length(token_hash) <> 32)
union all
select 'Q7 friendship_player_passes 는 Realtime publication 에 없음',
       not exists (select 1 from pg_publication_tables where tablename = 'friendship_player_passes')
union all
select 'Q8 기존 운영 RPC(complete_match · amend_score · start_match) 그대로 존재',
       to_regprocedure('public.friendship_complete_match(uuid,smallint,smallint,integer)') is not null
       and to_regprocedure('public.friendship_amend_score(uuid,smallint,smallint,text,integer)') is not null
       and to_regprocedure('public.friendship_start_match(uuid,smallint,integer)') is not null
union all
select 'Q9 공개 RPC get_public_friendship_event 본문에 토큰 · 해시 참조 없음',
       (select bool_and(prosrc !~ 'player_passes|token') from pg_proc where proname = 'get_public_friendship_event');
