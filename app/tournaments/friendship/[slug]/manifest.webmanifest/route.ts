// FRIENDSHIP 교류전 행사별 PWA manifest(F15.1) — GET /tournaments/friendship/<slug>/manifest.webmanifest
//   · slug 형식이 아니면 404. 공개 RPC(anon · draft 제외)로 제목만 읽는다 — 공개되지 않은 행사(null)는 404.
//   · RPC 일시 실패는 대체 이름으로 응답(짧은 캐시) — 설치 자체를 막지 않는다.
//   · 응답에는 slug · 제목 · 고정 아이콘 경로만 들어간다(개인 토큰 · 쿼리 · 해시 없음).
//   · 이 Route 는 [slug]/layout 밖(Route Handler)이라 화면 · 실시간 구독과 무관하다.

import { buildFriendshipManifest, isFriendshipSlug } from '@/lib/friendship/pwaManifest';

export const dynamic = 'force-dynamic';

const RPC_TIMEOUT_MS = 3000;

type TitleLookup = { kind: 'found'; title: unknown } | { kind: 'missing' } | { kind: 'error' };

async function lookupTitle(slug: string): Promise<TitleLookup> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
  if (!url || !key) return { kind: 'error' };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), RPC_TIMEOUT_MS);
  try {
    const res = await fetch(`${url.replace(/\/+$/, '')}/rest/v1/rpc/get_public_friendship_event`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_slug: slug }),
      cache: 'no-store',
      signal: ctrl.signal,
    });
    if (!res.ok) return { kind: 'error' };
    const data: unknown = await res.json();
    if (data === null) return { kind: 'missing' };
    const ev = (data as { event?: { title?: unknown } } | undefined)?.event;
    return ev ? { kind: 'found', title: ev.title } : { kind: 'error' };
  } catch {
    return { kind: 'error' };
  } finally {
    clearTimeout(timer);
  }
}

export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug: raw } = await params;
  let slug = raw;
  try { slug = decodeURIComponent(raw); } catch { /* 형식 검사에서 걸러진다 */ }
  if (!isFriendshipSlug(slug)) {
    return new Response('Not Found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }
  const found = await lookupTitle(slug);
  if (found.kind === 'missing') {
    return new Response('Not Found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }
  const manifest = buildFriendshipManifest(slug, found.kind === 'found' ? found.title : null);
  const maxAge = found.kind === 'found' ? 300 : 60;
  return new Response(JSON.stringify(manifest), {
    status: 200,
    headers: {
      'Content-Type': 'application/manifest+json; charset=utf-8',
      'Cache-Control': `public, max-age=${maxAge}, s-maxage=${maxAge}`,
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
