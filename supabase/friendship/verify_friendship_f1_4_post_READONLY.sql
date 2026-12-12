-- ============================================================================
-- verify_friendship_f1_4_post_READONLY.sql   (F1.4 적용 후 점검 · 읽기 전용) — 모든 ok = true 기대
-- ============================================================================
select 'Q1 새 함수 3개 존재' as check_name,
       to_regprocedure('public.friendship_member_player(uuid)') is not null
       and to_regprocedure('public.friendship_member_whoami(uuid)') is not null
       and to_regprocedure('public.friendship_member_submit_result(uuid,uuid,smallint,smallint,integer)') is not null as ok
union all
select 'Q2 내부 판정 함수: anon · authenticated 실행 불가',
       not has_function_privilege('anon', 'public.friendship_member_player(uuid)', 'execute')
       and not has_function_privilege('authenticated', 'public.friendship_member_player(uuid)', 'execute')
union all
select 'Q3 회원 RPC: anon 실행 불가 · authenticated 실행 가능',
       not has_function_privilege('anon', 'public.friendship_member_whoami(uuid)', 'execute')
       and not has_function_privilege('anon', 'public.friendship_member_submit_result(uuid,uuid,smallint,smallint,integer)', 'execute')
       and has_function_privilege('authenticated', 'public.friendship_member_whoami(uuid)', 'execute')
       and has_function_privilege('authenticated', 'public.friendship_member_submit_result(uuid,uuid,smallint,smallint,integer)', 'execute')
union all
select 'Q4 SECURITY DEFINER · search_path 고정',
       (select count(*) = 3 and bool_and(p.prosecdef and array_to_string(p.proconfig, ',') ~ 'search_path=public,\s*pg_temp')
          from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public' and p.proname in ('friendship_member_player', 'friendship_member_whoami', 'friendship_member_submit_result'))
union all
select 'Q5 회원 제출 RPC 에 승리팀 제한(not_winner) 없음 · 동점 · 승리 점수 · version 검사 있음',
       (select prosrc !~ 'not_winner' and prosrc ~ 'tie_requires_staff' and prosrc ~ 'win_score_mismatch' and prosrc ~ 'stale'
          from pg_proc where proname = 'friendship_member_submit_result')
union all
select 'Q6 기존 링크 · 운영진 RPC 그대로 존재(정정 · 취소 포함)',
       to_regprocedure('public.friendship_participant_submit_result(uuid,text,uuid,smallint,smallint,integer)') is not null
       and to_regprocedure('public.friendship_complete_match(uuid,smallint,smallint,integer)') is not null
       and to_regprocedure('public.friendship_amend_score(uuid,smallint,smallint,text,integer)') is not null
       and to_regprocedure('public.friendship_set_match_cancelled(uuid,boolean,text,integer)') is not null
union all
select 'Q7 friendship-2026 상태 · 선수 40 · 경기 40 변화 없음(적용은 데이터를 바꾸지 않음)',
       (select count(*) from public.friendship_players p join public.friendship_events e on e.id = p.event_id where e.slug = 'friendship-2026') = 40
       and (select count(*) from public.friendship_matches m join public.friendship_events e on e.id = m.event_id where e.slug = 'friendship-2026') = 40;
