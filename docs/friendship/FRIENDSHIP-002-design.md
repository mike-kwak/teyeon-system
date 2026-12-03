# FRIENDSHIP-002 — 교류전 DB · 아키텍처 상세 설계

- 기준: origin/main `c2d6ca1` (MAINT-004 Prod 배포 완료) · 브랜치 `feat/friendship-match-2026` · 작성 2026-12-03
- 상태: F1 · F1.1 **운영 DB 적용 완료(2026-12-03)** — F1.1 변경은 문서 끝 「18. F1.1 변경 요약」. 앱 화면 미구현(F3).
- SQL: `supabase/friendship/` — `add_friendship_platform.sql` · `rollback_friendship_platform.sql` ·
  `verify_friendship_platform_pre_READONLY.sql` · `verify_friendship_platform_post_READONLY.sql`
- 로컬 실행 검증: PGlite(Postgres 16) + Supabase 유사 스텁(anon/authenticated · auth.uid() · 기본 ALL GRANT · realtime publication) **97/97 PASS**(운영 적용 전 보완 반영)

---

## 1. 확정 아키텍처 (C안)

| 층 | 결정 |
|---|---|
| 데이터 | `friendship_*` 전용 8 테이블. KDK `matches` · `kdk_*` · `hosted_tournament_*` · `teyeon_archive_v1` · Finance 를 **읽지도 쓰지도 않는다** |
| 공식 집계 분리 | 공식 Ranking/Profile/H2H/Finance 는 `teyeon_archive_v1`(archive_type='kdk' AND is_official) 기준 → 자동 제외. 코드 수정 불필요 |
| 읽기 | 공개 RPC 2개(SECURITY DEFINER, anon 허용): `get_public_friendship_event(slug)` · `get_friendship_banners()` |
| 쓰기 | 운영 RPC 13개(SECURITY DEFINER, authenticated 만 EXECUTE, 함수 안에서 권한 검사) |
| 실시간 | `friendship_event_ticks`(event_id · version · updated_at)만 Realtime · anon SELECT. 변경 신호 → 클라이언트가 RPC 재조회. 점수는 웹소켓으로 흐르지 않음 |
| 재사용 | `lib/kdk/courtCount.ts`(3~6 레이아웃 · overflow) · KDK 붙여넣기 파서 **포팅**(KDK 무수정) · TEYEON OPEN 공개 셸(`/tournaments/**` 공개 · full-width · BottomNav 숨김) · 전광판 캔버스 패턴 |
| 기존 코드 수정 | `app/page.tsx` 528행 예약 슬롯에 배너 1곳(구현 단계). 그 외 KDK · TEYEON OPEN · AuthContext · shellPolicy 수정 없음 |

## 2. Route Map

```
공개(비로그인 · QR) — /tournaments/** 공개 정책 상속
  /tournaments/friendship/[slug]                 홈(상태별)
  /tournaments/friendship/[slug]/players         참가자(클럽 · 별 · 그룹)
  /tournaments/friendship/[slug]/draw            대진(라운드 · 그룹 · 코트)
  /tournaments/friendship/[slug]/my              MY MATCH
  /tournaments/friendship/[slug]/live            LIVE(코트 · 순위 · 클럽 스코어[공개 시])
  /tournaments/friendship/[slug]/results         결과
  /tournaments/friendship/[slug]/display         전광판(?scope=&layout=)
운영(로그인 + RPC 권한)
  /admin/friendship                              목록 · 생성(CEO/ADMIN)
  /admin/friendship/[slug]                       설정 · 클럽 · 코트 · 배너 · 정책값 · 운영진
  /admin/friendship/[slug]/players               명단(회원 선택 · 외부 일괄)
  /admin/friendship/[slug]/draw                  대진 붙여넣기 → 매칭 확인 → 저장
  /tournaments/friendship/[slug]/operate         현장 LIVE COURT(scorer 이상, 로그인 필요)
```
- `/admin/**` 은 middleware 가 운영진 역할만 통과시키므로, 행사 스태프(scorer)가 쓰는 현장 화면은 `/tournaments/friendship/[slug]/operate`(로그인 + `friendship_can_score` RPC 판정)에 둔다.
- `/tournaments/friendship` 고정 세그먼트는 `/tournaments/[slug]` 보다 우선 매칭 → TEYEON OPEN 라우트 무영향(TEYEON OPEN slug 로 `friendship` 사용 금지).

