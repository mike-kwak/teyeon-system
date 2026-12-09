-- verify_friendship_f1_3_preflight_extra_READONLY.sql — F1.3 적용 전 보완 점검(조회만 · 결과 표 1개)
--   판정 행(ok = true/false)은 모두 true 여야 STEP 02(migration) 진행. [기록] 행은 ok 가 비어 있고 detail 만 본다.
--   기준값(STEP 01 운영 결과): events 1 · players 40 · matches 36 · history 71 · complete_match 910ee2b3 · amend_score 90e312aa
--   PostgreSQL 15 이상(스키마 단위 publication 카탈로그 pg_publication_namespace) — Supabase 기본.
with fn as (
  select p.oid, p.proname::text n, p.prosecdef d, array_to_string(p.proconfig, ',') cfg, p.proacl, p.proowner,
         md5(replace(p.prosrc, E'\r', '')) h
    from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
   where ns.nspname = 'public'
), core as (
  select * from fn where oid in ('public.friendship_complete_match(uuid,smallint,smallint,integer)'::regprocedure,
                                 'public.friendship_amend_score(uuid,smallint,smallint,text,integer)'::regprocedure)
), fs as (
  select * from fn where n like 'friendship\_%' or n like 'get\_%friendship%'
)
select 'X1 friendship_score_history.actor 열: uuid · NULL 허용(참가자 입력은 actor = NULL)' as check_name,
       exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'friendship_score_history'
                and column_name = 'actor' and data_type = 'uuid' and is_nullable = 'YES') as ok,
       (select format('%s · nullable=%s · default=%s', data_type, is_nullable, coalesce(column_default, '없음'))
          from information_schema.columns where table_schema = 'public' and table_name = 'friendship_score_history' and column_name = 'actor') as detail
union all
select 'X2 action CHECK 제약: 1개 · complete 허용(참가자 입력은 action = complete)',
       (select count(*) = 1 and bool_and(pg_get_constraintdef(c.oid) like '%''complete''%')
          from pg_constraint c where c.conrelid = 'public.friendship_score_history'::regclass and c.contype = 'c'
           and pg_get_constraintdef(c.oid) like '%action%'),
       (select string_agg(c.conname || ': ' || pg_get_constraintdef(c.oid), ' | ')
          from pg_constraint c where c.conrelid = 'public.friendship_score_history'::regclass and c.contype = 'c')
union all
select 'X3 PostgreSQL 15 이상(스키마 단위 publication 확인 가능)',
       current_setting('server_version_num')::int >= 150000, current_setting('server_version')
union all
select 'X4 supabase_realtime: FOR ALL TABLES 아님 · 스키마 단위(TABLES IN SCHEMA) 발행 없음 → 새 토큰 표 자동 발행 불가',
       not exists (select 1 from pg_publication where pubname = 'supabase_realtime' and puballtables)
       and not exists (select 1 from pg_publication_namespace pn join pg_publication pb on pb.oid = pn.pnpubid where pb.pubname = 'supabase_realtime'),
       (select coalesce(string_agg(pb.pubname || '→' || ns.nspname, ', '), '스키마 단위 발행 없음')
          from pg_publication_namespace pn join pg_publication pb on pb.oid = pn.pnpubid join pg_namespace ns on ns.oid = pn.pnnspid)
union all
select 'X5 모든 publication 중 public 스키마 단위 · 전체 표 발행 없음(supabase_realtime 외 포함)',
       not exists (select 1 from pg_publication where puballtables)
       and not exists (select 1 from pg_publication_namespace pn join pg_namespace ns on ns.oid = pn.pnnspid where ns.nspname = 'public'),
       (select string_agg(pubname || case when puballtables then '(ALL TABLES)' else '' end, ', ' order by pubname) from pg_publication)
union all
select 'X6 교류전 표 중 Realtime 발행 = friendship_event_ticks 1개뿐(점수 없는 신호 표)',
       (select coalesce(array_agg(tablename::text order by tablename), '{}') from pg_publication_tables
         where pubname = 'supabase_realtime' and schemaname = 'public' and tablename like 'friendship%') = array['friendship_event_ticks'],
       (select coalesce(string_agg(tablename, ', ' order by tablename), '없음') from pg_publication_tables
         where pubname = 'supabase_realtime' and schemaname = 'public' and tablename like 'friendship%')
