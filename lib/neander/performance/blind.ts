// ============================================================
//  이름 가리기 — 심사 AI 는 누구의 일인지 모르고 채점한다
// ------------------------------------------------------------
//  네 사람의 이름을 P1~P4 로 바꿔 보내고, 답의 P1~P4 를 다시 이름으로 돌린다.
//  번호는 심사 · 회차마다 섞는다. 섞는 순서는 씨앗(성과 · 달 · 심사)에서 나와 나중에 다시 해 볼 수 있다.
// ============================================================

export interface MaskPerson {
  id: string;
  name: string;
  /** 영문 아이디처럼 이름이 드러나는 다른 표기 */
  aliases?: string[];
}

/** 짧은 해시 (cyrb53) — 순서 섞기 · 내용이 바뀌었는지 비교용. 기록 사슬에는 쓰지 않는다 */
export function quickHash(str: string, seed = 0): number {
  let a = 0xdeadbeef ^ seed;
  let b = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    a = Math.imul(a ^ ch, 2654435761);
    b = Math.imul(b ^ ch, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return 4294967296 * (2097151 & b) + (a >>> 0);
}

/** 씨앗으로 섞은 순서 — 같은 씨앗이면 같은 순서 */
export function shuffled<T>(list: T[], seed: string): T[] {
  return list
    .map((v, i) => ({ v, k: quickHash(`${seed}:${i}`) }))
    .sort((a, b) => a.k - b.k)
    .map((x) => x.v);
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** 이름 뒤에 올 수 있는 말 — 「보라색」 의 「보라」 처럼 낱말 속 글자는 건드리지 않는다 */
const TITLE = "부대표|총괄|대표|이사|상무|전무|본부장|부장|실장|팀장|과장|대리|디렉터|매니저|피디";
const AFTER = `(?=$|[^가-힣]|님|씨|이가|이는|이도|이랑|이나|이며|이고|이라|이었|이네|이한테|이에게|이의|이|가|은|는|을|를|의|도|와|과|랑|만|으로|로|측|쪽|뿐|라|였|야|아|네|까지|부터|처럼|보다|에서|마저|조차|밖에|하고|한테|에게|에겐|에(?![가-힣])|입니다|인데|임(?![가-힣])|팀|께서|께|형|누나|언니|오빠|${TITLE})`;

export interface Mask {
  hide(text: string): string;
  show(text: string): string;
  code(id: string): string;
  id(code: string): string | undefined;
}

/** staff 는 채점하지 않는 직원 이름 — 바깥 AI 에 실명을 보내지 않으려고 「직원A」 로 바꾼다 */
export function makeMask(people: MaskPerson[], seed: string, staff: string[] = []): Mask {
  const order = shuffled(people, seed);
  const codeOf = new Map(order.map((p, i) => [p.id, `P${i + 1}`]));
  const byCode = new Map(order.map((p, i) => [`P${i + 1}`, p]));
  const nameOf = new Map<string, string>([...order.map((p, i) => [`P${i + 1}`, p.name] as const), ...staff.slice(0, 26).map((name, i) => [`직원${String.fromCharCode(65 + i)}`, name] as const)]);
  const rules: [RegExp, string][] = [];
  const hideName = (name: string, code: string) => {
    // 빈 이름이나 한 글자로 온 글을 바꿔 버리지 않게
    if (name.trim().length < 2) return;
    const korean = /^[가-힣]{3}$/.test(name);
    rules.push([new RegExp(korean ? `${name[0]}\\s?${name.slice(1)}` : esc(name), "g"), code]);
    if (korean) rules.push([new RegExp(`(^|[^가-힣])${esc(name.slice(1))}${AFTER}`, "g"), `$1${code}`]);
  };
  for (const p of people) {
    const code = codeOf.get(p.id)!;
    hideName(p.name, code);
    for (const a of p.aliases ?? []) {
      if (/^[가-힣]{3}$/.test(a)) hideName(a, code);
      else if (a.length >= 3) rules.push([new RegExp(esc(a), "gi"), code]);
    }
  }
  nameOf.forEach((name, code) => code.startsWith("직원") && hideName(name, code));
  // 「김 대표」 처럼 성과 직함만 적은 것 — 「이 대표 상품」 은 사람이 아니므로 「이」 는 붙여 썼거나 「님」 이 올 때만
  const names = [...new Set(people.map((p) => p.name).filter((n) => /^[가-힣]{3}$/.test(n)).map((n) => n[0]))];
  const plain = names.filter((n) => n !== "이");
  if (plain.length) rules.push([new RegExp(`(^|[^가-힣])(?:${plain.join("|")})\\s?(${TITLE})`, "g"), "$1○ $2"]);
  if (names.includes("이")) rules.push([new RegExp(`(^|[^가-힣])이(?:(${TITLE})|\\s(${TITLE})(?=님))`, "g"), "$1○ $2$3"]);
  return {
    hide: (t) => evenJosa(rules.reduce((s, [re, to]) => s.replace(re, to), hideAddress(t))),
    show: (t) => t.replace(/(P[1-9](?!\d)|직원[A-Z])(은|는|이|가|을|를|과|와|으로|로)?(?=[^가-힣]|$)|P[1-9](?!\d)|직원[A-Z]/g, (all, code?: string, josa?: string) => {
      const name = nameOf.get(code ?? all);
      return name ? name + (josa ? fitJosa(name, josa) : "") : all;
    }),
    code: (id) => codeOf.get(id) ?? "",
    id: (code) => byCode.get(code.trim())?.id,
  };
}

/** 가린 뒤에는 조사도 하나로 맞춘다 — 「P1이 · P2가」 나 「P1이가」 로 이름 끝에 받침이 있는지 드러나지 않게 */
const evenJosa = (t: string) =>
  t.replace(/(P[1-9])이었/g, "$1였")
    .replace(/(P[1-9])이(?=가|는|도|랑|나|며|고|라|네|한테|에게|의)/g, "$1")
    .replace(/(P[1-9])으로/g, "$1로")
    .replace(/(P[1-9])(?:(은|이|을)(?=[^가-힣]|$)|(과)(?=[^가-힣]|$|는|도|의|만))/g, (_, code: string, a?: string, b?: string) => code + fitJosa("가", a ?? b!));

const PAIRS: [string, string][] = [["은", "는"], ["이", "가"], ["을", "를"], ["과", "와"], ["으로", "로"]];
/** 이름 끝 받침에 맞는 조사 */
export function fitJosa(name: string, josa: string): string {
  const pair = PAIRS.find((p) => p.includes(josa));
  const last = name.charCodeAt(name.length - 1) - 0xac00;
  if (!pair || last < 0 || last > 11171) return josa;
  const tail = last % 28;
  return josa.endsWith("로") ? (tail && tail !== 8 ? "으로" : "로") : pair[tail ? 0 : 1];
}

/** 글 속의 주소 — 앞의 https:// 를 빼고 적은 저장소와 배포 주소도 */
const ADDRESS = /https?:\/\/[^\s<>"'()（）「」]+|(?<![\w./-])(?:github\.com|[\w-]+(?:\.[\w-]+)*\.vercel\.app)(?:\/[^\s<>"'()（）「」]*)?/gi;
/** 글 속에 적힌 주소와 메일 — 주소 안의 아이디로 사람을 알아보지 않게 어디 것인지만 남긴다 */
export const hideAddress = (t: string) =>
  t.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "(메일 주소)").replace(ADDRESS, (u) => `(${hostOf(/^https?:/i.test(u) ? u : `https://${u}`)})`);
/** 글 속의 주소만 그대로 두고 나머지를 가린다 */
export const keepUrls = (t: string, hide: (x: string) => string) => {
  const kept: string[] = [];
  const marked = t.replace(ADDRESS, (u) => `⟦${kept.push(u) - 1}⟧`);
  return hide(marked).replace(/⟦(\d+)⟧/g, (_, i: string) => kept[Number(i)]);
};

/** 앞부분이 사람의 아이디인 곳들 */
const SITES = /(?:^|\.)(?:github\.io|vercel\.app|netlify\.app|pages\.dev|web\.app|firebaseapp\.com|onrender\.com|herokuapp\.com)$/;
const PAGES = /(?:^|\.)(?:tistory\.com|notion\.site|wordpress\.com|blogspot\.com|medium\.com|substack\.com|velog\.io|brunch\.co\.kr)$/;
/** 근거 주소는 어디 것인지만 — 주소 안의 아이디로 사람을 알아보지 않게 */
export function hostOf(url: string): string {
  try {
    const h = new URL(url).hostname.replace(/^www\./, "");
    return /(?:^|\.)github\.com$/.test(h) ? "github 저장소" : SITES.test(h) ? "배포된 웹 주소" : PAGES.test(h) ? "블로그 · 문서 주소" : h;
  } catch {
    return "주소";
  }
}
