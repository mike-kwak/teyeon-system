'use client';

// 클럽 스코어 — 서버가 공개(club_score_public + 산식 설정)로 준 club_scores 가 있을 때만 그린다.
//   숨김이면 아무것도 그리지 않는다(점수 · 승리 클럽 · 요약 모두 없음). 클라이언트에서 다시 계산하지 않는다.

import React from 'react';
import type { PublicEventPayload } from '@/lib/friendship/types';
import { publicClubScoreView } from '@/lib/friendship/ranking';
import { clubLogo, orderedClubs } from './PublicKit';

export function ClubScoreCard({ p, title = 'CLUB SCORE' }: { p: PublicEventPayload; title?: string }) {
  const v = publicClubScoreView(p);
  if (v.visibility !== 'shown') return null;
  const clubs = orderedClubs(p.clubs);
  const rows = clubs.map((c) => ({ c, s: v.rows.find((r) => r.club_code === c.code) ?? null })).slice(0, 2);
  if (rows.length < 2) return null;
  return (
    <section className="fp-card" aria-label="클럽 스코어">
      <div className="fp-sec"><h2 className="fp-num" style={{ letterSpacing: '.14em' }}>{title}</h2><small>누적 게임 · 서버 집계</small></div>
      <div className="fp-club">
        {rows.map(({ c, s }, i) => (
          <React.Fragment key={c.code}>
            {i === 1 && <span className="fp-num" style={{ fontSize: 26, color: 'var(--fm-text-4)' }}>:</span>}
            <div>
              {clubLogo(c) && <img src={clubLogo(c)!} alt="" />}
              <b>{s ? s.games : 0}</b>
              <span className="fp-muted" style={{ fontSize: 12 }}>{c.short_name || c.name}</span>
            </div>
          </React.Fragment>
        ))}
      </div>
    </section>
  );
}
