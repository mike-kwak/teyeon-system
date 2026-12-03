-- ============================================================================
-- rollback_friendship_platform.sql   (FRIENDSHIP-002 롤백)
--
--   add_friendship_platform.sql 이 만든 friendship_* 함수 · 트리거 · 정책 · 테이블을 제거한다.
--   ⚠ 교류전 데이터(행사 · 선수 · 경기 · 점수 이력)가 모두 삭제된다. 되돌릴 수 없다.
--   안전장치: 완료(complete) 경기가 1건이라도 있으면 중단한다.
--            실제로 지우려면 같은 세션에서 먼저  select set_config('friendship.force_rollback', 'on', false);  실행.
--   다른 테이블(matches · kdk_* · hosted_tournament_* · teyeon_archive_v1 · members · profiles)은 건드리지 않는다.
--   상태: 검토용 DRAFT. 승인 전 실행 금지. 재실행 안전.
-- ============================================================================

begin;
set local lock_timeout = '5s';

do $$
begin
  if to_regclass('public.friendship_matches') is not null
     and exists (select 1 from public.friendship_matches where status = 'complete')
     and coalesce(current_setting('friendship.force_rollback', true), '') <> 'on' then
    raise exception 'STOP friendship rollback: 완료 경기 데이터가 있습니다. 보존이 필요하면 백업 후 force_rollback 설정으로 다시 실행하세요.';
  end if;
end $$;

do $$
begin
  if exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime'
              and schemaname = 'public' and tablename = 'friendship_event_ticks') then
    execute 'alter publication supabase_realtime drop table public.friendship_event_ticks';
  end if;
end $$;

-- 함수(테이블보다 먼저: 트리거가 함수를 참조하므로 cascade 로 트리거도 함께 제거)
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and (p.proname like 'friendship\_%' or p.proname in
                  ('get_public_friendship_event', 'get_friendship_banners', 'get_admin_friendship_event')) loop
    execute format('drop function if exists %s cascade', f);
  end loop;
end $$;

drop table if exists public.friendship_event_ticks;
drop table if exists public.friendship_staff;
drop table if exists public.friendship_score_history;
drop table if exists public.friendship_matches;
drop table if exists public.friendship_courts;
drop table if exists public.friendship_players;
drop table if exists public.friendship_clubs;
drop table if exists public.friendship_events;

notify pgrst, 'reload schema';
commit;
-- ============================================================================