## 3. 테이블 관계도

```
friendship_events (1)
 ├─< friendship_clubs        (event_id, code)UQ · (event_id, id)UQ
 ├─< friendship_players      (event_id, normalized_name)UQ · (event_id, member_id)UQ partial · FK(event_id, club_id)→clubs
 │       member_id ──> public.members(id) ON DELETE SET NULL   (TEYEON 회원만, 외부 NULL)
 ├─< friendship_courts       PK(event_id, court_no) · group_label(NULL=공용)
 ├─< friendship_matches      FK(event_id, t1p1|t1p2|t2p1|t2p2)→players · FK(event_id, court_no)→courts
 │       └─< friendship_score_history (match_id CASCADE)
 ├─< friendship_staff        PK(event_id, user_id) role admin|scorer
 └── friendship_event_ticks  PK(event_id)  ← Realtime 신호
```
- 그룹은 별도 테이블 없이 `group_label`(A~Z 한 글자) 컬럼. 그룹별 코트 배정은 `friendship_courts.group_label` 로 충분해 추가 테이블 불필요.

## 4. 컬럼 · 제약 · 인덱스 요약

| 테이블 | 핵심 컬럼 · 제약 |
|---|---|
| events | slug(소문자-하이픈, UQ) · status draft/roster/draw/live/finished/archived · ops_mode unified/split · **win_score · tie_policy · club_score_rule = NULL(미정)** · club_score_public(기본 false) · banner_* · version |
| clubs | code `^[A-Z0-9_]{2,20}$` · color `#RRGGBB` · logo_url(`/…` 또는 `https://…`) |
| players | display_name 1~30 · normalized_name(생성 컬럼: 공백 제거·소문자) · star_level 0~2 · group_label · active · **생년·연락처 컬럼 없음** |
| courts | court_no 1~20 · group_label(NULL=공용) · active |
| matches | round · seq(UQ per event) · group_label · kind mixed/club_battle · status · court_no · t1p1..t2p2 · score 0~99 · started/completed_at · version<br>CHECK: 4명 서로 다름 · playing⇒court·started_at · waiting⇒court·score NULL · complete⇒score·completed_at<br>**UQ partial `(event_id, court_no) WHERE status='playing'`** |
| score_history | action start/return/complete/amend/cancel/restore · old/new status·score · reason · actor · at |

## 5. 운영 모드(통합 · 독립)

| | unified | split |
|---|---|---|
| 코트 | 모든 활성 코트 공용(group_label NULL 가능) | 코트마다 group_label(A/B) 지정 |
| 투입 | 빈 최저 코트(전체) | 경기 group 의 코트 중 빈 최저 코트. 다른 그룹 코트 지정 시 `court_not_allowed` |
| 대기열 | 전체 waiting(화면에서 그룹 필터 가능) | 그룹별 waiting — A/B 서로 무관하게 시작·종료 |
| 순위 · 클럽 스코어 | 전체/그룹 모두 조회 가능(운영 모드와 무관) | 동일 |

- 운영 모드와 랭킹 표시 범위는 독립(순위 RPC 는 항상 전체 + 그룹별 동시 제공).
- **진행 중 보호**: 진행 중 경기가 있으면 ① ops_mode 변경 ② 해당 코트의 그룹·활성 변경 ③ 해당 선수의 그룹 변경 ④ 대진 교체 — 모두 트리거/RPC 가 거부. (테스트 W1~W3 · K8)
- 별도 행사 2개 방식 미사용(행사 1개 안에서 그룹으로 분리).

## 6. 동시성 · 무결성

