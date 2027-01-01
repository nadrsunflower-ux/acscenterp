// ============================================================
//  한 일 찾기 — 이 PC 에 남은 기록에서 그 기간에 한 일의 실마리를 모은다
// ------------------------------------------------------------
//    node trace.mjs --since 2026-12-20 --until 2026-12-31    나눈 대화 · git · 만든 파일
//    node trace.mjs --talk 1a2b3c4d                          대화 하나를 처음부터 끝까지
//
//  클로드 코드가 「이번 주 한 일 올려줘」 를 들었을 때 돌린다. 읽기만 하고, 아무것도 쓰지 않고, 아무 데도 보내지 않는다.
//  나온 글은 이 명령을 돌린 클로드 코드만 본다. 무엇을 올릴지는 사람이 보고 정한다.
//
//  읽는 것: 클로드 코드 기록(~/.claude/projects) · 코덱스 기록(~/.codex/sessions) · 그 대화들이 일한 폴더의 git ·
//  바탕 화면과 문서 폴더에 그 기간에 생기거나 바뀐 발표 자료 · 문서 · 영상의 이름. 파일의 내용은 열지 않는다.
// ============================================================
import { execFile } from "node:child_process";
import { closeSync, existsSync, fstatSync, openSync, readFileSync, readSync, readdirSync, realpathSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WIN = process.platform === "win32";
const HOME = os.homedir();
/** 클로드 코드는 명령 하나를 2분 기다린다. 대화를 이만큼 읽고 나머지 시간에 git 과 파일을 본다 */
const TALK_MS = 45_000;
const GIT_MS = 15_000;
const FILES_MS = 10_000;
/** 클로드 코드가 명령의 답을 잘리지 않고 읽는 길이는 3만 자다 */
const LETTERS = 28_000;

/** @typedef {{ pos: number, at: number, text: string, reply?: string }} Turn  사람이 친 말과, 그 뒤에 온 마지막 답 */
/** @typedef {{ id: string, tool: string, title: string, cwd: string, turns: Turn[], edits: Map<string, number>, part: boolean }} Talk  part 는 다 읽지 못했나 */

// ---- 큰 기록 읽기 --------------------------------------------------
const CHUNK = 8 << 20;
const PIECE = 1 << 20;
const NL = 10;
const STAMP = Buffer.from('"timestamp":"');
const timeAt = (/** @type {Buffer} */ b, /** @type {number} */ i) => (i < 0 ? NaN : Date.parse(b.toString("latin1", i + STAMP.length, i + STAMP.length + 24)));
/** 그 기간이 적힌 자리. 기록은 뒤에 이어 적어 시각 순서이므로 반씩 갈라 찾는다. 모르겠으면 넓게 잡는다 */
function spanOf(/** @type {number} */ fd, /** @type {number} */ size, /** @type {number} */ since, /** @type {number} */ until) {
  const b = Buffer.allocUnsafe(PIECE);
  const edge = (/** @type {(times: number[]) => boolean} */ before) => {
    let [lo, hi] = [0, size];
    while (hi - lo > 2 * PIECE) {
      const mid = Math.floor((lo + hi) / 2);
      const part = b.subarray(0, readSync(fd, b, 0, b.length, mid));
      const times = [];
      for (let i = part.indexOf(STAMP); i >= 0; i = part.indexOf(STAMP, i + 1)) { const t = timeAt(part, i); if (t) times.push(t); }
      if (before(times)) lo = mid; else hi = mid;
    }
    return [lo, hi];
  };
  return { from: edge((t) => t.length > 0 && Math.max(...t) < since)[0], to: edge((t) => !t.length || Math.min(...t) <= until)[1] };
}
/**
 * [from, to) 에 통째로 든 줄 가운데 찾는 글이 든 것만. 줄마다 JSON 을 풀지 않는다. time 은 그 줄 바로 앞에 적힌 시각이다.
 * @param {number} fd @param {number} from @param {number} to @param {Buffer[]} needles @param {number} [stop] @param {() => void} [cut] @returns {Generator<{ line: string, pos: number, time: number }>}
 */
export function* linesIn(fd, from, to, needles, stop = Infinity, cut) {
  let rest = Buffer.alloc(0), base = from, skip = from > 0;
  for (let at = from; at < to;) {
    if (Date.now() > stop) return cut?.();
    const chunk = Buffer.allocUnsafe(Math.min(CHUNK, to - at));
    const n = readSync(fd, chunk, 0, chunk.length, at);
    if (!n) return;
    at += n;
    let all = rest.length ? Buffer.concat([rest, chunk.subarray(0, n)]) : chunk.subarray(0, n);
    if (skip) {
      // 줄의 한가운데에서 시작했으면 다음 줄부터
      const first = all.indexOf(NL) + 1;
      if (!first) { base += all.length; continue; }
      [all, base, skip] = [all.subarray(first), base + first, false];
    }
    const end = all.lastIndexOf(NL) + 1;
    /** @type {Map<number, number>} */
    const found = new Map();
    for (const needle of needles) {
      for (let i = all.indexOf(needle); i >= 0 && i < end;) {
        const e = all.indexOf(NL, i);
        found.set(all.lastIndexOf(NL, i) + 1, e);
        i = all.indexOf(needle, e);
      }
    }
    for (const [s, e] of [...found].sort((x, y) => x[0] - y[0])) yield { line: all.toString("utf8", s, e), pos: base + s, time: timeAt(all, all.lastIndexOf(STAMP, s)) || timeAt(all, all.indexOf(STAMP, s)) };
    rest = Buffer.from(all.subarray(end));
    base += end;
  }
}
/** 그림이 든 줄은 글자가 수백만이라 그림은 버리고 푼다 @returns {any} */
const parse = (/** @type {string} */ line) => { try { return JSON.parse(line.length > 1e6 ? line.replace(/"data":"[^"]{1000,}"/g, '"data":""') : line); } catch { return undefined; } };

// ---- 사람이 친 말 ---------------------------------------------------
/** 프로그램이 끼워 넣은 글 */
const NOT_MINE = /^(<|Caveat:|This session is being continued|\[SYSTEM NOTIFICATION|\[Request interrupted|# AGENTS\.md instructions)/;
/** 글 하나에서 사람이 친 말만 @param {unknown} content */
export function typed(content) {
  const texts = typeof content === "string" ? [content] : Array.isArray(content) ? content.flatMap((x) => (typeof x?.text === "string" && /^(input_)?text$/.test(x.type) ? [x.text] : [])) : [];
  return texts.flatMap((t) => {
    const order = /<command-name>\s*(\/[^<]+?)\s*<\/command-name>/.exec(t)?.[1];
    const more = /<command-args>([\s\S]*?)<\/command-args>/.exec(t)?.[1]?.trim();
    if (order) return more ? [`${order} ${more}`] : [];
    const own = t.replace(/<(system-reminder|ide_[a-z_]+)>[\s\S]*?<\/\1>/g, "").replace(/<pasted_content[^>]*>([\s\S]*?)<\/pasted_content[^>]*>/g, (_, /** @type {string} */ x) => `(붙여 넣은 글 ${x.trim().length}자)`).replace(/^[\s\S]*## My request for Codex:\s*/, "").trim();
    return !own || NOT_MINE.test(own) ? [] : [own];
  }).join("\n");
}
/** 대화에 친 열쇠나 비밀번호를 옮겨 보이지 않는다. 가려서 잃는 것이 적으므로 넉넉하게 가린다 */
export const veil = (/** @type {string} */ t) => t
  .replace(/\b(?:sk-(?:or-v1-)?[0-9a-f]{32,}|sk-(?=[\w-]*\d)(?=[\w-]*[A-Z])[\w-]{16,}|(?:AIza|gh[pousr]_|github_pat_|glpat-|xox[a-z]-|eyJ|sbp_|sb_secret_|hf_|npm_|AKIA|ntn_|secret_|whsec_|GOCSPX-)[\w.-]{12,}|hooks\.slack\.com\/(?:services|workflows)\/[\w/]{20,})/g, "(열쇠)")
  // 연결 한 줄의 열쇠는 「번호.비밀.비밀」 이다 — 긴 쪽부터 견줘 뒤의 비밀이 남지 않게
  .replace(/\b[a-z0-9]{4,16}\.(?:(?:[\w-]{32})?\.[\w-]{32}|[\w-]{32})(?![\w-]|\.[a-z]{2,8}\b)/g, "(열쇠)")
  .replace(/(\bBearer\s+)[\w.~+/-]{24,}/gi, "$1(열쇠)")
  .replace(/((?:key|secret|token|키|토큰)["']?\s*(?:는|은)?\s*[:=]?\s*["']?)(?=[!-~]*\d)[\w./+-]{24,}/gi, "$1(열쇠)")
  .replace(/(\b[a-z][a-z0-9+]*:\/\/[^\s/:@]*:)[^\s/@]+@/gi, "$1(가림)@")
  .replace(/(?<!\d)\d{6}\s?-\s?[1-8]\d{6}(?!\d)/g, "(주민등록번호)")
  .replace(/((?:비밀\s?번호|비번|패스워드|암호|password|passwd|\bpwd|\bpw)\s*(?:는|은|이|가|[:=])\s*["'「]?)(?=[!-~]*[A-Za-z0-9])[!-~]{4,}/gi, "$1(가림)")
  .replace(/((?:비밀\s?번호|비번|패스워드|password|passwd|\bpwd|\bpw)\s+["'「]?)(?=[!-~]*\d)[!-~]{4,}/gi, "$1(가림)");
const cut = (/** @type {string} */ t, /** @type {number} */ max) => { const s = veil(t).replace(/\s+/g, " ").trim(); return s.length > max ? `${s.slice(0, max)}…` : s; };

// ---- 나눈 대화 ------------------------------------------------------
const list = (/** @type {string} */ dir) => { try { return readdirSync(dir, { withFileTypes: true }); } catch { return []; } };
const stat = (/** @type {string} */ f) => { try { return statSync(f); } catch { return undefined; } };
const needles = (/** @type {string[]} */ all) => all.map((x) => Buffer.from(x));
const EDIT = /"name":"(?:Write|Edit|MultiEdit|NotebookEdit)","input":\{(?:"replace_all":(?:true|false),)?"(?:file|notebook)_path":"((?:[^"\\]|\\.)*)"/g;
const CLAUDE = needles(['"type":"user","message":{"role":"user","content":"', '"type":"user","message":{"role":"user","content":[{"type":"text"', '"type":"user","message":{"role":"user","content":[{"type":"image"', '"commandMode":"prompt"', '"type":"ai-title"', '"type":"custom-title"', '"role":"assistant","content":[{"type":"text"', '"name":"Write","input":{', '"name":"Edit","input":{']);
/** 클로드 코드는 마지막으로 친 말을 부를 때마다 다시 적어 둔다 */
const LAST = '{"type":"last-prompt"';
const SKIM = [...CLAUDE, Buffer.from(LAST)];
const CODEX = needles(['"type":"session_meta"', '"role":"user","content":[{"type":"input_text"', '"last_agent_message":"', "*** Add File: ", "*** Update File: "]);
const idOf = (/** @type {string} */ tool, /** @type {string} */ file) => path.basename(file, ".jsonl").split("-").slice(tool === "코덱스" ? -5 : 0).join("-");

/** @typedef {{ tool: string, file: string, at: number }} Found */
/** 그 기간에 이어 적힌 기록 — 새것부터 @returns {Found[]} */
function records(/** @type {number} */ since) {
  const root = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(HOME, ".claude"), "projects");
  const claude = list(root).filter((d) => d.isDirectory()).flatMap((d) => list(path.join(root, d.name)).filter((f) => f.isFile() && f.name.endsWith(".jsonl")).map((f) => ({ tool: "클로드 코드", file: path.join(root, d.name, f.name) })));
  const days = path.join(process.env.CODEX_HOME || path.join(HOME, ".codex"), "sessions");
  // 며칠 전에 연 대화를 이어 갈 수 있어, 폴더의 날짜가 아니라 바뀐 때로 고른다
  const codex = list(days).flatMap((y) => list(path.join(days, y.name)).flatMap((m) => list(path.join(days, y.name, m.name)).flatMap((d) => list(path.join(days, y.name, m.name, d.name)).filter((f) => f.name.endsWith(".jsonl")).map((f) => ({ tool: "코덱스", file: path.join(days, y.name, m.name, d.name, f.name) })))));
  return [...claude, ...codex].map((x) => ({ ...x, at: stat(x.file)?.mtimeMs ?? 0 })).filter((x) => x.at >= since).sort((a, b) => b.at - a.at);
}
/** 코덱스는 대화의 제목을 따로 모아 둔다 */
const codexTitles = () => {
  const f = path.join(process.env.CODEX_HOME || path.join(HOME, ".codex"), "session_index.jsonl");
  return new Map(existsSync(f) ? readFileSync(f, "utf8").split("\n").flatMap((l) => { const j = parse(l); return j?.id ? [[String(j.id), String(j.thread_name ?? "")]] : []; }) : []);
};

/** 대화 하나를 읽는 자리 */
class Reader {
  constructor(/** @type {Found} */ { tool, file }, /** @type {number} */ since, /** @type {number} */ until) {
    this.fd = openSync(file, "r");
    this.codex = tool === "코덱스";
    [this.since, this.until] = [since, until];
    /** @type {Talk} */
    this.talk = { id: idOf(tool, file), tool, title: "", cwd: "", turns: [], edits: new Map(), part: false };
    const { size } = fstatSync(this.fd);
    // 누가 연 대화인지는 맨 앞에 적힌다. 프로그램이 부른 것은 사람이 한 일이 아니다
    const b = Buffer.alloc(Math.min(size, PIECE));
    readSync(this.fd, b, 0, b.length, 0);
    const first = b.toString("utf8");
    this.mine = this.codex ? !/^[^\n]*"source":(?:\{|"exec")/.test(first) : !/"entrypoint":"sdk/.test(first);
    if (this.codex) this.talk.cwd = parse(first.slice(0, first.indexOf("\n")))?.payload?.cwd ?? "";
    Object.assign(this, this.mine ? spanOf(this.fd, size, since, until) : { from: 0, to: 0 });
  }
  /** @type {number} */ from = 0;
  /** @type {number} */ to = 0;
  /** @type {{ pos: number, text: string }[]} */ replies = [];
  seen = new Set();
  /** 줄 하나 — 돌려주는 것은 그때 마지막으로 친 말이다 */
  add(/** @type {{ line: string, pos: number, time: number }} */ { line, pos, time }) {
    const j = this.seen.has(pos) ? undefined : parse(line);
    if (!j) return undefined;
    this.seen.add(pos);
    const t = this.talk;
    const p = j.payload ?? {};
    const at = Date.parse(j.timestamp) || time;
    const on = at >= this.since && at <= this.until;
    const edit = (/** @type {string} */ f) => void t.edits.set(f, (t.edits.get(f) ?? 0) + 1);
    if (j.type === "last-prompt") {
      const text = typed(j.lastPrompt);
      if (text && on) t.turns.push({ pos, at, text });
      return text;
    }
    if (j.type === "ai-title" || j.type === "custom-title") t.title = j.customTitle || j.aiTitle || t.title;
    else if (!on || j.isSidechain) return undefined;
    else if (j.type === "user" && !j.isMeta && !j.isCompactSummary) {
      const text = typed(j.message?.content);
      if (text) { t.turns.push({ pos, at, text }); t.cwd = j.cwd || t.cwd; }
    } else if (j.attachment?.type === "queued_command") {
      // 일하는 도중에 친 말은 따로 적힌다 — 다른 에이전트나 알림이 끼워 넣은 것은 origin 이 사람이 아니다
      const { commandMode, origin, prompt } = j.attachment;
      const text = commandMode === "prompt" && (origin?.kind ?? "human") === "human" ? typed(prompt) : "";
      if (text) { t.turns.push({ pos, at, text }); t.cwd = j.cwd || t.cwd; }
    } else if (j.type === "assistant") {
      const text = (Array.isArray(j.message?.content) ? j.message.content : []).filter((/** @type {any} */ x) => x.type === "text").map((/** @type {any} */ x) => x.text).join("\n").trim();
      if (text) this.replies.push({ pos, text });
      t.cwd ||= j.cwd ?? "";
      for (const m of line.matchAll(EDIT)) edit(JSON.parse(`"${m[1]}"`));
    } else if (j.type === "response_item" && p.role === "user") {
      const text = typed(p.content);
      if (text) t.turns.push({ pos, at, text });
    } else if (j.type === "event_msg" && p.last_agent_message) this.replies.push({ pos, text: String(p.last_agent_message) });
    else if (j.type === "response_item") for (const m of String(p.input ?? p.arguments ?? "").matchAll(/\*\*\* (?:Add|Update) File: (.+)/g)) edit(path.resolve(t.cwd || HOME, m[1].trim()));
    return undefined;
  }
  /** 통째로 */
  whole(/** @type {number} */ stop) {
    for (const row of linesIn(this.fd, this.from, this.to, this.codex ? CODEX : CLAUDE, stop, () => void (this.talk.part = true))) this.add(row);
  }
  /** 그 자리부터 읽어 처음 만난 「마지막으로 친 말」 들 @returns {{ first: string, last: string, end: number } | undefined} */
  spot(/** @type {number} */ from, /** @type {number} */ to) {
    for (let at = from; at < to; at += PIECE) {
      const end = Math.min(to, at + PIECE);
      const said = [...linesIn(this.fd, Math.floor(at), Math.floor(end), SKIM)].flatMap((row) => this.add(row) || []);
      if (said.length) return { first: said[0], last: said[said.length - 1], end };
    }
    return undefined;
  }
  /** 같은 말을 여러 번 찾은 것은 하나로 — 줄여 적힌 것보다 친 그대로를 남긴다. 친 말마다 마지막 답을 붙인다 */
  close(/** @type {Map<string, string>} */ titles) {
    closeSync(this.fd);
    const t = this.talk;
    const key = (/** @type {string} */ x) => x.replace(/\s+/g, " ").slice(0, 90);
    /** @type {Turn[]} */
    const out = [];
    for (const x of t.turns.sort((a, b) => a.pos - b.pos)) {
      const last = out[out.length - 1];
      if (last && key(last.text) === key(x.text)) { if (x.text.length > last.text.length) last.text = x.text; } else out.push({ ...x });
    }
    let k = 0;
    for (const r of this.replies.sort((a, b) => a.pos - b.pos)) {
      while (k + 1 < out.length && out[k + 1].pos <= r.pos) k++;
      if (out[k] && out[k].pos <= r.pos) out[k].reply = r.text;
    }
    t.turns = out;
    t.title ||= titles.get(t.id) ?? "";
    return out.length ? t : undefined;
  }
}
/** 이보다 작은 기록과 코덱스의 기록은 통째로 읽는다 */
const SMALL = 24 << 20;
/**
 * 큰 기록은 하나가 2기가일 때도 있어 통째로 읽지 않는다. 마지막으로 친 말이 서로 다른 두 자리 사이를 반씩 갈라, 말이 바뀐 자리를 찾아간다.
 * 가장 넓게 비어 있는 곳부터 보므로 시간이 모자라도 고르게 본 것이 남는다.
 */
function skim(/** @type {Reader[]} */ all, /** @type {number} */ stop) {
  /** @type {{ r: Reader, from: number, to: number, left: string, right: string }[]} */
  let gaps = all.flatMap((r) => {
    const tail = Math.max(r.from, r.to - 4 * PIECE);
    const end = [...linesIn(r.fd, tail, r.to, SKIM)].flatMap((row) => r.add(row) || []);
    const head = r.spot(r.from, tail);
    return head ? [{ r, from: head.end, to: tail, left: head.last, right: end[0] ?? "" }] : [];
  });
  const open = () => (gaps = gaps.filter((g) => g.left !== g.right && g.to > g.from)).length;
  while (open() && Date.now() < stop) {
    const g = gaps.reduce((a, b) => (b.to - b.from > a.to - a.from ? b : a));
    gaps.splice(gaps.indexOf(g), 1);
    if (g.to - g.from <= 3 * PIECE) {
      // 말이 바뀐 자리를 거의 찾았다 — 친 그대로의 말과 그 앞의 마지막 답이 여기에 있다
      for (const row of linesIn(g.r.fd, Math.max(g.r.from, g.from - PIECE), Math.min(g.r.to, g.to + PIECE), SKIM)) g.r.add(row);
      continue;
    }
    const mid = Math.floor((g.from + g.to) / 2);
    const s = g.r.spot(mid, g.to);
    gaps.push({ ...g, to: mid, right: s?.first ?? g.right });
    if (s) gaps.push({ ...g, from: s.end, left: s.last });
  }
  gaps.forEach((g) => (g.r.talk.part = true));
}
/** @returns {{ talks: Talk[], late: number }} */
function readTalks(/** @type {number} */ since, /** @type {number} */ until) {
  const start = Date.now();
  const titles = codexTitles();
  const found = records(since);
  const big = [];
  /** @type {Talk[]} */
  const talks = [];
  let late = 0;
  for (const f of found) {
    if (Date.now() > start + TALK_MS * 0.6) { late++; continue; }
    const r = new Reader(f, since, until);
    if (!r.mine || r.codex || r.to - r.from <= SMALL) {
      if (r.mine) r.whole(start + TALK_MS * 0.6);
      talks.push(...[r.close(titles) ?? []].flat());
    } else big.push(r);
  }
  skim(big, start + TALK_MS);
  talks.push(...big.flatMap((r) => r.close(titles) ?? []));
  return { talks: talks.sort((a, b) => b.turns[b.turns.length - 1].at - a.turns[a.turns.length - 1].at), late };
}

// ---- 일한 폴더와 git --------------------------------------------------
/** 잠깐 쓰고 버리는 자리 */
const TEMP = [os.tmpdir(), path.join(HOME, ".claude"), path.join(HOME, ".codex"), path.join(HOME, "AppData")].map((d) => d.toLowerCase());
const isTemp = (/** @type {string} */ f) => TEMP.some((d) => f.toLowerCase().startsWith(d)) || /[\\/](scratchpad|node_modules)[\\/]/i.test(f);
/** @type {Map<string, string>} */
const roots = new Map();
/** 그 파일이 든 일 폴더 — git 저장소, 없으면 package.json 이 있는 곳, 그것도 없으면 그 폴더 */
function rootOf(/** @type {string} */ dir) {
  const had = roots.get(dir);
  if (had) return had;
  let pack = "", at = dir;
  for (let i = 0; i < 12 && at !== path.dirname(at) && at.toLowerCase() !== HOME.toLowerCase(); i++, at = path.dirname(at)) {
    if (existsSync(path.join(at, ".git"))) { roots.set(dir, at); return at; }
    if (!pack && existsSync(path.join(at, "package.json"))) pack = at;
  }
  roots.set(dir, pack || dir);
  return pack || dir;
}
/** @returns {Promise<string>} */
const git = (/** @type {string} */ dir, /** @type {string[]} */ ...args) => new Promise((done) => {
  execFile("git", ["-C", dir, "-c", "core.quotepath=false", ...args], { encoding: "utf8", windowsHide: true, timeout: GIT_MS, maxBuffer: 3e7 }, (e, out) => done(e ? "" : out.trim()));
});
/** @typedef {{ name: string, dir: string, remote: string, site: string, mine: { day: string, text: string }[], others: [string, number][] }} Repo */
/** @returns {Promise<Repo | undefined>} */
async function repoOf(/** @type {string} */ dir, /** @type {number} */ since, /** @type {number} */ until) {
  const [me, log, origin] = await Promise.all([
    git(dir, "config", "user.email"), git(dir, "remote", "get-url", "origin"),
    git(dir, "log", "--all", "--no-merges", `--since=${new Date(since).toISOString()}`, `--until=${new Date(until).toISOString()}`, "--date=format-local:%m/%d", "--pretty=%an%x1f%ae%x1f%ad%x1f%s"),
  ]).then(([x, y, z]) => [x.toLowerCase(), z, y]);
  const rows = log.split("\n").map((l) => l.split("\x1f")).filter((r) => r.length === 4 && !/^(WIP on|index on|untracked files on) /.test(r[3]));
  if (!rows.length) return undefined;
  /** @type {Map<string, number>} */
  const others = new Map();
  rows.filter((r) => r[1].toLowerCase() !== me).forEach((r) => others.set(r[0], (others.get(r[0]) ?? 0) + 1));
  const site = path.join(dir, ".vercel", "project.json");
  const vercel = existsSync(site) ? parse(readFileSync(site, "utf8")) : undefined;
  return {
    name: path.basename(dir), dir, remote: origin.replace(/\/\/[^/@]*@/, "//").replace(/\.git$/, ""), site: vercel?.projectName ? `Vercel 프로젝트 ${vercel.projectName}` : "",
    mine: rows.filter((r) => r[1].toLowerCase() === me).map((r) => ({ day: r[2], text: r[3] })), others: [...others],
  };
}
/** 작업 폴더를 여럿 둔 저장소는 한 번만 본다 */
async function reposOf(/** @type {string[]} */ dirs, /** @type {number} */ since, /** @type {number} */ until) {
  const real = await Promise.all(dirs.filter((d) => existsSync(path.join(d, ".git"))).slice(0, 40).map(async (d) => /** @type {const} */ ([path.resolve(d, (await git(d, "rev-parse", "--git-common-dir")) || d), d])));
  return (await Promise.all([...new Map(real).values()].map((d) => repoOf(d, since, until)))).flatMap((r) => r ?? []);
}

// ---- 만든 파일 -------------------------------------------------------
const MADE = /\.(pptx?|pdf|hwpx?|docx?|xlsx?|key|pages|mp4|mov|psd|ai|fig|skp|dwg|blend)$/i;
const SKIP = /^(\.|~\$|node_modules$|dist$|build$|out$|venv$|__pycache__$|cache$)/i;
/** 그 기간에 생기거나 바뀐 발표 자료 · 문서 · 영상 — 폴더마다 모은다. 지나가며 본 git 저장소 가운데 그 기간에 움직인 것도 함께 준다 */
function madeFiles(/** @type {string[]} */ dirs, /** @type {number} */ since, /** @type {number} */ until) {
  const stop = Date.now() + FILES_MS;
  /** @type {Map<string, { name: string, at: number }[]>} */
  const out = new Map();
  const seen = new Set();
  /** @type {string[]} */
  const repos = [];
  const line = dirs.map((dir) => ({ dir, depth: 0 }));
  for (let i = 0; i < line.length && Date.now() < stop; i++) {
    const { dir, depth } = line[i];
    if (seen.has(dir.toLowerCase())) continue;
    seen.add(dir.toLowerCase());
    for (const e of list(dir)) {
      if (e.name === ".git" && (e.isFile() || (stat(path.join(dir, ".git", "logs", "HEAD"))?.mtimeMs ?? 0) >= since)) repos.push(dir);
      if (SKIP.test(e.name)) continue;
      const f = path.join(dir, e.name);
      if (e.isDirectory()) { if (depth < 6) line.push({ dir: f, depth: depth + 1 }); } else if (MADE.test(e.name)) {
        const s = stat(f);
        if (s && s.mtimeMs >= since && s.mtimeMs <= until) out.set(dir, [...(out.get(dir) ?? []), { name: e.name, at: s.mtimeMs }]);
      }
    }
  }
  return { rows: [...out].map(([dir, files]) => ({ dir, files: files.sort((a, b) => b.at - a.at) })).sort((a, b) => b.files[0].at - a.files[0].at), repos };
}

// ---- 글로 -----------------------------------------------------------
const two = (/** @type {number} */ n) => String(n).padStart(2, "0");
const when = (/** @type {number} */ at) => { const d = new Date(at); return `${d.getMonth() + 1}/${d.getDate()} ${two(d.getHours())}:${two(d.getMinutes())}`; };
const day = (/** @type {number} */ at) => { const d = new Date(at); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };
/** 가장 자세한 것부터 적어 보고, 길이에 맞는 첫 글을 쓴다 @param {((level: number) => string)} write */
function fit(write, levels = 6) {
  let text = "";
  for (let n = 0; n < levels; n++) if ((text = write(n)).length <= LETTERS) return text;
  return `${text.slice(0, LETTERS)}\n… 길어서 여기서 끊었습니다. --since 와 --until 로 기간을 나눠 다시 돌리면 나머지가 나옵니다.`;
}
const ME = fileURLToPath(import.meta.url);

/** 기간 안의 모든 것 */
export async function overview(/** @type {number} */ since, /** @type {number} */ until) {
  const { talks, late } = readTalks(since, until);
  const byRoot = (/** @type {Talk} */ t) => {
    /** @type {Map<string, string[]>} */
    const m = new Map();
    for (const f of t.edits.keys()) if (!isTemp(f)) { const r = rootOf(path.dirname(f)); m.set(r, [...(m.get(r) ?? []), path.relative(r, f)]); }
    return [...m].sort((a, b) => b[1].length - a[1].length);
  };
  const work = talks.map((t) => ({ t, where: byRoot(t) }));
  const dirs = [...new Set([...work.flatMap((w) => w.where.map(([r]) => r)), ...talks.filter((t) => t.cwd && !isTemp(t.cwd) && t.cwd.toLowerCase() !== HOME.toLowerCase()).map((t) => rootOf(t.cwd))])]
    // 사용자 폴더나 드라이브의 맨 위에 있는 파일을 고쳤다고 그 아래를 통째로 뒤지지 않는다
    .filter((d) => existsSync(d) && d.toLowerCase() !== HOME.toLowerCase() && d !== path.dirname(d));
  const desks = [HOME, ...list(path.join(HOME, "OneDrive")).length ? [path.join(HOME, "OneDrive")] : [], ...(WIN ? ["D:\\", "E:\\"] : [])].flatMap((d) => ["Desktop", "Documents", "바탕 화면", "문서"].map((x) => path.join(d, x)));
  const made = madeFiles([...desks, ...dirs].filter((d) => existsSync(d)), since, until);
  const repos = await reposOf([...new Set([...dirs, ...made.repos])], since, until);
  const short = (/** @type {string} */ f) => (f.toLowerCase().startsWith(HOME.toLowerCase()) ? `~${f.slice(HOME.length)}` : f);
  return fit((n) => {
    const [quotes, letters, reply, commits, folders] = [[10, 220, 500, 30, 40], [6, 180, 350, 20, 30], [4, 150, 250, 14, 20], [3, 120, 160, 9, 14], [2, 90, 100, 5, 10], [1, 70, 0, 3, 6]][n];
    return [
      `# 이 PC에 남은 기록 (${day(since)} ~ ${day(until)})`,
      "이 PC에서 읽기만 했고 아무 데도 보내지 않았습니다. 여기 적힌 것은 실마리입니다. 끝까지 됐는지, 배포했는지, 보냈는지는 그 폴더와 주소를 열어 확인하고 적습니다.",
      `\n## 나눈 대화 ${talks.length}개`,
      ...work.map(({ t, where }) => {
        const picked = t.turns.length <= quotes ? t.turns : [...t.turns.slice(0, Math.ceil(quotes / 2)), ...(quotes > 1 ? t.turns.slice(-Math.floor(quotes / 2)) : [])];
        const last = t.turns[t.turns.length - 1].reply;
        return [
          `\n[${t.id.slice(0, 8)}] ${t.title ? `「${cut(t.title, 80)}」 ` : ""}${t.tool} · ${when(t.turns[0].at)} ~ ${when(t.turns[t.turns.length - 1].at)} · 친 말 ${t.turns.length}번 · ${short(t.cwd)}${t.part ? " · 기록이 커서 골라 읽음" : ""}`,
          ...picked.map((x) => `  - ${when(x.at)} ${cut(x.text, letters)}`),
          ...(reply && last ? [`  마지막 답: ${cut(last, reply)}`] : []),
          ...where.slice(0, 4).map(([r, f]) => `  고친 파일: ${short(r)} ${f.length}개 (${f.slice(-3).join(", ")}${f.length > 3 ? " …" : ""})`),
        ].join("\n");
      }),
      ...(late ? [`\n시간이 모자라 읽지 못한 대화가 ${late}개 있습니다. 기간을 나눠 다시 돌려 주세요.`] : []),
      ...(repos.length ? [`\n## git 저장소 ${repos.length}개`] : []),
      ...repos.sort((a, b) => b.mine.length - a.mine.length).map((r) => [
        `\n- ${r.name} (${[short(r.dir), r.remote, r.site].filter(Boolean).join(" · ")}) 내 커밋 ${r.mine.length}개${r.others.length ? ` · ${r.others.map(([who, k]) => `${who} ${k}개`).join(" · ")}` : ""}`,
        ...r.mine.slice(0, commits).map((c) => `  - ${c.day} ${cut(c.text, letters)}`), ...(r.mine.length > commits ? [`  - 밖에 ${r.mine.length - commits}개`] : []),
      ].join("\n")),
      ...(made.rows.length ? [`\n## 그 기간에 생기거나 바뀐 문서 · 영상`, ...made.rows.slice(0, folders).map((r) => `- ${short(r.dir)} ${r.files.length}개: ${r.files.slice(0, 5).map((f) => `${f.name} (${when(f.at)})`).join(", ")}${r.files.length > 5 ? " …" : ""}`), ...(made.rows.length > folders ? [`- 밖에 폴더 ${made.rows.length - folders}개`] : [])] : []),
      `\n대화 하나를 자세히 보려면 [ ] 안의 글자로 부릅니다: node "${ME}" --talk ${talks[0]?.id.slice(0, 8) ?? "1a2b3c4d"} --since ${day(since)} --until ${day(until)}`,
    ].join("\n");
  });
}
/** 대화 하나 — 친 말과 그때마다의 마지막 답 */
export function oneTalk(/** @type {string} */ id, /** @type {number} */ since, /** @type {number} */ until) {
  const hit = records(0).find((f) => idOf(f.tool, f.file).startsWith(id));
  const r = hit && new Reader(hit, since, until);
  r?.whole(Date.now() + TALK_MS);
  const t = r?.close(codexTitles());
  if (!t) return `「${id}」로 시작하는 대화에서 그 기간에 친 말을 찾지 못했습니다.`;
  return fit((n) => {
    const [said, reply, keep] = [[1200, 1500, Infinity], [700, 800, Infinity], [500, 400, Infinity], [300, 250, Infinity], [300, 250, 60], [200, 200, 40]][n];
    const rows = t.turns.slice(-keep);
    return [
      `# ${t.title ? `「${t.title}」` : t.id} (${t.tool} · ${t.cwd})`,
      ...(rows.length < t.turns.length ? [`앞의 ${t.turns.length - rows.length}번은 줄였습니다. --until 을 앞당기면 나옵니다.`] : []),
      ...rows.flatMap((x) => [`\n${when(x.at)} ${cut(x.text, said)}`, ...(x.reply ? [`  답: ${cut(x.reply, reply)}`] : [])]),
      ...(t.part ? ["\n시간이 모자라 끝까지 읽지 못했습니다. --since 와 --until 로 기간을 좁혀 주세요."] : []),
    ].join("\n");
  });
}

/** 바로 부른 것인가 — 드라이브 글자를 소문자로 적거나, 사용자 폴더를 다른 곳에 이어 둔 PC 에서도 */
const same = (/** @type {string} */ a, /** @type {string} */ b) => { try { return realpathSync.native(a) === realpathSync.native(b); } catch { return false; } };
if (process.argv[1] && same(process.argv[1], fileURLToPath(import.meta.url))) {
  const args = process.argv.slice(2);
  const given = (/** @type {string} */ name) => { const i = args.indexOf(`--${name}`); return i < 0 ? undefined : args[i + 1] ?? ""; };
  /** 그날 0시 (이 PC 의 시각) */
  const dateOf = (/** @type {string} */ name) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(given(name) ?? "");
    if (given(name) !== undefined && !m) { console.error(`--${name} 은 2026-12-31 처럼 적어 주세요.`); process.exit(1); }
    return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime() : undefined;
  };
  const DAY = 86_400_000;
  const talk = given("talk");
  const since = dateOf("since") ?? (talk ? 0 : Date.now() - 7 * DAY);
  const until = (dateOf("until") ?? Date.now()) + DAY - 1;
  console.log(talk ? oneTalk(talk, since, until) : await overview(since, until));
}
