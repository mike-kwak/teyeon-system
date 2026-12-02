-- ============================================================================
-- add_kdk_session_court_count_rollback.sql   (MAINT-004 롤백)
--
-- court_count 제약 → 컬럼 순으로 제거한다. 다른 meta 컬럼·RLS·GRANT·경기 데이터는 건드리지 않는다.
--   ⚠️ 컬럼을 지우면 세션별로 저장된 코트 수 설정이 사라진다(되돌릴 수 없음).
--      앱은 컬럼이 없으면 자동으로 레거시 방식(4면, 5번 코트 기록 시 5면)으로 동작한다.
--   ⚠️ 앱 코드를 먼저 되돌릴 필요는 없다(컬럼 미적용 방어 처리됨). 단, 설정 저장 시 '컬럼 미적용' 안내가 뜬다.
--
-- 상태: 검토용(DRAFT). 운영 Supabase 미적용. 승인 전 실행 금지. 재실행 안전.
-- ============================================================================

alter table public.kdk_session_meta
  drop constraint if exists kdk_session_meta_court_count_range;

alter table public.kdk_session_meta
  drop column if exists court_count;

notify pgrst, 'reload schema';
-- ============================================================================
