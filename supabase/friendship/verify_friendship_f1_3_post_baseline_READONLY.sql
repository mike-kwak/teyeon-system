-- verify_friendship_f1_3_post_baseline_READONLY.sql — F1.3 적용 후 점검 · 운영 기준값 비교판(조회만 · 결과 표 1개 · 모든 ok = true)
--   Q1~Q9 = 기존 verify_friendship_f1_3_post_READONLY.sql 그대로(격리 62/62 검증분).
--   Q10~Q17 = 운영 기준값 비교 보완(STEP 01 · 01b 결과): events 1 · players 40 · matches 36 · history 71 · 토큰 0건 ·
--             기존 이력 actor_kind/actor_player NULL · complete_match/amend_score 전체 MD5 · 기존 RPC 권한 · 새 RPC authenticated 권한 · Realtime 발행 유지.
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
       (select bool_and(prosrc !~ 'player_passes|token') from pg_proc where proname = 'get_public_friendship_event')
union all
select 'Q10 기준값 보존: events 1 · players 40 · matches 36 · history 71',
       (select count(*) = 1 from public.friendship_events) and (select count(*) = 40 from public.friendship_players)
       and (select count(*) = 36 from public.friendship_matches) and (select count(*) = 71 from public.friendship_score_history)
union all
select 'Q11 새 토큰 표 friendship_player_passes = 0건(아직 발급 전)',
       (select count(*) = 0 from public.friendship_player_passes)
union all
select 'Q12 기존 점수 이력 71건 모두 actor_kind · actor_player = NULL(기존 운영진 기록 그대로)',
       (select count(*) = 71 and count(*) filter (where actor_kind is not null or actor_player is not null) = 0 from public.friendship_score_history)
union all
select 'Q13 friendship_complete_match 본문 MD5 = 910ee2b337d2b73e5d801dcde71be630(무변경)',
       (select md5(replace(prosrc, E'\r', '')) = '910ee2b337d2b73e5d801dcde71be630'
          from pg_proc where oid = 'public.friendship_complete_match(uuid,smallint,smallint,integer)'::regprocedure)
union all
select 'Q14 friendship_amend_score 본문 MD5 = 90e312aa4d9e0f9dffe86def83d0b278(무변경)',
       (select md5(replace(prosrc, E'\r', '')) = '90e312aa4d9e0f9dffe86def83d0b278'
          from pg_proc where oid = 'public.friendship_amend_score(uuid,smallint,smallint,text,integer)'::regprocedure)
union all
select 'Q15 기존 RPC 권한 유지: complete_match · amend_score = authenticated 만 · 교류전 anon 함수 = 공개 2개 + 참가자 2개',
       (select bool_and(has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute'))
          from pg_proc p where p.oid in ('public.friendship_complete_match(uuid,smallint,smallint,integer)'::regprocedure,
                                         'public.friendship_amend_score(uuid,smallint,smallint,text,integer)'::regprocedure))
       and (select array_agg(p.proname::text order by p.proname) from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
             where ns.nspname = 'public' and (p.proname like 'friendship\_%' or p.proname like 'get\_%friendship%')
               and has_function_privilege('anon', p.oid, 'execute'))
           = array['friendship_participant_submit_result', 'friendship_participant_whoami', 'get_friendship_banners', 'get_public_friendship_event']
union all
select 'Q16 새 RPC authenticated 권한: 운영진 4개 · 참가자 2개 실행 가능 · 내부 friendship_pass_player 불가',
       has_function_privilege('authenticated', 'public.friendship_issue_player_passes(uuid,uuid[],boolean,integer)', 'execute')
       and has_function_privilege('authenticated', 'public.friendship_revoke_player_passes(uuid,uuid[])', 'execute')
       and has_function_privilege('authenticated', 'public.friendship_list_player_passes(uuid)', 'execute')
       and has_function_privilege('authenticated', 'public.friendship_list_participant_results(uuid)', 'execute')
       and has_function_privilege('authenticated', 'public.friendship_participant_whoami(uuid,text)', 'execute')
       and has_function_privilege('authenticated', 'public.friendship_participant_submit_result(uuid,text,uuid,smallint,smallint,integer)', 'execute')
       and not has_function_privilege('authenticated', 'public.friendship_pass_player(uuid,text)', 'execute')
union all
select 'Q17 Realtime 발행 유지: 교류전 표 = friendship_event_ticks 1개 · 스키마 단위 · 전체 표 발행 없음',
       (select coalesce(array_agg(tablename::text order by tablename), '{}') from pg_publication_tables
         where pubname = 'supabase_realtime' and schemaname = 'public' and tablename like 'friendship%') = array['friendship_event_ticks']
       and not exists (select 1 from pg_publication where pubname = 'supabase_realtime' and puballtables)
       and not exists (select 1 from pg_publication_namespace pn join pg_publication pb on pb.oid = pn.pnpubid where pb.pubname = 'supabase_realtime');