union all
select 'X7 complete_match 본문 MD5 = STEP 01 기준(910ee2b3…)',
       (select h like '910ee2b3%' from core where n = 'friendship_complete_match'),
       (select 'friendship_complete_match=' || h from core where n = 'friendship_complete_match')
union all
select 'X8 amend_score 본문 MD5 = STEP 01 기준(90e312aa…)',
       (select h like '90e312aa%' from core where n = 'friendship_amend_score'),
       (select 'friendship_amend_score=' || h from core where n = 'friendship_amend_score')
union all
select 'X9 complete_match · amend_score: SECURITY DEFINER · search_path 고정 · 오버로드 없음',
       (select count(*) = 2 and bool_and(d and cfg ~ 'search_path=public,\s*pg_temp') from core)
       and (select count(*) from fn where n in ('friendship_complete_match', 'friendship_amend_score')) = 2,
       (select string_agg(n || ' secdef=' || d || ' ' || coalesce(cfg, '(설정 없음)'), ' | ' order by n) from core)
union all
select 'X10 complete_match · amend_score 실행 권한: authenticated 만(PUBLIC · anon 없음)',
       (select bool_and(has_function_privilege('authenticated', oid, 'execute') and not has_function_privilege('anon', oid, 'execute')
                        and not exists (select 1 from aclexplode(coalesce(core.proacl, acldefault('f', core.proowner))) a
                                         where a.grantee = 0 and a.privilege_type = 'EXECUTE')) from core),
       (select string_agg(n || ' acl=' || coalesce(proacl::text, '(기본)'), ' | ' order by n) from core)
union all
select '[기록] anon 이 실행할 수 있는 교류전 함수(적용 후에는 participant_whoami · participant_submit_result 2개만 추가돼야 함)', null,
       (select coalesce(string_agg(n, ', ' order by n), '없음') from fs where has_function_privilege('anon', oid, 'execute'))
union all
select '[기록] 교류전 SECURITY DEFINER 함수 수 · search_path 미고정 수', null,
       (select format('definer %s개 · 그중 search_path 미고정 %s개', count(*) filter (where d), count(*) filter (where d and coalesce(cfg, '') !~ 'search_path')) from fs)
union all
select '[기록] public 스키마 기본 권한(새 표 · 함수에 자동 부여) — migration 이 새 표 · 함수에서 직접 회수하는 이유', null,
       (select coalesce(string_agg(format('%s(%s): %s', pg_get_userbyid(d.defaclrole), d.defaclobjtype, d.defaclacl::text), ' | '), '없음')
          from pg_default_acl d join pg_namespace ns on ns.oid = d.defaclnamespace where ns.nspname = 'public')
union all
select 'X11 기준값 보존: events 1 · players 40 · matches 36 · history 71(STEP 01 과 같음)',
       (select count(*) = 1 from public.friendship_events) and (select count(*) = 40 from public.friendship_players)
       and (select count(*) = 36 from public.friendship_matches) and (select count(*) = 71 from public.friendship_score_history),
       format('events %s · players %s · matches %s · history %s', (select count(*) from public.friendship_events),
              (select count(*) from public.friendship_players), (select count(*) from public.friendship_matches),
              (select count(*) from public.friendship_score_history))
union all
select 'X12 F1.3 객체 이름 충돌 없음(표 · 인덱스 · 함수 7개 이름 · 이력 열)',
       to_regclass('public.friendship_player_passes') is null and to_regclass('public.friendship_player_passes_one_active') is null
       and not exists (select 1 from fn where n in ('friendship_pass_player', 'friendship_issue_player_passes', 'friendship_revoke_player_passes',
                        'friendship_list_player_passes', 'friendship_list_participant_results', 'friendship_participant_whoami', 'friendship_participant_submit_result'))
       and not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'friendship_score_history'
                        and column_name in ('actor_kind', 'actor_player')),
       null;
