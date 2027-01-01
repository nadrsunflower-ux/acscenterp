// ============================================================
//  비밀 글 찾기 — 열쇠 · 비밀번호 · 주민등록번호가 성과에 섞여 들지 못하게 (순수 함수)
// ------------------------------------------------------------
//  성과에 적은 글은 네 사람이 모두 보고, 지울 수 없는 기록에 남고, 심사 AI 세 곳에도 간다.
//  클로드 코드는 그 PC 의 파일과 지난 대화를 읽어 성과를 적으므로, 사람이 못 본 사이에 열쇠가 섞여 들 수 있다.
//  모양이 뚜렷한 것만 잡는다. 흔한 글을 막으면 사람들이 이 검사를 돌아가려 한다.
// ============================================================

/** 카드 번호의 끝자리 검사 — 아무 숫자 열여섯 자리를 카드로 보지 않게 */
const isCard = (found: string) => {
  const d = found.replace(/\D/g, "").split("").map(Number).reverse();
  return d.reduce((n, x, i) => n + (i % 2 ? (x * 2 > 9 ? x * 2 - 9 : x * 2) : x), 0) % 10 === 0;
};
/** 주민등록번호의 끝자리 검사 — 줄 없이 적힌 숫자 열세 자리에만 쓴다 */
const isResident = (found: string) => {
  const d = found.replace(/\D/g, "").split("").map(Number);
  return (11 - ([2, 3, 4, 5, 6, 7, 8, 9, 2, 3, 4, 5].reduce((n, x, i) => n + x * d[i], 0) % 11)) % 10 === d[12];
};
const DAY = String.raw`\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])`;
/** 비밀번호라는 말 뒤에 오지만 비밀번호가 아닌 것 — 저장 방식 · 로그인 방식의 이름, 칸의 설명 */
const NOT_PASS = String.raw`(?!(?:sha|md5|aes|rsa|bcrypt|argon|scrypt|pbkdf|hash|oauth|otp|2fa|sso|ssl|tls|https?:|required|optional|string|true|false|null)(?![a-z]{3}))`;
const KINDS: [what: string, find: RegExp, sure?: (found: string) => boolean][] = [
  ["API 키", /\b(?:sk-(?:or-v1-)?[0-9a-f]{32,}|sk-(?=[\w-]*\d)(?=[\w-]*[A-Z])[\w-]{16,}|GOCSPX-[\w-]{20,}|sb_secret_[\w-]{20,}|hooks\.slack\.com\/(?:services|workflows)\/[\w/]{20,}|AIza[\w-]{30,}|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{30,}|glpat-[\w-]{20,}|xox[abeprs]-[\w-]{10,}|hf_[A-Za-z0-9]{30,}|npm_[A-Za-z0-9]{30,}|(?:sbp|ntn|secret|whsec|sk|rk)_(?=\w*\d)[A-Za-z0-9_]{20,})/],
  ["API 키", /(?:api_?key|client_secret|secret_?key|access_?token)["']?\s*[:=]\s*["']?(?=[\w-]*\d)[\w-]{24,}|(?:API|시크릿|비밀)\s?키\s*(?:는|은)?\s*[:=]?\s*(?=[\w-]*\d)[\w-]{24,}/i],
  ["로그인 토큰", /\beyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,}|\bBearer\s+[\w.~+/-]{24,}/],
  ["비밀 열쇠 파일", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["성과 관리의 열쇠", /\b[a-z0-9]{4,16}\.(?:(?:[\w-]{32})?\.[\w-]{32}|[\w-]{32})(?![\w-]|\.[a-z]{2,8}\b)/],
  ["주소에 든 비밀번호", /\b[a-z][a-z0-9+]*:\/\/[^\s/:@]*:[^\s/@]+@|[?&](?:access_token|api_?key|apikey|client_secret|secret|password|passwd|pwd)=[^\s&#]{6,}/i],
  // 쌍점이나 = 뒤에 온 것 · 말로 이어 적은 것(영문과 숫자가 섞인 여덟 자부터) · 숫자만 적은 것
  ["비밀번호", new RegExp(String.raw`(?:비밀\s?번호|비번|패스워드|암호|password|passwd|\bpwd|\bpw)\s*(?:는|은|이|가)?\s*[:=]\s*["'「(]?${NOT_PASS}(?=[!-~]*[A-Za-z0-9])[!-~]{4,}`, "i")],
  ["비밀번호", new RegExp(String.raw`(?:비밀\s?번호|비번|패스워드|password|passwd|\bpwd|\bpw)(?:\s*(?:는|은|이|가|를|을)\s*|\s+)["'「(]?${NOT_PASS}(?=[!-~]*\d)(?=[!-~]*[A-Za-z])[!-~]{8,}`, "i")],
  ["비밀번호", /(?:비밀\s?번호|비번)\s*(?:는|은)?\s*["'「(]?\d{4,}(?!\d|\s?(?:년|자리|번|건|명|개|원|[-.]\d))/],
  // 법인등록번호도 여섯 자리와 일곱 자리다 — 앞 여섯 자리가 등기소 번호와 11로 끝난다
  ["주민등록번호", new RegExp(String.raw`(?<!법인\s?(?:등록)?\s?번호\s*[:：]?\s*)(?<!\d)(?!(?:1[1-9]|2[0-8])\d{2}11)${DAY}\s?-\s?[1-8]\d{6}(?!\d)`)],
  ["주민등록번호", new RegExp(String.raw`(?<!\d)${DAY}\s?[1-8]\d{6}(?!\d|\s?원)`), isResident],
  ["카드 번호", /(?<!\d)[3-6]\d{3}[ -]?\d{4}[ -]?\d{4}[ -]?\d{4}(?!\d)/, isCard],
];

const words = (v: unknown): string[] => (typeof v === "string" ? [v] : v && typeof v === "object" ? Object.values(v).flatMap(words) : []);
/** 적으면 안 되는 글이 들어 있으면 그 까닭. 찾은 글은 어디인지 알아볼 만큼만 보인다 */
export function leakIn(v: unknown): string | undefined {
  for (const t of words(v)) {
    for (const [what, find, sure] of KINDS) {
      // 끝자리 검사가 있는 것은 앞의 것이 아니어도 뒤에 진짜가 있을 수 있어 모두 본다
      const found = sure ? [...t.matchAll(new RegExp(find.source, `g${find.flags}`))].map((m) => m[0]).find(sure) : find.exec(t)?.[0];
      if (!found) continue;
      return `「${found.slice(0, 6)}…」이 ${what}로 보여 받지 않았습니다. 성과에 적은 글은 네 사람이 모두 보고 지울 수 없는 기록에 남습니다. 빼고 다시 보내 주세요.`;
    }
  }
  return undefined;
}