| 위협 | 방어(3중) |
|---|---|
| 같은 코트 2경기 | RPC 검사(`court_busy`) + 행사 advisory lock + **partial unique index** |
| 같은 선수 동시 경기 | RPC 검사(`player_busy`) + **BEFORE 트리거(행사 advisory lock 후 재검사)** — RPC 우회 쓰기도 차단(O8) |
| split 그룹-코트 불일치 | RPC(`court_not_allowed`) + 트리거(W9) |
| 행사 간 섞임 | 복합 FK 6개(경기→선수 4 · 경기→코트 · 선수→클럽) (D1) |
| 동시 점수 입력 · 정정 | `FOR UPDATE` 행 잠금 + `p_expected_version` 낙관적 검사(`stale`) + version 은 트리거가 증가 |
| 일괄 등록 부분 반영 | 전부 검증 후 반영. 문제 있으면 아무것도 저장하지 않고 행별 문제 목록 반환(R1·R2) |

## 7. 개인 순위 · 클럽 스코어

- 개인 순위(`friendship_ranking`, 서버 계산): 완료 경기, **동점 경기는 집계 제외**(KDK aggregate 규칙과 동일) → 승수 ↓ → 득실 ↓ → 이름 ↑(`COLLATE "C"` = 가나다) → id ↑. 전체 + 그룹별. 생년 미사용.
- 동점 처리: `tie_policy` NULL/`reject` = 동점 저장 거부 · `exclude` = 저장 허용 + 순위 제외.
- 승리 점수: `win_score` 설정 시 승자 점수 = win_score 만 허용.
- 클럽 스코어(`friendship_club_scores`): `club_score_rule` NULL 이면 계산 안 함. 후보 2종(설정으로 선택):
  - `club_battle_only` — kind=club_battle 경기만, 단일 클럽 팀의 게임 수를 그 클럽에.
  - `per_player_team_games` — 모든 완료 경기, 선수마다 자기 팀 게임 수를 소속 클럽에(혼합 팀은 양 클럽 모두 가산 → 혼합 라운드에서는 양 클럽 동일 증가).
- 숨김: `club_score_public=false` 이면 공개 payload 에 **`club_scores` 키 자체가 없음**(Q3). 관리자 RPC 는 항상 포함.
- ⚠ **역산 가능성**: 공개 payload 에 경기별 점수와 선수 소속이 있으므로 산식을 아는 사람은 합계를 계산할 수 있다. 완전 비공개가 필요하면 숨김 동안 club_battle 경기 점수와 그 경기가 반영된 개인 순위까지 공개 payload 에서 빼야 한다(다음 단계 옵션, 현재 미구현).

## 8. 전광판 URL · 레이아웃

`/tournaments/friendship/[slug]/display?scope=ALL|A|B&layout=FULL|COURTS|RANKING`

| 파라미터 | 값 | fallback |
|---|---|---|
| scope | `ALL`(기본) · 그룹 문자(`A`, `B`…) | 없는 그룹·잘못된 값 → ALL + 화면 구석 작은 경고 |
| layout | `FULL`(기본) · `COURTS` · `RANKING`(후순위) | 잘못된 값 → FULL |

- 표시 코트 = scope 의 활성 코트(실제 코트 번호 그대로, 재번호 없음). 배치는 승인 · 동결된 D2 전광판 디자인(3=한 줄, 4=2+2, 5=위 3+아래 2, 6=3+3)을 따른다 — `lib/friendship/displayParams.ts` `courtGridRows`. KDK 전광판(MAINT-004) 규칙은 재사용하지 않는다. 7 이상 · 범위 밖 진행 경기는 경고 칩.
- FULL: 헤더(두 로고 · 행사명 · 진행 통계) · 코트 · 순위(scope 기준) · 다음 경기(scope) · 클럽 스코어 패널(공개 시. 숨김이면 "공개 예정" 표시).
- COURTS: 코트만 확대(선수명 · 별 · 소속 색 최우선).
- 모니터별 설정은 URL 에만 존재 → 한 모니터 변경이 다른 모니터에 영향 없음. DB 저장 없음.
- 클럽 스코어 공개/숨김은 DB 1곳(events) → 모든 전광판 공통.
- 시나리오: 통합 = `?scope=ALL&layout=FULL` + `?scope=ALL&layout=COURTS` / 독립 = `?scope=A` + `?scope=B`.
- 기존 KDK · TEYEON OPEN 전광판 수정 없음(교류전 전용 컴포넌트, 디자인 패턴만 차용).

