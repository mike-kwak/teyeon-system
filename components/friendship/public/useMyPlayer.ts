'use client';

// MY MATCH 선택 기억 — 이 기기 localStorage · 행사별 키(event_id 우선). 인증이 아니다(조회 편의만).
//   저장된 선수가 지금 공개 명단에 없으면(비활성 · 다른 행사) 무시한다 → 선택 화면.
//   저장소가 막힌 브라우저(사생활 보호 등)에서도 화면은 그대로 동작한다(기억만 빠짐).

import React from 'react';
import type { PublicEventPayload } from '@/lib/friendship/types';
import { myPlayerStorageKey, resolveStoredPlayer } from '@/lib/friendship/publicModel';

function readKey(key: string): string | null {
  try { return window.localStorage.getItem(key); } catch { return null; }
}
function writeKey(key: string, v: string | null) {
  try { if (v) window.localStorage.setItem(key, v); else window.localStorage.removeItem(key); } catch { /* 저장소 차단 */ }
}

export function useMyPlayer(p: PublicEventPayload) {
  const key = myPlayerStorageKey({ event_id: p.event.event_id ?? null, slug: p.event.slug });
  const [raw, setRaw] = React.useState<string | null>(null);
  const [loaded, setLoaded] = React.useState(false);
  React.useEffect(() => { setRaw(readKey(key)); setLoaded(true); }, [key]);
  const playerId = loaded ? resolveStoredPlayer(raw, p.players) : null;
  /** 저장은 했지만 지금 명단에 없는 선수(비활성 · 삭제). 화면 안내용. */
  const stale = loaded && !!raw && playerId === null;
  const select = React.useCallback((id: string | null) => { writeKey(key, id); setRaw(id); }, [key]);
  return { playerId, select, loaded, stale };
}
