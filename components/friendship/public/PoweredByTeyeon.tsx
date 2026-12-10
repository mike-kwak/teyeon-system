'use client';

// FRIENDSHIP 공개 화면 하단 — 작은 'POWERED BY TEYEON SYSTEM' 영역(HOME · 공식 결과에만).
//   · 경기 정보보다 낮은 시각 우선순위: 카드 · 그림자 · 로고 없음 · 얇은 구분선 + 작은 글씨.
//   · 클럽 둘러보기 = 기존 공개 /club(비로그인 공개 · 공개 RPC 만 사용)을 같은 탭으로 → 브라우저 뒤로가기로 교류전 복귀.
//   · 인스타그램 = 기존 공개 상수(getTeyeonInstagramUrl) · 새 탭(noopener).
//   · MY MATCH · LIVE · DRAW · 순위 · 전광판 · 운영 화면에는 넣지 않는다.

import React from 'react';
import Link from 'next/link';
import { getTeyeonInstagramUrl } from '@/lib/publicClubService';
import { outOfScopeLinkProps, useStandaloneApp } from './useStandaloneApp';

export default function PoweredByTeyeon() {
  const ig = getTeyeonInstagramUrl();
  // F15.1 — 홈 화면 앱에서는 /club 이 앱 scope 밖 → 새 창으로(앱은 교류전에 그대로 남는다). 일반 브라우저는 기존처럼 같은 탭.
  const standalone = useStandaloneApp();
  return (
    <aside className="fp-pw" aria-label="POWERED BY TEYEON SYSTEM" data-powered-by="teyeon">
      <p className="fp-pw-e fp-num">POWERED BY</p>
      <p className="fp-pw-t fp-num">TEYEON SYSTEM</p>
      <p className="fp-pw-d">테니스의 즐거움을 기술로 연결합니다.</p>
      <div className="fp-pw-a">
        <Link href="/club" data-powered-link="club" {...outOfScopeLinkProps(standalone)}>TEYEON 클럽 둘러보기</Link>
        {ig && <a href={ig} target="_blank" rel="noopener noreferrer" data-powered-link="instagram">공식 인스타그램</a>}
      </div>
    </aside>
  );
}
