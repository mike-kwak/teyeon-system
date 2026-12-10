'use client';

// F15.1 — 홈 화면 앱(standalone)으로 실행 중인지. 첫 렌더(SSR · 수화)는 false → 마운트 후 실제 값.
//   용도: 교류전 앱 scope 밖(TEYEON 클럽 · HOME) 링크를 별도 브라우징 컨텍스트로 열어 앱에서 교류전으로 돌아올 수 있게 한다.

import React from 'react';
import { isStandaloneDisplay } from '@/lib/friendship/pwaManifest';

export function useStandaloneApp(): boolean {
  const [standalone, setStandalone] = React.useState(false);
  React.useEffect(() => { setStandalone(isStandaloneDisplay()); }, []);
  return standalone;
}

/** scope 밖 링크 속성 — 앱 실행 중이면 새 창(브라우저)으로, 일반 브라우저에서는 기존과 같이 같은 탭. */
export function outOfScopeLinkProps(standalone: boolean): { target?: '_blank'; rel?: string } {
  return standalone ? { target: '_blank', rel: 'noopener' } : {};
}
