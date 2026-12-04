// TEYEON 메인 교류전 배너(F7) — 상태별 표시 규칙(순수 함수).
//   서버(get_friendship_banners)가 배너 켜짐 · 기간 · draft/archived 제외를 이미 판정한다. 화면은 한 번 더 상태를 확인해
//   roster · draw · live · finished 만 보이고, 그 밖(archived 등 예상 밖 값)은 숨긴다.

export const BANNER_STATUSES = ['roster', 'draw', 'live', 'finished'] as const;
export type BannerStatus = (typeof BANNER_STATUSES)[number];
export const isBannerStatus = (s: string): s is BannerStatus => (BANNER_STATUSES as readonly string[]).includes(s);

/** 상태별 바로가기(공개 참가자 화면 경로 · 공개 홈 기준 상대 경로). */
export function bannerCtas(status: BannerStatus): Array<{ label: string; path: string; primary?: boolean }> {
  switch (status) {
    case 'roster': return [{ label: '참가 명단 확인', path: '/players', primary: true }, { label: '교류전 홈', path: '' }];
    case 'draw': return [{ label: '대진표', path: '/draw', primary: true }, { label: 'MY MATCH', path: '/my' }];
    case 'live': return [{ label: 'LIVE 코트', path: '/live', primary: true }, { label: '실시간 순위', path: '/results' }];
    case 'finished': return [{ label: '공식 경기 결과', path: '/results?tab=final', primary: true }, { label: '교류전 홈', path: '' }];
  }
}

/** 운영진 바로가기 — 행사 관리자는 운영 콘솔, 입력 담당은 경기 운영 · 둘 다 전광판 설정(기존 권한 그대로). */
export function staffLinks(slug: string, myRole: 'admin' | 'scorer'): Array<{ label: string; href: string }> {
  const base = `/admin/friendship/${encodeURIComponent(slug)}`;
  return [
    myRole === 'admin' ? { label: '운영 콘솔', href: base } : { label: '경기 운영', href: `${base}/operate` },
    { label: '전광판 설정', href: `${base}/display` },
  ];
}
