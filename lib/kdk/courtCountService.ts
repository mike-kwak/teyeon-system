// KDK 세션 코트 수 — kdk_session_meta.court_count 조회/저장.
//   · 다른 meta 컬럼(ticker_message · guest_fee · group_courts …)과 '별도 쿼리'로 다룬다.
//     court_count 컬럼이 아직 없는 운영 환경(SQL 적용 전)에서도 기존 조회가 깨지지 않게 하기 위함.
//   · 저장은 upsert 후 반환 행으로 실제 반영을 확인한다(오류 없는 0행 = RLS 차단도 실패로 처리).
//   · 권한: 쓰기는 기존 kdk_session_meta RLS(KDK 관리자 정책) 그대로. 읽기는 기존 공개 읽기 정책.
import { supabase } from '../supabase';
import { isCourtCountColumnMissing, normalizeKdkCourtCount, type KdkCourtCount } from './courtCount';

export type CourtCountFetchResult = {
  courtCount: KdkCourtCount | null;   // null = 미설정(레거시) 또는 조회 실패
  columnMissing: boolean;             // court_count 컬럼 미적용 환경
  failed: boolean;                    // 컬럼 미적용 외의 조회 실패(네트워크 등)
};

export async function fetchSessionCourtCount(sessionId: string): Promise<CourtCountFetchResult> {
  if (!sessionId) return { courtCount: null, columnMissing: false, failed: false };
  try {
    const { data, error } = await supabase
      .from('kdk_session_meta')
      .select('court_count')
      .eq('session_id', sessionId)
      .maybeSingle();
    if (error) {
      if (isCourtCountColumnMissing(error)) return { courtCount: null, columnMissing: true, failed: false };
      return { courtCount: null, columnMissing: false, failed: true };
    }
    return { courtCount: normalizeKdkCourtCount((data as { court_count?: unknown } | null)?.court_count), columnMissing: false, failed: false };
  } catch {
    return { courtCount: null, columnMissing: false, failed: true };
  }
}

export type CourtCountSaveResult =
  | { ok: true; courtCount: KdkCourtCount }
  | { ok: false; reason: 'invalid' | 'column_missing' | 'not_applied' | 'error'; message: string };

export const COURT_COUNT_SQL_FILE = 'supabase/add_kdk_session_court_count.sql';

/**
 * 사용자 안내 문구 — 저장 실패 사유별.
 *   context 'after_draw': 대진(matches) 저장은 이미 성공한 뒤 코트 수만 실패한 경우.
 *     대진을 다시 생성하지 않도록(중복 세션 방지) '대진은 저장됨 + 세션 관리에서 코트 수만 다시 저장'을 명시한다.
 */
export function courtCountSaveFailureMessage(
  result: Extract<CourtCountSaveResult, { ok: false }>,
  context: 'after_draw' | 'session_manage' = 'session_manage',
): string {
  const body = courtCountSaveFailureBody(result);
  if (context !== 'after_draw') return body;
  return `대진은 정상 저장되었습니다. 대진을 다시 생성하지 마세요.\n\n${body}\n\n복구: LIVE COURT 의 [세션 관리] → [코트 수]에서 코트 수만 다시 선택하면 저장됩니다.`;
}

function courtCountSaveFailureBody(result: Extract<CourtCountSaveResult, { ok: false }>): string {
  switch (result.reason) {
    case 'column_missing':
      return `코트 수를 저장하지 못했습니다.\n\n운영 DB에 court_count 컬럼이 아직 적용되지 않았습니다.\n(${COURT_COUNT_SQL_FILE} 적용 필요)\n\n전광판은 기존 방식(4면 · 5번 코트 사용 시 5면)으로 표시됩니다.`;
    case 'not_applied':
      return '코트 수가 저장되지 않았습니다(권한 또는 세션 확인 필요).\nKDK 관리자 계정으로 다시 시도해 주세요.\n\n전광판은 기존 방식으로 표시됩니다.';
    case 'invalid':
      return '코트 수는 3 · 4 · 5 · 6면 중에서 선택해 주세요.';
    default:
      return `코트 수 저장 중 오류가 발생했습니다.\n${result.message || '잠시 후 다시 시도해 주세요.'}`;
  }
}

export async function saveSessionCourtCount(
  sessionId: string,
  clubId: string,
  courtCount: unknown,
): Promise<CourtCountSaveResult> {
  const value = normalizeKdkCourtCount(courtCount);
  if (!sessionId || !value) return { ok: false, reason: 'invalid', message: 'invalid court count' };
  try {
    const { data, error } = await supabase
      .from('kdk_session_meta')
      .upsert(
        { session_id: sessionId, club_id: clubId, court_count: value, updated_at: new Date().toISOString() },
        { onConflict: 'session_id' },
      )
      .select('session_id, court_count');
    if (error) {
      if (isCourtCountColumnMissing(error)) return { ok: false, reason: 'column_missing', message: error.message || '' };
      return { ok: false, reason: 'error', message: error.message || String(error.code || '') };
    }
    const row = Array.isArray(data) ? data.find((r: any) => r?.session_id === sessionId) : null;
    if (!row || normalizeKdkCourtCount((row as any).court_count) !== value) {
      return { ok: false, reason: 'not_applied', message: 'no row returned' };
    }
    return { ok: true, courtCount: value };
  } catch (err: any) {
    return { ok: false, reason: 'error', message: err?.message || String(err) };
  }
}
