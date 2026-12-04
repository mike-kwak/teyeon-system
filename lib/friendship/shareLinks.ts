// FRIENDSHIP 교류전 — 공개 링크 공유(F7 · 순수 함수).
//   공유 URL = 현재 운영 origin + 공개 경로(/tournaments/friendship/<slug>/…) 만.
//   ⚠ 개인 선택(MY MATCH localStorage) · 회원 id · 관리자 경로 · 토큰 · 그 밖 쿼리는 넣지 않는다.
//   공유 실행(Web Share → 복사 → 주소 직접 표시)은 KDK FINAL REPORT 의 shareOrCopy 를 그대로 쓴다(수정 없음).

export type PublicLinkKind = 'home' | 'draw' | 'results';

const PATH: Record<PublicLinkKind, string> = { home: '', draw: '/draw', results: '/results?tab=final' };
export const LINK_LABEL: Record<PublicLinkKind, string> = { home: '교류전 공개 홈', draw: '공개 대진표', results: '공식 결과' };

/** origin 은 'https://host[:port]' 만 받는다(경로 · 쿼리 · 해시가 붙어 있으면 버린다). 잘못된 값이면 null. */
export function cleanOrigin(origin: string | null | undefined): string | null {
  try {
    const u = new URL(String(origin ?? ''));
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return u.origin;
  } catch {
    return null;
  }
}

export function publicLink(origin: string, slug: string, kind: PublicLinkKind): string | null {
  const o = cleanOrigin(origin);
  const s = String(slug ?? '').trim();
  if (!o || !s) return null;
  return `${o}/tournaments/friendship/${encodeURIComponent(s)}${PATH[kind]}`;
}

/** 공유 시트 문구 — 행사명 + 링크 종류만(선수 이름 · 점수는 넣지 않는다). */
export function publicShareData(origin: string, slug: string, title: string, kind: PublicLinkKind): { url: string; title: string; text: string } | null {
  const url = publicLink(origin, slug, kind);
  if (!url) return null;
  const t = String(title ?? '').trim() || 'FRIENDSHIP MATCH';
  return { url, title: `${t} · ${LINK_LABEL[kind]}`, text: `TEYEON × MINAMZ ${t} — ${LINK_LABEL[kind]}` };
}

/** 공유 링크 검사(QA · 단위 테스트): 공개 경로만 · 금지 정보 없음. */
export function isSafePublicLink(url: string): boolean {
  try {
    const u = new URL(url);
    if (!/^\/tournaments\/friendship\/[^/]+(\/draw|\/results)?$/.test(u.pathname)) return false;
    const keys = Array.from(u.searchParams.keys());
    if (keys.some((k) => k !== 'tab') || (keys.length && u.searchParams.get('tab') !== 'final')) return false;
    return !u.hash && !/admin|token|member|uuid|auth/i.test(u.search);
  } catch {
    return false;
  }
}