## 9. RPC · 권한 매트릭스

| RPC | anon | 회원 | scorer | 행사 admin | CEO/ADMIN |
|---|---|---|---|---|---|
| get_public_friendship_event · get_friendship_banners | ✅ | ✅ | ✅ | ✅ | ✅ |
| get_admin_friendship_event | ✗ | null | ✅ | ✅ | ✅ |
| friendship_start_match · return_match · complete_match | ✗ | forbidden | ✅ | ✅ | ✅ |
| friendship_amend_score · set_match_cancelled | ✗ | forbidden | forbidden | ✅ | ✅ |
| friendship_update_event · upsert_club · upsert_players · set_courts · replace_draw | ✗ | forbidden | forbidden | ✅ | ✅ |
| friendship_create_event · set_staff | ✗ | forbidden | forbidden | forbidden | ✅ |

- ✗ = EXECUTE 권한 자체 없음(permission denied). forbidden = 함수 안 권한 검사.
- CEO/ADMIN = `profiles.role`. KDK 관리자 자동 포함하지 않음(행사별 staff 로 부여) — 결정 필요 시 변경 쉬움.
- 내부 함수(ranking · club_scores · can_* · bump_tick · tg_*) EXECUTE 미부여.
- 모든 SECURITY DEFINER 함수 `search_path = public, pg_temp` 고정(검증 9).
- 8개 테이블 anon/authenticated 의 INSERT/UPDATE/DELETE/TRUNCATE/REFERENCES/TRIGGER 회수(검증 3) — Supabase 기본 ALL GRANT 를 명시 회수.

## 10~13. SQL

| 파일 | 내용 |
|---|---|
| add_friendship_platform.sql | 단일 트랜잭션 · idempotent. 테이블 8 · 인덱스 · 트리거 · 함수 · RLS · GRANT · Realtime |
| rollback_friendship_platform.sql | 완료 경기 있으면 STOP(강제 시 `friendship.force_rollback=on`). friendship 객체만 제거 |
| verify_friendship_platform_pre_READONLY.sql | 8항목(이름 충돌 · 의존 객체 · 기존 행 수 기록) |
| verify_friendship_platform_post_READONLY.sql | 15항목(테이블 · RLS · 권한 · 정책 · 인덱스 · 트리거 · 복합 FK · search_path · EXECUTE · Realtime · 기존 행 수) |

## 14. 단계별 구현 계획(예상)

| 단계 | 내용 | 예상 |
|---|---|---|
| F1 | SQL 운영 적용(사용자) + 검증 | 0.5일 |
| F2 | `lib/friendship/*` 서비스 · 타입 · 파서 포팅 · 매칭 · 단위 테스트 | 1일 |
| F3 | 관리: 설정 · 클럽/로고 · 코트 · 명단 · 대진 붙여넣기/매칭 | 2일 |
| F4 | 현장 operate(투입 · 타이머 · 점수 · 복귀 · 정정 · 모드/그룹 필터) | 1.5일 |
| F5 | 공개 홈 · 대진 · LIVE · MY MATCH · 결과 | 2일 |
| F6 | 전광판(scope · layout · 3~6 코트) | 1.5일 |
| F7 | 메인 배너 · QR · 클럽 스코어 공개 토글 | 0.5일 |
| QA | 가짜 Supabase 브라우저 QA · 실기기 리허설 | 1.5일 |
| 합계 | **약 10.5일**(P0: F1~F4 · F5 일부 · F6 · F7 ≈ 8일) | |

## 15. Claude Design 전달 IA · 화면 목록

공개(모바일 우선 · PC 전체 폭)
1. 홈 — 두 클럽 로고 · 행사명 · 상태 배지(준비/명단/대진/LIVE/종료) · 일정/장소 · 바로가기
2. 참가자 — 클럽 탭 · 그룹 필터 · 이름(소속 색) + ★★/★
3. 대진 — 라운드 탭 · 그룹 · 코트 · 클럽 대항전 강조
4. MY MATCH — 이름 검색 → 내 경기 · 진행/대기 · 코트 투입 알림
5. LIVE — 진행 코트 · 통합/그룹 순위 탭 · 클럽 스코어(공개/공개 예정)
6. 결과 — 최종 순위 · 클럽 결과 · 공유 이미지

