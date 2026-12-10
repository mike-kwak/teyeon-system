// next/font/google 빌드 실패 보정(Next 15.1.9 · webpack 경로) — `npm run build` 직전에 실행된다.
//
// 증상: Vercel 빌드에서 `An error occurred in next/font` · `TypeError: Cannot read properties of null (reading '1')`
//   (next/dist/compiled/@next/font/dist/google/loader.js:122).
// 원인: Google Fonts 가 CSS 응답의 글꼴 주소를 가끔 확장자 없는 형태(`https://fonts.gstatic.com/l/font?kit=…`)로 준다(HTTP 200).
//   loader 는 `/\.(woff|woff2|eot|ttf|otf)$/.exec(url)[1]` 로 확장자를 읽어 null 이면 빌드 전체가 멈춘다.
//   upstream: https://github.com/vercel/next.js/issues/99114 (15.x 수정판 없음).
// 보정: 주소의 pathname 에서 확장자를 찾고, 없으면 'woff2'(next/font 가 Chrome UA 로 요청 → Google 은 woff2 를 준다).
//   확장자는 자체 호스팅 파일 이름에만 쓰인다 — 글꼴 · weight · 변수 · fallback · 디자인은 그대로다.
// 안전: 원문 한 줄과 정확히 일치할 때만 바꾸고(이미 바꿨으면 그대로), 원문이 없으면(Next 버전 변경) 경고만 하고 빌드를 막지 않는다.

import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const TAG = '[patch-next-font-google-loader]';
const ORIGINAL = "const ext = /\\.(woff|woff2|eot|ttf|otf)$/.exec(googleFontFileUrl)[1];";
const PATCHED = "const ext = (/\\.(woff|woff2|eot|ttf|otf)$/.exec(new URL(googleFontFileUrl).pathname) || [])[1] || 'woff2'; /* teyeon: extensionless Google Fonts URL */";

let file;
try {
  file = require.resolve('next/dist/compiled/@next/font/dist/google/loader.js');
} catch {
  console.warn(`${TAG} next/font google loader 를 찾지 못했습니다 — 건너뜁니다.`);
  process.exit(0);
}

const src = fs.readFileSync(file, 'utf8');
if (src.includes(PATCHED)) {
  console.log(`${TAG} 이미 적용됨`);
} else if (src.split(ORIGINAL).length === 2) {
  fs.writeFileSync(file, src.replace(ORIGINAL, PATCHED));
  console.log(`${TAG} 적용함: ${file}`);
} else {
  console.warn(`${TAG} 대상 코드가 없습니다(Next 버전 변경?) — 건너뜁니다.`);
}
