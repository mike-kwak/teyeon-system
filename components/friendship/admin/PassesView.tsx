'use client';

// F11 참가자 입력 링크 — 행사 관리자(admin) 이상. 승리팀 대표 '최초 결과 입력'용 개인 링크 발급 · 재발급 · 폐기 · 현황.
//   ⚠ 링크 원문은 발급 응답에서 '지금 이 화면'에만 보인다(DB 에는 해시만). 화면을 떠나면 다시 볼 수 없다 → 필요하면 재발급.
//   ⚠ 링크 = 본인만. 다른 사람에게 전달되면 그 사람이 대신 입력할 수 있다 → 분실 · 오전달 시 즉시 재발급(이전 링크 무효).
//   ⚠ 권한 판정은 서버(friendship_issue/revoke/list_player_passes · 행사 admin 이상). scorer 는 발급할 수 없다.

import React from 'react';
import {
  issueParticipantPasses, listParticipantPasses, participantLink, revokeParticipantPasses, type PassStatus,
} from '@/lib/friendship/participantPass';
import { useConsole } from './ConsoleContext';
import { Alert, ConfirmModal, Empty, PlayerToken, Spinner, Tag } from './ui';

const fmt = (iso: string | null) => {
  if (!iso) return '';
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) : '';
};

type Confirm = { kind: 'reissue'; ids: string[] | null; label: string } | { kind: 'revoke'; ids: string[] | null; label: string };