전광판(1920×1080 캔버스)
7. FULL(scope ALL/A/B) · 8. COURTS · 9. RANKING(후순위)

운영
10. 설정(정책값: 승리 점수 · 동점 · 산식 · 운영 모드 · 배너) 11. 클럽 · 로고 12. 코트 배정(split 시 그룹)
13. 명단(회원 검색 선택 · 외부 일괄 붙여넣기 미리보기 · 문제 행 표시) 14. 대진 붙여넣기(일치/미매칭/동명이인/중복 → 해결 후 저장)
15. 현장 operate(그룹 필터 · 코트 보드 · 대기열 · 점수 입력 · 정정 이력) 16. 클럽 스코어 공개 토글(확인) 17. 운영진(scorer/admin 부여)

메인
18. 이벤트 배너(로고 2 · 행사명 · D-day/LIVE) · QR 공유 시트

디자인 규칙: 소속 색 2개는 A/B 조 색(파랑/주황)과 겹치지 않게 · 별은 이름 뒤 아이콘(전광판 가독) · 코트 번호는 실제 번호.

## 16-A. 행사 상태별 허용 범위(`friendship_status_allows` 단일 정의)

| 작업 | draft | roster | draw | live | finished | archived |
|---|---|---|---|---|---|---|
| 클럽 · 코트 · 선수 등록/수정(setup) | ✅ | ✅ | ✅ | ✅ | ✗ | ✗ |
| 대진 교체(draw) | ✅ | ✅ | ✅ | ✗ | ✗ | ✗ |
| 투입 · 복귀 · 완료(play) | ✗ | ✗ | ✗ | ✅ | ✗ | ✗ |
| 점수 정정 · 경기 취소/복원(amend, 행사 admin 이상) | ✗ | ✗ | ✅ | ✅ | ✅ | ✗ |
| 행사 설정 변경 | ✅ | ✅ | ✅ | ✅ | ✅ | 상태만(CEO/ADMIN) |
| 공개 payload · 배너 | 비공개 | 공개 | 공개 | 공개 | 공개 | 공개 · 배너 제외 |

live 진입 조건(트리거): win_score · tie_policy 설정 · 활성 코트 ≥1 · 대기 경기 ≥1 · split 이면 모든 경기에 그룹 + 그룹마다 활성 코트 ≥1. 투입 RPC 도 규칙 미정이면 `rules_not_set`.

## 16-B. 완료 경기 이후 변경 정책(집계 오염 방지)

| 변경 | 정책 |
|---|---|
| win_score · tie_policy | 완료 경기 1건 이상이면 변경 거부 |
| club_score_rule | 공개 중이면 변경 거부(숨김 후 변경 가능 — 재계산일 뿐 데이터 변경 아님) |
| 선수 소속 · 그룹 · 비활성화 | 진행/완료 경기에 나온 선수는 거부 |
| 선수 표시 이름 · 별 · 회원 연결 | 허용(집계 키 아님) |
| 대진 교체 | live 이후 거부 + 진행/완료 경기 있으면 거부 |
| 점수 정정 | admin 이상 · 사유 필수 · 이력 기록 · 규칙(승리 점수/동점) 재검증 |

## 16-C. 잠금 순서 · 다중 연결 동시성

