// FRIENDSHIP 공개 화면 — 뒤로가기용 '교류전 내부 이동 기록'(이 탭 · 이 행사만).
//
//   · history.length 로 판단하지 않는다(외부 사이트 · 다른 앱 화면 기록이 섞여 있음).
//   · 교류전 레이아웃(Provider)이 처음 붙을 때 = 외부에서 진입 · 새로 고침 → 기록을 [현재 화면] 으로 초기화.
//   · 교류전 안에서 화면이 바뀔 때마다 경로를 쌓는다. 직전 기록으로 돌아온 경우(브라우저 뒤로)는 하나 꺼낸다.
//   · 뒤로가기 버튼: 기록이 2개 이상이면 history.back()(= 교류전 직전 화면 · URL 상태 그대로), 아니면 교류전 HOME 으로.
//   비교는 pathname 기준(?tab= 같은 화면 안 상태 변경은 같은 화면으로 본다).

export const NAV_STACK_MAX = 30;

export function navStackKey(slug: string): string {
  return `teyeon.friendship.nav.v1:${slug}`;
}

/** 새 경로를 반영한 기록(순수 함수). */
export function nextNavStack(stack: readonly string[], path: string): string[] {
  const s = [...stack];
  if (s.length && s[s.length - 1] === path) return s;
  if (s.length >= 2 && s[s.length - 2] === path) { s.pop(); return s; }
  s.push(path);
  return s.length > NAV_STACK_MAX ? s.slice(s.length - NAV_STACK_MAX) : s;
}

/** 뒤로가기 판단(순수 함수): 'back' = 브라우저 뒤로(직전 = 교류전 화면) · 'home' = 교류전 HOME 으로 이동. */
export function backAction(stack: readonly string[], current: string, home: string): 'back' | 'home' {
  if (current === home || current === `${home}/`) return 'home';
  return stack.length >= 2 && stack[stack.length - 1] === current ? 'back' : 'home';
}

let memoryStack: string[] = [];   // sessionStorage 차단 시 대체(같은 탭 · 새로 고침 전까지)

export function readNavStack(slug: string): string[] {
  try {
    const raw = window.sessionStorage.getItem(navStackKey(slug));
    const v = raw ? JSON.parse(raw) : null;
    if (Array.isArray(v) && v.every((x) => typeof x === 'string')) return v;
  } catch { /* 차단 · 깨진 값 */ }
  return memoryStack;
}

export function writeNavStack(slug: string, stack: string[]): void {
  memoryStack = stack;
  try { window.sessionStorage.setItem(navStackKey(slug), JSON.stringify(stack)); } catch { /* 차단 */ }
}
