// ============================================================
//  비밀 글 찾기의 시험 — 열쇠는 잡고, 여느 성과의 글은 막지 않는다 (나오는 열쇠는 모두 지어낸 것이다)
//  npm run performance:test
// ============================================================
import test from "node:test";
import assert from "node:assert/strict";
import { leakIn } from "./leaks";

const long = (n: number, from = "aB3dE5gH7jK9mN1pQ") => from.repeat(Math.ceil(n / from.length)).slice(0, n);
const caught = (t: string) => /^「.+…」이 (.+)로 보여 받지 않았습니다/.exec(leakIn({ summary: t }) ?? "")?.[1];

test("열쇠 · 비밀번호 · 주민등록번호 · 카드 번호가 섞여 있으면 무엇인지 말하고 받지 않는다", () => {
  const cases: [string, string][] = [
    [`키는 sk-or-v1-${long(40)} 입니다`, "API 키"], [`AIza${long(35)}`, "API 키"], [`ghp_${long(36)}`, "API 키"], [`sbp_${long(40)}`, "API 키"], [`xoxb-${long(24)}`, "API 키"],
    [`eyJ${long(20)}.eyJ${long(30)}.${long(43)}`, "로그인 토큰"], [`Authorization: Bearer ${long(40)}`, "로그인 토큰"],
    ["-----BEGIN RSA PRIVATE KEY-----", "비밀 열쇠 파일"],
    [`node setup.mjs abcd1234.${long(32)}.${long(32)}`, "성과 관리의 열쇠"], [`abcd1234..${long(32)}`, "성과 관리의 열쇠"], [`abcd1234.${long(32)}`, "성과 관리의 열쇠"],
    ["https://admin:pass1234@example.com/a", "주소에 든 비밀번호"], ["https://example.com/a?access_token=abcdef123456", "주소에 든 비밀번호"],
    ["비밀번호: abcd1234", "비밀번호"], ["비번은 1234 입니다", "비밀번호"], ["password = hunter22", "비밀번호"],
    ["900101-1234567", "주민등록번호"], ["4111 1111 1111 1111", "카드 번호"],
    // 말로 이어 적은 것 · 이름이 붙은 열쇠 · 끝자리까지 맞는 번호
    ["비밀번호는 abcd1234", "비밀번호"], ["비번 abcd1234", "비밀번호"], ["PW는 hong1234", "비밀번호"], ["관리자 비밀번호는 abcd2026! 입니다", "비밀번호"],
    [`OPENROUTER_API_KEY=${long(40)}`, "API 키"], [`API 키: ${long(40)}`, "API 키"], [`client_secret: ${long(30)}`, "API 키"], [`sb_secret_${long(30)}`, "API 키"], [`GOCSPX-${long(28)}`, "API 키"],
    [`https://hooks.slack.com/services/T0${long(8)}/B0${long(8)}/${long(24)}`, "API 키"], ["postgres://admin:pass1234@host/db", "주소에 든 비밀번호"], ["900101 1234568", "주민등록번호"], ["명단: 900101 1234567, 900101 1234568", "주민등록번호"],
  ];
  for (const [text, what] of cases) assert.equal(caught(text), what, text);
});
test("깊이 든 칸에서도 찾고, 찾은 열쇠는 앞 여섯 글자만 보인다", () => {
  const secret = `ghp_${long(36)}`;
  const said = leakIn({ items: [{ evidence: [{ label: "저장소", note: `토큰 ${secret}` }] }] })!;
  assert.ok(said.startsWith("「ghp_aB…」") && !said.includes(secret.slice(0, 12)), said);
  assert.equal(leakIn({ adds: [{ no: 3, text: "세 번째 영상을 올림", people: null }] }), undefined);
});
test("여느 성과의 글은 막지 않는다", () => {
  const fine = [
    "비밀번호 찾기 화면과 로그인 화면을 새로 만들었다", "비밀번호를 걸어 두 곳에만 보냈다", "비밀번호 입력 오류를 고쳤다: 3번 틀리면 잠긴다", "암호화 방식을 바꿨다",
    "입금 2026-12-31 3,850,000원, 계약 PJ-2612-07", "사업자등록번호 123-45-67890, 전화 010-1234-5678", "커밋 9f9b595a1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f 에서 고침",
    "https://example.vercel.app/buy/?utm_source=insta&v=2026-12-31", "계좌 1002-123-456789 로 들어옴", "문제은행 160,000개 → 161,000개", "sk-II 화장품 행사, hf 음향", "영상 1920x1080 30fps 1234567890123456 프레임",
    "비밀번호 OAuth2.0 로그인으로 교체", "비밀번호 bcrypt12 저장", "비밀번호 argon2id 해시로 저장", "비밀번호: 8자리이상으로 정책 변경", "https://sk-telecom-exhibition.vercel.app", "sk-hynix-recruit-site 저장소",
    `main.${"0123456789abcdef".repeat(2)}.js 를 줄였다`, "법인등록번호 110111-1234567", "문서 번호 900101 1234567",
    "작업 번호 wf_90fb9ee8-d9ac-4f1e-a04c-8f274f", "pw 카페 회의", "화면 주소 neander-erp.vercel.app/neander/performance?month=2026-12&item=abcd1234",
  ];
  for (const t of fine) assert.equal(leakIn({ summary: t }), undefined, t);
});
