-- ============================================================================
-- add_kdk_session_court_count.sql   (MAINT-004 — KDK 가변 코트 3~6면)
--
-- KDK 세션별 코트 수 단일 기준(SSoT). KDK 최초 설정(3/4/5/6면)에서 저장하고,
-- LIVE COURT · /kdk/display 전광판이 같은 값을 읽어 코트 칸 수를 맞춘다.
--   · NULL = 레거시 세션(코트 수 미설정). 기존 행은 NULL 로 유지 — 일괄 UPDATE 하지 않는다.
--     전광판은 NULL 이면 기존 방식(4면, 5번 코트 사용 기록 시 5면)으로 표시한다.
--   · 서버 경기 투입 RPC(start_kdk_match)는 이 컬럼을 읽지 않는다 — 기존 '빈 최저 코트 · 무제한' 정책 유지.
--
-- 바뀌지 않는 것: RLS 정책 · GRANT · start_kdk_match · matches · Archive · 기존 meta 값.
--   (kdk_session_meta 는 테이블 단위 GRANT 라 컬럼 GRANT 추가가 필요 없다.
--    읽기 = 기존 공개 읽기 정책, 쓰기 = 기존 KDK 관리자 정책(security_p1/30) 그대로.)
--   Realtime: kdk_session_meta 는 이미 supabase_realtime publication 에 포함(kdk_session_meta.sql).
--
-- 상태: 검토용(DRAFT). 운영 Supabase 미적용. 승인 전 실행 금지.
-- 성격: idempotent(재실행 안전). 롤백: add_kdk_session_court_count_rollback.sql
-- 검증: add_kdk_session_court_count_verify_READONLY.sql
-- ============================================================================

alter table public.kdk_session_meta
  add column if not exists court_count smallint;

-- 3~6 범위 제약(NULL 허용). 재실행 안전: 존재 여부 확인 후 추가.
do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.kdk_session_meta'::regclass
       and conname = 'kdk_session_meta_court_count_range'
  ) then
    alter table public.kdk_session_meta
      add constraint kdk_session_meta_court_count_range
      check (court_count is null or court_count between 3 and 6);
  end if;
end $$;

comment on column public.kdk_session_meta.court_count is
  'KDK 세션 코트 수(3~6) 단일 기준. KDK 최초 설정·세션 관리(KDK 관리자)에서만 저장. '
  'NULL = 레거시(미설정) → 전광판 기존 자동 판정. 서버 경기 투입(start_kdk_match)은 참조하지 않음(무제한 유지).';

-- PostgREST 스키마 캐시 갱신(새 컬럼을 REST 로 즉시 인식).
notify pgrst, 'reload schema';
-- ============================================================================