- 모든 쓰기 RPC 잠금 순서 고정: **① 행사 advisory lock(`friendship_lock_event`) → ② 행사 행 FOR UPDATE → ③ 경기 행 FOR UPDATE**. 트리거는 같은 advisory 키를 같은 트랜잭션에서 재진입. 서로 다른 순서로 잡는 경로가 없어 RPC 간 교착 없음(초안의 start_match 는 경기 행 → advisory 순서였고 replace_draw 와 역순이라 교착 가능성이 있어 수정).
- 행사 단위 직렬화라 한 행사 안의 쓰기는 순차 처리(40명 · 6코트 규모에서 대기 시간은 ms 단위). 다른 행사 · 기존 KDK 와는 잠금 키가 달라 서로 막지 않음.
- 최종 방어: partial unique index(코트) · 트리거(선수 · 그룹 코트)는 잠금과 무관하게 DB 가 보장.
- **다중 연결 검증 계획**(PGlite 는 단일 연결이라 미검증): F4 리허설 단계에서 운영 DB 에 리허설 전용 행사(`zz-rehearsal-…`, draft→live)를 RPC 로 만든 뒤 브라우저 2~3대 + SQL Editor 2탭에서 ① 같은 경기 동시 투입 ② 같은 선수 다른 경기 동시 투입 ③ 같은 코트 동시 지정 ④ 동시 점수 입력 ⑤ 투입 중 대진 교체를 시도해 결과(`stale` · `player_busy` · `court_busy` · `court_conflict` · `event_status_not_allowed`)를 확인. 종료 후 리허설 행사는 CEO 가 정리(생성 · 정리 범위는 실행 전 별도 보고 · 승인). 실데이터 없는 상태에서의 rollback-only 다중 연결 검증은 서로의 미커밋 데이터를 볼 수 없어 의미가 없으므로 리허설 방식으로 대체.

## 17. 운영 적용 전 최종 검토(12항목)

| # | 항목 | 결과 · 근거 |
|---|---|---|
| 1 | SECURITY DEFINER search_path · EXECUTE | 전부 `public, pg_temp` 고정(post 9) · 역할별 최소 EXECUTE(post 10~12) |
| 2 | PUBLIC 기본 실행권 회수 | 모든 friendship 함수 `revoke all … from public, anon, authenticated` 후 필요한 것만 부여. Supabase 기본 ALL GRANT 재현 환경에서 anon 운영 RPC · 내부 함수 거부 확인(S4 · S5) |
| 3 | 행사별 staff 범위 | 권한 판정이 항상 대상 행사 id 기준. 다른 행사 admin 은 투입 · 설정 · 관리자 조회 모두 거부(X1~X3) · staff 부여는 CEO/ADMIN 만(X4) |
| 4 | draft 노출 | 공개 payload · 배너 모두 draft 제외(E4) · archived 는 배너 제외(Z9) |
| 5 | 숨김 시 club_scores | 키 자체 미포함(G3 · Q3) · 공개 전환 시 포함(Q4) · 역산 가능성은 7장에 명시 |
| 6 | 상태별 허용 범위 | 16-A 표 · 테스트 L1~L4 · Z1~Z8 |
| 7 | 완료 후 소속/그룹/대진 변경 | 16-B · V3 · V4 · K8 · L4 |
| 8 | 완료 후 규칙 · 산식 변경 | 16-B · V1 · V2 · Q5 · Q6 |
| 9 | 다중 연결 잠금 순서 | 16-C(잠금 순서 수정 · 리허설 검증 계획) |
| 10 | Realtime · ticks 조회 | publication 에 ticks 만(post 13) · anon SELECT 컬럼 3개 · 정책 1개(post 4 · 5 · T1) · 점수 테이블 anon 조회 거부(T2) |
| 11 | 기존 객체 충돌 | 적용 전 검증 1 · 2(이름 충돌 없음) · 의존 객체 확인 3~7 · 새 객체 전부 `friendship_` 접두사 · 기존 테이블 무변경(I1 · RB4) · members FK 는 ON DELETE SET NULL(회원 삭제를 막지 않음) |
| 12 | 한국어 가나다순 | `COLLATE "C"` = UTF-8 바이트 순서 = 유니코드 코드포인트 순서 → 완성형 한글은 가나다순(Y1: 1 < Z < 가 < 가나 < 까 < 나 < 다 < 하). 숫자 · 영문은 한글보다 앞. DB 로케일과 무관하게 동일 |

## 16. 미확정 정책 · 리스크

미확정(설정값으로 수용, 하드코딩 없음): 인원 · 그룹 편성 · 코트 수 · 운영 모드 · 혼합 파트너 구성 · 클럽 대항전 구성 · 승리 점수 · 동점 처리 · 클럽 스코어 산식 · 시상 기준 · scorer 범위 확대.

