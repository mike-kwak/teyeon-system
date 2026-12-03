// FRIENDSHIP 교류전 — 운영 콘솔 경로 판정(단일 출처). 의존성 없음(middleware · admin layout · 화면이 공유).
//
//   /admin/friendship            행사 목록 · 열기      → 기존 /admin 규칙 그대로(CEO/ADMIN 만)
//   /admin/friendship/new        행사 생성             → 기존 /admin 규칙 그대로(CEO/ADMIN 만)
//   /admin/friendship/<slug>/**  행사 운영 콘솔        → 로그인한 사용자 누구나 '진입'만 허용.
//                                                       실제 권한 = 서버 RPC(get_admin_friendship_event 가 행사 운영진이 아니면 null ·
//                                                       모든 쓰기 RPC 가 행사 단위 권한 검사). 화면은 null 이면 아무 데이터도 보여 주지 않는다.
//   ⚠ 다른 /admin 경로의 권한은 바꾸지 않는다. '/admin/friendshipX' · '/admin/friendship' 자체는 콘솔 경로가 아니다.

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

export const isFriendshipEventConsolePath = (pathname: string | null | undefined): boolean =>
  friendshipConsoleSlugFromPath(pathname) !== null;
