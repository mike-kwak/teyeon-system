// FRIENDSHIP 교류전 — 운영 콘솔 경로 판정(단일 출처). 의존성 없음(middleware · admin layout · 화면이 공유).
//
//   /admin/friendship            행사 목록 · 열기      → F1.2: 로그인한 사용자 '진입'만 허용(행사 운영진이 다른 기기에서도 자기 행사를 찾게).
//                                                       실제 목록 = 서버 RPC friendship_list_admin_events(CEO/ADMIN 전체 · 운영진은 자기 행사 · 그 밖 forbidden).
//   /admin/friendship/new        행사 생성             → 기존 /admin 규칙 그대로(CEO/ADMIN 만)
//   /admin/friendship/<slug>/**  행사 운영 콘솔        → 로그인한 사용자 누구나 '진입'만 허용.
//                                                       실제 권한 = 서버 RPC(get_admin_friendship_event 가 행사 운영진이 아니면 null ·
//                                                       모든 쓰기 RPC 가 행사 단위 권한 검사). 화면은 null 이면 아무 데이터도 보여 주지 않는다.
//   ⚠ 다른 /admin 경로의 권한은 바꾸지 않는다. '/admin/friendshipX' 는 어느 쪽도 아니다. /admin/friendship/new 는 CEO/ADMIN 만.

/** /admin/friendship 바로 아래 정적 경로 — 이 이름의 행사 slug 는 쓸 수 없다. */
export const FRIENDSHIP_RESERVED_SLUGS: ReadonlySet<string> = new Set(['new']);

const CONSOLE_PATH = /^\/admin\/friendship\/([^/?#]+)(?:\/[^?#]*)?$/;

/** 행사 콘솔 경로면 slug, 아니면 null. */
export function friendshipConsoleSlugFromPath(pathname: string | null | undefined): string | null {
  const m = CONSOLE_PATH.exec(pathname || '');
  if (!m) return null;
  let seg: string;
  try {
    seg = decodeURIComponent(m[1]);
  } catch {
    return null;
  }
  if (!seg || FRIENDSHIP_RESERVED_SLUGS.has(seg)) return null;
  return seg;
}

/** 교류전 행사 목록 경로(/admin/friendship · 끝 슬래시 허용)만 true. 쿼리 · 해시는 pathname 에 없다. */
export const isFriendshipEventListPath = (pathname: string | null | undefined): boolean =>
  /^\/admin\/friendship\/?$/.test(pathname || '');

export const isFriendshipEventConsolePath = (pathname: string | null | undefined): boolean =>
  friendshipConsoleSlugFromPath(pathname) !== null;
