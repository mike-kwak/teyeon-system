// FRIENDSHIP 교류전 — 행사별 독립 PWA(홈 화면 앱) manifest 조립(F15.1). 순수 함수만 — 서버 Route · layout 이 공유한다.
//
//   · 기존 TEYEON PWA(public/manifest.json · start_url '/')와 별개 앱: id · start_url · scope 를 행사 HOME 경로 하나로 맞춘다.
//   · scope 는 끝에 '/' 를 붙이지 않는다 — Next 가 '/<slug>/' 를 '/<slug>' 로 308 이동시키므로 '/' 를 붙이면 HOME 이 scope 밖이 된다.
//     (부작용: 문자열 접두 규칙상 '<slug>-…' 형태의 다른 slug 도 scope 안이 된다 → slug 를 정할 때 다른 행사 slug 뒤에 '-…' 를 붙인 이름은 피한다.)
//   · ⚠ 개인 입력 토큰(#pass=…)은 어디에도 넣지 않는다: 입력은 slug(형식 검사 통과) · 행사 제목뿐, 쿼리 · 해시 없음.
//   · 아이콘은 독립 경로(public/friendship/pwa/)의 고정 파일명 — 최종 디자인으로 파일만 바꾸면 된다(코드 변경 없음).

/** DB check 제약과 같은 slug 형식(friendship_events.slug). */
export const FRIENDSHIP_SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export function isFriendshipSlug(slug: unknown): slug is string {
  return typeof slug === 'string' && slug.length >= 3 && slug.length <= 60 && FRIENDSHIP_SLUG_RE.test(slug);
}

/** 행사 HOME 경로 = PWA id · start_url · scope. */
export function friendshipAppPath(slug: string): string {
  return `/tournaments/friendship/${slug}`;
}

export function friendshipManifestPath(slug: string): string {
  return `${friendshipAppPath(slug)}/manifest.webmanifest`;
}

export const FRIENDSHIP_PWA_SHORT_NAME = 'FRIENDSHIP';
export const FRIENDSHIP_PWA_FALLBACK_NAME = 'FRIENDSHIP MATCH';
/** 교류전 공개 화면 배경(publicStyles --fm-navy) — 실행 화면 · 상태 표시줄 색. */
export const FRIENDSHIP_PWA_BG = '#F4F8FC';
export const FRIENDSHIP_PWA_THEME = '#F4F8FC';

export const FRIENDSHIP_PWA_ICON_DIR = '/friendship/pwa';
export const FRIENDSHIP_PWA_ICONS = {
  any192: `${FRIENDSHIP_PWA_ICON_DIR}/icon-192.png`,
  any512: `${FRIENDSHIP_PWA_ICON_DIR}/icon-512.png`,
  maskable512: `${FRIENDSHIP_PWA_ICON_DIR}/icon-maskable-512.png`,
  apple180: `${FRIENDSHIP_PWA_ICON_DIR}/apple-touch-icon.png`,
} as const;

/** 행사 제목 → 앱 전체 이름. 제어문자 제거 · 공백 정리 · 길이 제한, 비면 대체 이름. */
export function friendshipAppName(title: unknown): string {
  if (typeof title !== 'string') return FRIENDSHIP_PWA_FALLBACK_NAME;
  // eslint-disable-next-line no-control-regex
  const t = title.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60).trim();
  return t || FRIENDSHIP_PWA_FALLBACK_NAME;
}

export interface FriendshipWebManifest {
  id: string;
  name: string;
  short_name: string;
  description: string;
  lang: string;
  start_url: string;
  scope: string;
  display: 'standalone';
  background_color: string;
  theme_color: string;
  icons: { src: string; sizes: string; type: string; purpose: 'any' | 'maskable' }[];
}

export function buildFriendshipManifest(slug: string, title: unknown): FriendshipWebManifest {
  if (!isFriendshipSlug(slug)) throw new Error('invalid friendship slug');
  const path = friendshipAppPath(slug);
  return {
    id: path,
    name: friendshipAppName(title),
    short_name: FRIENDSHIP_PWA_SHORT_NAME,
    description: '클럽 교류전 — 선수 명단 · 대진표 · 내 경기 · 실시간 코트 · 순위',
    lang: 'ko',
    start_url: path,
    scope: path,
    display: 'standalone',
    background_color: FRIENDSHIP_PWA_BG,
    theme_color: FRIENDSHIP_PWA_THEME,
    icons: [
      { src: FRIENDSHIP_PWA_ICONS.any192, sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: FRIENDSHIP_PWA_ICONS.any512, sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: FRIENDSHIP_PWA_ICONS.maskable512, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}

/** 앱 실행 여부(홈 화면 앱 · 설치 앱). SSR 에서는 false. */
export function isStandaloneDisplay(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (window.matchMedia?.('(display-mode: standalone)').matches) return true;
    if (window.matchMedia?.('(display-mode: fullscreen)').matches) return true;
  } catch { /* noop */ }
  return (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
}