export default function PassesView() {
  const { payload, reload } = useConsole();
  const ev = payload?.event;
  const [rows, setRows] = React.useState<PassStatus[] | null>(null);
  const [err, setErr] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [links, setLinks] = React.useState<Map<string, string>>(new Map());
  const [msg, setMsg] = React.useState<string | null>(null);
  const [confirm, setConfirm] = React.useState<Confirm | null>(null);
  const [days, setDays] = React.useState(3);

  const load = React.useCallback(async () => {
    if (!ev) return;
    const r = await listParticipantPasses(ev.id);
    if (r.ok) { setRows(r.data.players); setErr(null); }
    else setErr(r.reason === 'forbidden' ? '행사 관리자만 볼 수 있습니다.' : r.reason === 'invalid_response' || r.error ? '서버가 아직 참가자 입력 링크(F1.3)를 지원하지 않거나 연결에 실패했습니다.' : `불러오지 못했습니다(${r.reason}).`);
  }, [ev]);
  React.useEffect(() => { void load(); }, [load]);

  if (!payload || !ev) return <Spinner dark />;
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const clubCode = new Map(payload.clubs.map((c) => [c.id, c.code]));
  const pl = new Map(payload.players.map((p) => [p.id, p]));
  const canIssue = !['finished', 'archived'].includes(ev.status);

  async function issue(ids: string[] | null, reissue: boolean) {
    if (busy || !ev) return;
    setBusy(true); setMsg(null);
    try {
      const r = await issueParticipantPasses({ eventId: ev.id, playerIds: ids, reissue, validDays: days });
      if (!r.ok) { setMsg(r.reason === 'event_status_not_allowed' ? '종료 · 보관된 행사에는 발급할 수 없습니다.' : r.reason === 'forbidden' ? '권한이 없습니다(행사 관리자 이상).' : r.error ? '응답을 받지 못했습니다. 아래 현황을 다시 불러와 발급 여부를 확인해 주세요(자동 재전송 안 함).' : `발급하지 못했습니다(${r.reason}).`); return; }
      setLinks((prev) => { const n = new Map(prev); for (const x of r.data.issued) n.set(x.player_id, participantLink(origin, ev.slug, x.token)); return n; });
      setMsg(`${r.data.issued.length}명 발급${r.data.skipped ? ` · 이미 유효한 링크 ${r.data.skipped}명은 그대로(필요하면 개별 재발급)` : ''} · 유효 ${r.data.valid_days}일. 링크는 이 화면에서만 보입니다.`);
    } finally { setBusy(false); void load(); void reload(); }
  }
  async function revoke(ids: string[] | null) {
    if (busy || !ev) return;
    setBusy(true); setMsg(null);
    try {
      const r = await revokeParticipantPasses({ eventId: ev.id, playerIds: ids });
      if (r.ok) { setMsg(`${r.data.revoked}개 링크를 폐기했습니다(즉시 무효).`); setLinks((prev) => { const n = new Map(prev); for (const id of ids ?? [...n.keys()]) n.delete(id); return n; }); }
      else setMsg(r.error ? '응답을 받지 못했습니다. 현황을 다시 불러와 확인해 주세요.' : `폐기하지 못했습니다(${r.reason}).`);
    } finally { setBusy(false); void load(); }
  }
  const copy = async (text: string, label: string) => {
    try { await navigator.clipboard.writeText(text); setMsg(`${label} 복사했습니다.`); } catch { setMsg('복사하지 못했습니다. 길게 눌러 직접 복사해 주세요.'); }
  };
  // 참가자에게 보내는 안내 문구(카카오톡 1:1 전달용) — 링크 = 본인 전용 입력 권한
  const shareText = (name: string) => `[${ev.title}] ${name}님 경기 결과 입력 개인 링크입니다. 본인 전용이며 다른 사람에게 전달하지 마세요. 경기 후 승리팀 대표 한 분만 입력합니다.`;
  const share = async (name: string, url: string) => {
    const text = shareText(name);
    const nav = typeof navigator !== 'undefined' ? navigator as Navigator & { share?: (d: ShareData) => Promise<void> } : null;
    if (nav?.share) {
      try { await nav.share({ title: ev.title, text, url }); setMsg(`${name} 링크 공유 창을 열었습니다.`); return; }
      catch (e) { if ((e as { name?: string })?.name === 'AbortError') return; }
    }
    await copy(`${text}
${url}`, `${name} 안내 문구 + 링크를`);
  };
  const allText = [...links.entries()].map(([id, url]) => `${pl.get(id)?.display_name ?? id}\t${url}`).join('\n');
  const validN = rows?.filter((r) => r.valid).length ?? 0;
  const activeN = rows?.filter((r) => r.active).length ?? 0;

  return (
    <div className="fa-stack">
      <Alert tone="info">
        <b>경기 운영은 운영진이, 경기 결과는 승자가.</b> 개인 링크를 받은 참가자는 자기 경기가 끝난 뒤 <b>승리팀 대표 한 명만</b> 최초 결과를 입력합니다.
        저장된 결과의 정정 · 취소는 운영진만 합니다. 링크는 <b>본인에게만</b> 보내 주세요(링크 = 입력 권한).
      </Alert>
      <section className="fa-card" aria-label="발급">
        <div className="fa-between"><b>현황</b><span className="fa-muted">유효 {validN} / 활성 선수 {activeN}</span></div>
        <div className="fa-row" style={{ flexWrap: 'wrap', gap: 8 }}>
          <label className="fa-muted" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>유효기간
            <select className="fa-inp" style={{ width: 92, minHeight: 40 }} value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="유효기간(일)">
              {[1, 2, 3, 5, 7].map((d) => <option key={d} value={d}>{d}일</option>)}
            </select>
          </label>
          <button type="button" className="fa-btn fa-btn--p" disabled={busy || !canIssue} onClick={() => { void issue(null, false); }}>{busy ? '처리 중…' : '미발급 선수 전체 발급'}</button>
          {links.size > 0 && <button type="button" className="fa-btn fa-btn--s" onClick={() => { void copy(allText, '발급한 링크 전체(이름 · 링크)를'); }}>발급 링크 전체 복사</button>}
          <button type="button" className="fa-btn fa-btn--s" disabled={busy || !canIssue || validN === 0} onClick={() => setConfirm({ kind: 'reissue', ids: null, label: '이 행사의 모든 참가자' })}>전체 재발급</button>
          <button type="button" className="fa-btn fa-btn--s" disabled={busy || validN === 0} onClick={() => setConfirm({ kind: 'revoke', ids: null, label: '이 행사의 모든 참가자 링크' })}>전체 폐기</button>
        </div>
        {!canIssue && <p className="fa-muted">종료 · 보관된 행사에는 새로 발급하지 않습니다.</p>}
        <p className="fa-muted" style={{ fontSize: 12, margin: 0 }}>링크 원문은 발급 직후 이 화면에서만 보입니다(서버에는 저장하지 않음). 복사하지 못하고 화면을 벗어났다면 해당 선수를 재발급하세요. 이미 전달한 링크는 재발급 · 폐기 즉시 무효가 됩니다.</p>
        {msg && <Alert tone="ok" live>{msg}</Alert>}
        {err && <Alert tone="err">{err}</Alert>}
      </section>
      {rows === null && !err ? <Spinner dark /> : rows && rows.length === 0 ? (
        <Empty title="선수가 없습니다">선수를 먼저 등록해 주세요.</Empty>
      ) : rows && (
        <section className="fa-card fa-card--flush" aria-label="선수별 링크">
          {rows.map((r) => {
            const p = pl.get(r.player_id);
            const link = links.get(r.player_id);
            return (
              <div key={r.player_id} className="fa-li" style={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
                <div className="fa-between" style={{ gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0, flex: '1 1 240px', flexWrap: 'wrap' }}>
                    <PlayerToken name={r.name} clubCode={p ? clubCode.get(p.club_id) ?? null : null} stars={p?.star_level} dim={!r.active} />
                    {p?.group_label && <Tag>{p.group_label}조</Tag>}
                    {!r.active ? <Tag tone="mute">비활성</Tag> : r.valid ? <Tag tone="ok">유효</Tag> : <Tag tone="warn">미발급</Tag>}
                  </span>
                  <span style={{ display: 'inline-flex', gap: 6, flex: 'none' }}>
                    {r.active && canIssue && (r.valid
                      ? <button type="button" className="fa-btn fa-btn--s fa-btn--sm" disabled={busy} onClick={() => setConfirm({ kind: 'reissue', ids: [r.player_id], label: r.name })}>재발급</button>
                      : <button type="button" className="fa-btn fa-btn--p fa-btn--sm" disabled={busy} onClick={() => { void issue([r.player_id], false); }}>발급</button>)}
                    {r.valid && <button type="button" className="fa-btn fa-btn--s fa-btn--sm" disabled={busy} onClick={() => setConfirm({ kind: 'revoke', ids: [r.player_id], label: r.name })}>폐기</button>}
                  </span>
                </div>
                {r.valid && <span className="fa-muted" style={{ fontSize: 12 }}>발급 {fmt(r.issued_at)} · 만료 {fmt(r.expires_at)}{r.last_used_at ? ` · 마지막 입력 ${fmt(r.last_used_at)}` : ''}</span>}
                {link && (
                  <div className="fa-row" style={{ gap: 6 }}>
                    <input className="fa-inp fa-mono" readOnly value={link} aria-label={`${r.name} 개인 링크`} onFocus={(e) => e.currentTarget.select()} style={{ flex: 1, minWidth: 0, fontSize: 12 }} />
                    <button type="button" className="fa-btn fa-btn--s fa-btn--sm" onClick={() => { void copy(link, `${r.name} 링크를`); }}>복사</button>
                    <button type="button" className="fa-btn fa-btn--p fa-btn--sm" onClick={() => { void share(r.name, link); }} aria-label={`${r.name} 링크 공유(안내 문구 포함)`}>공유</button>
                  </div>
                )}
              </div>
            );
          })}
        </section>
      )}
      {confirm && (
        <ConfirmModal
          title={confirm.kind === 'reissue' ? '링크 재발급' : '링크 폐기'}
          confirmLabel={confirm.kind === 'reissue' ? '재발급' : '폐기'}
          danger={confirm.kind === 'revoke'}
          onCancel={() => setConfirm(null)}
          onConfirm={() => { const c = confirm; setConfirm(null); if (c.kind === 'reissue') void issue(c.ids, true); else void revoke(c.ids); }}
        >
          {confirm.kind === 'reissue'
            ? (confirm.ids === null
              ? '모든 참가자의 기존 링크가 즉시 무효가 되고 새 링크가 발급됩니다. 이미 링크를 받은 참가자 모두에게 새 링크를 다시 보내야 합니다.'
              : `${confirm.label} 선수의 기존 링크는 즉시 무효가 되고 새 링크가 발급됩니다. 새 링크를 본인에게 다시 보내 주세요.`)
            : `${confirm.label}을(를) 즉시 무효로 합니다. 이미 저장된 경기 결과는 그대로입니다.`}
        </ConfirmModal>
      )}
    </div>
  );
}