리스크
1. 클럽 스코어 역산(7장) — 완전 비공개가 필요하면 추가 옵션 구현 필요.
2. 혼합 파트너의 클럽 귀속 — `per_player_team_games` 는 혼합 라운드에서 양 클럽 동일 증가. 산식 확정 필요.
3. 현장 점수 입력자 로그인 — MINAMZ 운영진이 입력하려면 TEYEON 앱 계정 + staff 부여 필요.
4. 동시성 검증 한계 — PGlite 는 단일 연결이라 실제 병렬 경쟁은 운영 리허설에서 확인(advisory lock · unique index 로 설계상 차단).
5. 일정 — 12월 중순 행사까지 약 10.5일 분량. P0 우선 + 행사 2~3일 전 리허설 권장.
6. 로고 자산 — MINAMZ 로고 사용 허락 · 원본 파일.

## 18. F1.1 변경 요약(2026-12-03 운영 적용)

SQL: `add_friendship_f1_1_safety.sql`(F1 위에 추가 · F1 파일 무변경) · `rollback_friendship_f1_1_safety.sql` ·
`verify_friendship_f1_1_{preflight,post}_READONLY.sql` · `verify_friendship_f1_1_permissions_ROLLBACK_ONLY.sql`.
운영 검증: preflight 9/9 · post 13/13 · 권한 실측 46/46 · 데이터 무결성 12/12. 로컬: `scripts/verify_friendship_f1_1_sql.mjs`(PGlite).

| 항목 | 내용 |
|---|---|
| G1 시작 시각 | `friendship_events.starts_at`(timestamptz). 서울 기준 날짜 = `event_date`(제약). 입력은 시간대 포함 ISO 필수 |
| G4 종료 | 대기 · 진행 경기가 있으면 finished 불가(`unfinished_matches`). 취소 경기는 제외 |
| G5 상태 전환 | 한 단계씩만: draft⇄roster⇄draw⇄live→finished⇄archived, finished→live. live→draw 는 진행 · 완료 경기 0 일 때만(`has_progress_matches`). archived 진입 · 해제는 CEO/ADMIN 만. archived 행사의 클럽 · 선수 · 코트 · 경기 쓰기는 트리거가 차단 |
| G8 권한 구분 | 운영 payload 에 `is_full_admin` · `staff_role` 추가(`my_role` 유지) |
| G3 운영진 목록 | `friendship_list_staff(p_event)` — 행사 admin 이상 · user_id · role · nickname · granted_at 만 |
| G9 그룹 순위 | 운영 payload `ranking_groups`(공개 `ranking.groups` 와 같은 서버 계산) |
| G11 Realtime | 공개 payload `event.event_id` → ticks 를 행사별로 구독. 끊기면 제한 polling(10초 이상), 재연결 시 1회 재조회 |
| G17 비활성 선수 | 대기 · 진행 · 완료 경기 선수 비활성화 불가(`deactivate_blocked`). `start_match` 가 active 재확인(`inactive_player`) |
| G16 당일 대진 변경 | `friendship_save_waiting_match` — 대기 경기 1건 추가 · 수정만(행사 admin 이상 · version 잠금 · `draw_add`/`draw_edit` 이력 + 전후 스냅샷). 진행 · 완료 · 취소 경기와 점수는 바꾸지 않음 |
| G12 재시도 | `lib/supabaseRetryPolicy.ts` NO_RETRY_RPCS 에 교류전 쓰기 RPC 13개(정확 일치). 응답 유실 시 자동 재전송 없이 재조회로 확인 |

9장 권한표 추가분: `friendship_list_staff` · `friendship_save_waiting_match` = anon ✗ · 회원 forbidden · scorer forbidden · 행사 admin ✅ · CEO/ADMIN ✅.
authenticated 전용 RPC 는 15개(F1 13 + 2) — F1 post 검증 12번(13개 기준)은 F1.1 적용 후 false 가 정상이며 F1.1 post 7번으로 판정한다.
