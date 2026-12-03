// FRIENDSHIP 교류전 — TEYEON 회원 목록(선수 연결 · 운영진 후보). 읽기 전용.
//
//   KDK 와 같은 '안전한 회원 조회' 방식을 그대로 따른다(app/kdk/page.tsx fetchMembers):
//     · members 테이블 · 클럽 id 한정 · 필요한 컬럼만 명시(select('*') 금지)
//     · 이메일 · 전화 · 생년 · 회원번호는 조회하지 않는다(교류전에서 쓰지 않음)
//     · 탈회 회원 제외 = lib/members/membershipStatus.filterActiveMembers(단일 판정 재사용)
//   기존 RLS · 컬럼 권한을 바꾸지 않는다. 조회가 막히면 오류로 돌려주고 우회하지 않는다.
//
//   운영진 지정(friendship_set_staff p_user)은 '로그인 계정 id(auth user id)'가 필요하다.
//     → members.auth_user_id 가 있는 회원만 후보가 된다(이름 · 이메일을 계정 id 로 쓰지 않는다 · member id 와 섞지 않는다).

import { filterActiveMembers } from '@/lib/members/membershipStatus';
import { describeMembersLoadError } from '@/lib/kdk/manualMemberGate';

export interface DirectoryMember {
  /** members.id — 선수 연결(friendship_players.member_id)용. */
  memberId: string;
  nickname: string;
  /** 로그인 계정 id — 운영진 지정용. 없으면 운영진 후보에서 제외. */
  authUserId: string | null;
}

export type DirectoryResult = { ok: true; members: DirectoryMember[] } | { ok: false; message: string };

/** KDK 와 같은 클럽 id(환경변수 우선 · 없으면 KDK 와 같은 기본값). */
export const FRIENDSHIP_HOME_CLUB_ID = process.env.NEXT_PUBLIC_CLUB_ID || '512d047d-a076-4080-97e5-6bb5a2c07819';
export const DIRECTORY_COLUMNS = 'id, nickname, role, auth_user_id';

/** members 행 → 목록(현재 회원만 · 닉네임 없는 행 제외 · 이름순). 순수 함수. */
export function toDirectoryMembers(rows: ReadonlyArray<{ id?: unknown; nickname?: unknown; role?: unknown; auth_user_id?: unknown }>): DirectoryMember[] {
  const active = filterActiveMembers(rows.map((r) => ({ ...r, role: typeof r.role === 'string' ? r.role : null })));
  return active
    .filter((r) => typeof r.id === 'string' && typeof r.nickname === 'string' && r.nickname.trim())
    .map((r) => ({
      memberId: r.id as string,
      nickname: (r.nickname as string).trim(),
      authUserId: typeof r.auth_user_id === 'string' && r.auth_user_id ? r.auth_user_id : null,
    }))
    .sort((a, b) => (a.nickname < b.nickname ? -1 : a.nickname > b.nickname ? 1 : 0));
}

/** 공백 · 대소문자 무시 부분 일치(화면 검색 전용 — 자동 연결에 쓰지 않는다). */
export function searchDirectory(list: readonly DirectoryMember[], q: string): DirectoryMember[] {
  const k = String(q ?? '').normalize('NFC').replace(/\s+/g, '').toLowerCase();
  if (!k) return [...list];
  return list.filter((m) => m.nickname.normalize('NFC').replace(/\s+/g, '').toLowerCase().includes(k));
}

interface MembersQueryClient {
  from(table: string): {
    select(cols: string): {
      eq(col: string, val: string): { order(col: string): PromiseLike<{ data: unknown; error: unknown }> };
    };
  };
}

export async function fetchFriendshipMemberDirectory(client?: MembersQueryClient): Promise<DirectoryResult> {
  try {
    const c = client ?? ((await import('@/lib/supabase')).supabase as unknown as MembersQueryClient);
    const { data, error } = await c.from('members').select(DIRECTORY_COLUMNS).eq('club_id', FRIENDSHIP_HOME_CLUB_ID).order('nickname');
    if (error) return { ok: false, message: describeMembersLoadError(error) };
    if (!Array.isArray(data)) return { ok: false, message: '회원 목록 응답 형식이 올바르지 않습니다.' };
    return { ok: true, members: toDirectoryMembers(data as Array<Record<string, unknown>>) };
  } catch (e) {
    return { ok: false, message: describeMembersLoadError(e) };
  }
}
