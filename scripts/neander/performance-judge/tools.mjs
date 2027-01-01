// ============================================================
//  세 프로그램을 부르는 법 — 클로드 · 코덱스 · 안티그래비티
// ------------------------------------------------------------
//  이미 내고 있는 구독으로만 부른다.
//    · API 키가 환경 변수에 있으면 그 키로 돈이 나가므로 모두 지우고 부른다
//    · 부르기 전에 남은 한도를 먼저 읽는다. 97%를 썼으면 부르지 않는다 — 한도를 넘겨 크레딧이나 추가 요금을 건드리지 않게
//    · 한도를 넘기면 돈을 내고 더 쓰는 계정(클로드의 추가 사용 · 쓴 만큼 내는 코덱스 요금제)은 아예 부르지 않는다
//  심사에 주인의 것이 섞이지 않는다.
//    · 주인의 설정을 쓰지 않는다. 주인의 지시문 · 메모 · 메일 · 폴더 이름이 AI 에게 가지 않는다
//      (설정 폴더를 따로 두고, 그럴 수 없는 맥의 클로드 코드는 부를 때 주인의 것을 모두 끈다)
//    · 도구를 모두 끈다. 심사할 글에 무엇이 적혀 있어도 이 PC 에서는 아무 일도 일어나지 않는다
//  주인의 로그인은 읽기만 한다. 갱신하는 권한은 옮기지 않으므로 원래 쓰던 로그인이 풀리지 않는다.
// ============================================================
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WIN = process.platform === "win32";
const MAC = process.platform === "darwin";
const HOME = os.homedir();
const APPDATA = process.env.APPDATA ?? path.join(HOME, "AppData", "Roaming");
const LOCAL = process.env.LOCALAPPDATA ?? path.join(HOME, "AppData", "Local");
const HERE = path.dirname(fileURLToPath(import.meta.url));
/** 심사기만 쓰는 폴더 — 열쇠 · 기록 · 프로그램마다의 설정. 깔아 둔 것이면 이 파일이 든 app 폴더의 바로 위다. 돌고 있는 것과 말을 나누는 문의 이름이 여기서 나온다 */
export const BASE = path.basename(HERE) === "app" ? path.dirname(HERE) : path.resolve(process.env.NEANDER_JUDGE_HOME ?? path.join(HOME, ".neander-judge"));
/** 프로그램이 일하는 폴더. AI 에게 보이는 자리라 주인의 이름이 들지 않은 곳에 둔다. 공개된 지시문만 담는다 */
export const DESK = WIN ? path.join(process.env.ProgramData ?? "C:\\ProgramData", "neander-judge") : "/tmp/neander-judge";
/** 한도를 이만큼 쓰면 심사는 쉰다 — 함께 부른 몇 개가 아직 돌고 있어도 한도를 넘지 않을 만큼만 남긴다 */
export const FULL = 0.97;

/** @typedef {"claude" | "codex" | "agy"} Tool */
/** @typedef {"full" | "login" | "none" | "pay" | "late" | "bad"} Why  한도 참 · 로그인 풀림 · 프로그램 없음 · 돈이 나갈 수 있는 계정 · 늦음 · 답이 이상함 */
/** @typedef {{ tool: Tool, model: string, effort: "low" | "medium" | "high", kind: string, system: string, schema: object, user: string, ms?: number }} Call */
/** @typedef {{ used: number, until?: number, pay?: boolean }} Limit  가장 많이 찬 한도(0~1) · 거의 찼을 때 풀리는 때 · 돈이 더 나갈 수 있는 계정인가 */
/** @typedef {{ json: unknown, model?: string, limit?: Limit }} Said */
/** @typedef {{ why: Why, text: string, until?: number }} Trouble */

const trouble = (/** @type {Why} */ why, /** @type {string} */ text, /** @type {number | undefined} */ until) => Object.assign(new Error(text), { why, until });
const read = (/** @type {string} */ file) => readFileSync(file, "utf8");
const readJson = (/** @type {string} */ file) => JSON.parse(read(file));
/** 심사기가 스스로 적어 둔 것 — PC 가 갑자기 꺼져 깨졌으면 없는 것으로 보고 새로 쓴다 */
const mineJson = (/** @type {string} */ file) => { try { return readJson(file); } catch { return undefined; } };
const list = (/** @type {string} */ dir) => (existsSync(dir) ? readdirSync(dir) : []);
/** 다른 부름이 읽고 있는 파일을 반만 쓴 채로 두지 않는다 */
function put(/** @type {string} */ file, /** @type {string} */ text) {
  if (existsSync(file) && read(file) === text) return file;
  mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}`;
  writeFileSync(temp, text, { mode: 0o600 });
  renameSync(temp, file);
  return file;
}

// ---- 프로그램 찾기 — 사람마다 깐 길이 다르다 ---------------------------------
const byVersion = (/** @type {{ v: string }} */ a, /** @type {{ v: string }} */ b) => b.v.localeCompare(a.v, "en", { numeric: true });
const newest = (/** @type {{ v: string, file: string }[]} */ all) => all.filter((x) => existsSync(x.file)).sort(byVersion)[0]?.file;
/** 편집기에 깐 확장 */
const extensions = (/** @type {RegExp} */ name) => [".vscode", ".vscode-insiders", ".cursor", ".windsurf", ".antigravity"].flatMap((d) => list(path.join(HOME, d, "extensions")).flatMap((x) => {
  const v = name.exec(x)?.[1];
  return v ? [{ v, dir: path.join(HOME, d, "extensions", x) }] : [];
}));
/** npm 으로 깐 것 — 윈도의 보통 자리 · 노드 옆(nvm) · volta */
const packages = (/** @type {string} */ name) => [
  path.join(APPDATA, "npm", "node_modules"), path.join(path.dirname(process.execPath), "node_modules"), path.join(path.dirname(process.execPath), "..", "lib", "node_modules"),
  ...[path.join(LOCAL, "Volta"), path.join(HOME, ".volta")].flatMap((v) => ["node_modules", "lib/node_modules"].map((m) => path.join(v, "tools", "image", "packages", name, m))),
].map((d) => path.join(d, name)).filter((d) => existsSync(path.join(d, "package.json")));
const inPath = (/** @type {string} */ name) => (process.env.PATH ?? "").split(path.delimiter).map((d) => path.join(d, WIN ? `${name}.exe` : name)).find((f) => existsSync(f));

/** 주인의 환경 변수에서 AI 와 얽힌 것은 모두 지운다 — 키가 남아 있으면 구독 대신 그 키로 돈이 나간다 */
function envOf(/** @type {Record<string, string>} */ more = {}) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|ANTHROPIC|MCP_|CODEX|OPENAI|GEMINI|GOOGLE|AGY|ANTIGRAVITY|OPENROUTER|AI_GATEWAY)/i.test(k)));
  return { ...env, ...more };
}

/** @typedef {{ say: (o: object) => void, close: () => void, kill: () => void }} Line  말하기 · 말을 마치기 · 바로 끄기 */
/** @type {Set<() => void>} 지금 돌고 있는 프로그램을 끄는 법 */
const running = new Set();
/** 부르고 있던 것을 모두 끈다 — 심사기를 멈출 때 남겨 두면, 쓰이지 않을 답에 한도를 쓰고 지우려는 폴더도 쥐고 있다 */
export const hush = () => running.forEach((kill) => kill());
/** @returns {Promise<{ code: number | null, out: string, err: string, late: boolean }>} */
function run(/** @type {string} */ exe, /** @type {string[]} */ args, /** @type {{ input?: string, env?: Record<string, string>, ms?: number, talk?: (text: string, line: Line) => void }} */ { input, env, ms = 30_000, talk } = {}) {
  mkdirSync(DESK, { recursive: true });
  return new Promise((done, fail) => {
    const p = spawn(exe, args, { cwd: DESK, env: envOf(env), windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "", late = false, seen = 0;
    // 주인이 PC 를 쓰고 있을 때 느려지지 않게
    try { if (p.pid) os.setPriority(p.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* 벌써 끝났다 */ }
    const kill = () => {
      if (WIN && p.pid) spawn("taskkill", ["/PID", String(p.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }).on("error", () => p.kill());
      else p.kill("SIGKILL");
    };
    running.add(kill);
    const timer = setTimeout(() => { late = true; kill(); }, ms);
    /** @type {Line} */
    const line = { say: (o) => p.stdin.write(`${JSON.stringify(o)}\n`), close: () => p.stdin.end(), kill };
    p.stdout.setEncoding("utf8").on("data", (d) => {
      out += d;
      if (!talk) return;
      for (let i; (i = out.indexOf("\n", seen)) >= 0; seen = i + 1) talk(out.slice(seen, i), line);
    });
    p.stderr.setEncoding("utf8").on("data", (d) => (err += d));
    p.stdin.on("error", () => undefined);
    p.on("error", (e) => { clearTimeout(timer); running.delete(kill); fail(trouble("none", `실행하지 못했습니다: ${e.message}`)); });
    p.on("close", (code) => { clearTimeout(timer); running.delete(kill); done({ code, out, err, late }); });
    if (talk) talk("", line);
    else p.stdin.end(input ?? "");
  });
}
/** @returns {any[]} */
const rowsOf = (/** @type {string} */ out) => out.split("\n").flatMap((l) => { try { return l.trim() ? [JSON.parse(l)] : []; } catch { return []; } });
/** 지시문과 답 모양은 파일로 준다. 이름에 지문을 넣어, 지시문이 바뀌는 사이에 옛 것을 읽지 않게 */
function papers(/** @type {Pick<Call, "kind" | "system" | "schema">} */ { kind, system, schema }) {
  const shape = JSON.stringify(schema);
  const mark = createHash("sha256").update(system + shape).digest("hex").slice(0, 10);
  return { mark, shape, system: put(path.join(DESK, `${kind}-${mark}.txt`), system), schema: put(path.join(DESK, `${kind}-${mark}.json`), shape) };
}
/** 답 글자 → JSON. 코드 울타리를 두르는 모델이 있다 */
function jsonOf(/** @type {unknown} */ text) {
  if (text && typeof text === "object") return text;
  try {
    return JSON.parse(String(text ?? "").trim().replace(/^```(?:json)?\s*|\s*```$/g, ""));
  } catch {
    throw trouble("bad", "답이 중간에 끊겼거나 정해진 모양이 아닙니다");
  }
}
const LATE = "정해진 시간 안에 답하지 못했습니다";
/** 답이 정해진 모양이 아님 — AI 가 쓴 글에는 심사한 내용이 들어 있을 수 있어 길이만 적는다 */
const misshapen = (/** @type {unknown} */ text) => trouble("bad", `정해진 모양이 아닌 답 (${String(text ?? "").length}자)`);
const FULL_TEXT = /usage limit|rate.?limit|quota|exhausted|out of credits|limit reached|too many requests/i;
/** 구독의 한도가 아니라 서버가 잠깐 붐비는 것 — 한도가 찬 것으로 알면 몇 초짜리 일로 오래 쉰다 */
const BUSY_TEXT = /not your usage limit|temporarily limiting/i;
const LOGIN_TEXT = /log ?in|sign ?in|unauthori[sz]ed|authenticat|\b401\b|oauth|token.*(expired|invalid|revoked)/i;
/** 답 대신 온 말 → 까닭 */
function whyOf(/** @type {string} */ text, /** @type {number | undefined} */ until) {
  const said = text.replace(/\s+/g, " ").trim().slice(0, 300);
  if (FULL_TEXT.test(text) && !BUSY_TEXT.test(text)) return trouble("full", said, until);
  return trouble(LOGIN_TEXT.test(text) ? "login" : "bad", said || "답이 비어 있습니다");
}
/** @returns {Limit} */
function limitOf(/** @type {{ used: number, reset?: number }[]} */ windows) {
  const tight = windows.filter((w) => w.used >= FULL && w.reset).map((w) => /** @type {number} */ (w.reset));
  return { used: Math.max(0, ...windows.map((w) => w.used)), ...(tight.length ? { until: Math.max(...tight) } : {}) };
}

// ---- 클로드 ------------------------------------------------------
export function claudeExe() {
  const exe = WIN ? "claude.exe" : "claude";
  // 클로드 데스크톱 앱이 받아 둔 것 — 맥은 앱 꾸러미 안에 있고, 윈도 스토어에서 깐 앱은 저만의 폴더에 둔다
  const apps = MAC ? [path.join(HOME, "Library", "Application Support")]
    : [APPDATA, ...list(path.join(LOCAL, "Packages")).filter((d) => /^Claude_/.test(d)).map((d) => path.join(LOCAL, "Packages", d, "LocalCache", "Roaming"))];
  const got = list(path.join(HOME, ".local", "share", "claude", "versions")).map((v) => ({ v })).sort(byVersion)[0]?.v ?? "0";
  return newest([
    ...extensions(/^anthropic\.claude-code-([\d.]+)/).map(({ v, dir }) => ({ v, file: path.join(dir, "resources", "native-binary", exe) })),
    ...packages("@anthropic-ai/claude-code").map((d) => ({ v: readJson(path.join(d, "package.json")).version, file: path.join(d, "bin", exe) })),
    ...apps.map((d) => path.join(d, "Claude", "claude-code")).flatMap((d) => list(d).flatMap((v) => [path.join(d, v, exe), path.join(d, v, "claude.app", "Contents", "MacOS", exe)].map((file) => ({ v, file })))),
    // 설치 프로그램으로 깐 것 — 판 번호는 받아 둔 파일의 이름이다
    { v: got, file: path.join(HOME, ".local", "bin", exe) },
  ]) ?? inPath("claude");
}
/**
 * 주인이 지금 로그인한 것. 심사 전용 설정 폴더로 옮겨 쓰되 갱신하는 권한은 옮기지 않는다.
 * 맥은 로그인을 파일로 두지 않아 옮길 것이 없으므로 주인의 클로드 코드를 그대로 부른다. 주인의 지시문 · 메모 · 설정 · 도구는 부를 때 모두 끈다.
 * 어느 쪽이든 한도를 읽는 로그인과 부르는 로그인이 같아야 한다. 다르면 한도가 찬 계정인 줄 모르고 불러 돈이 나갈 수 있다.
 */
function claudeLogin() {
  const file = path.join(HOME, ".claude", ".credentials.json");
  const o = existsSync(file) ? readJson(file).claudeAiOauth : undefined;
  if (!o?.accessToken) throw trouble("login", "이 PC에 클로드 코드의 로그인이 없습니다. 클로드 코드를 열어 한 번 로그인해 주세요");
  if (o.expiresAt < Date.now() + 60_000) throw trouble("login", "클로드 로그인이 오래돼 새로 받아야 합니다. 클로드 코드를 한 번 쓰면 풀립니다");
  return o;
}
/** @returns {Said} */
export function readClaude(/** @type {string} */ out, /** @type {string} */ err = "") {
  const rows = rowsOf(out);
  const info = rows.filter((r) => r.type === "rate_limit_event").pop()?.rate_limit_info;
  // 모델 하나에만 걸린 주간 한도는 칸 밖에 따로 온다
  const windows = [...Object.values(info?.unifiedWindows ?? {}), ...(info?.rateLimitType !== "overage" ? [info] : [])].filter((w) => Number.isFinite(w?.utilization));
  const pay = !!info?.overageStatus && info.overageStatus !== "rejected";
  // 얼마나 썼는지 적히지 않은 답이면 모르는 것이다 — 앞서 읽은 한도를 0% 로 덮지 않는다
  const limit = windows.length || pay ? { ...limitOf(windows.map((w) => ({ used: w.utilization, reset: Number(w.resetsAt) * 1000 || undefined }))), ...(pay ? { pay } : {}) } : undefined;
  // 추가 요금으로 넘어간 신호가 보이면 답이 있어도 쓰지 않고 멈춘다
  if (info?.isUsingOverage || info?.overageInUse || info?.rateLimitType === "overage") throw trouble("pay", "구독 한도를 넘어 추가 요금이 붙는 상태입니다");
  const r = rows.find((x) => x.type === "result");
  if (r && !r.is_error && !r.structured_output) throw misshapen(r.result);
  // 함께 온 때는 한도로 거절당했을 때만 풀리는 때다. 그 밖에는 한도가 새로 시작하는 때라 며칠 뒤일 수 있다
  const full = info?.status === "rejected";
  if (!r || r.is_error) throw whyOf(`${r?.result ?? ""} ${r?.errors ?? ""} ${full ? "usage limit" : ""} ${r ? "" : err}`, full ? Number(info.resetsAt) * 1000 || undefined : undefined);
  return { json: r.structured_output, model: rows.find((x) => x.type === "system" && x.subtype === "init")?.model, limit };
}
async function claude(/** @type {Call} */ a) {
  const exe = claudeExe();
  if (!exe) throw trouble("none", "이 PC에 클로드 코드가 없습니다");
  const p = papers(a);
  const home = path.join(BASE, "claude");
  const env = {
    ...(MAC ? {} : { CLAUDE_CONFIG_DIR: home, CLAUDE_CODE_OAUTH_TOKEN: claudeLogin().accessToken }),
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", CLAUDE_CODE_DISABLE_CLAUDE_MDS: "1", CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1", CLAUDE_CODE_DISABLE_CURRENT_DATE: "1", CLAUDE_CODE_DISABLE_FAST_MODE: "1",
  };
  mkdirSync(home, { recursive: true });
  const args = ["-p", "--model", a.model, "--effort", a.effort, "--system-prompt-file", p.system, "--json-schema", p.shape, "--tools", "", "--permission-mode", "dontAsk", "--safe-mode", "--strict-mcp-config", "--setting-sources", "", "--disable-slash-commands", "--no-session-persistence", "--output-format", "stream-json", "--verbose"];
  const r = await run(exe, args, { input: a.user, env, ms: a.ms });
  if (r.late) throw trouble("late", LATE);
  return readClaude(r.out, r.err);
}

/** 클로드에게 남은 한도를 잇달아 물으면 거절당하고, 한 번 거절당하면 클로드 코드가 5분 동안은 다시 묻지 않는다. 그래서 방금 읽은 것은 다시 쓴다 */
const CLAUDE_KEEP = 150_000;
const CLAUDE_AGAIN = 305_000;
/** @returns {Limit} */
export function readClaudeLimit(/** @type {any} */ answer) {
  const r = answer?.rate_limits;
  // 심사에 쓰지 않는 모델에만 걸린 한도는 보지 않는다
  const windows = (Array.isArray(r?.limits) ? r.limits : []).filter((/** @type {any} */ w) => Number.isFinite(w.percent) && (!w.scope || /sonnet|opus/i.test(w.scope.model?.display_name ?? "")));
  if (!windows.length) throw trouble("bad", "클로드가 남은 한도를 알려 주지 않았습니다", Date.now() + CLAUDE_AGAIN);
  return { ...limitOf(windows.map((/** @type {any} */ w) => ({ used: Number(w.percent_precise ?? w.percent) / 100, reset: Date.parse(w.resets_at) || undefined }))), ...(r.extra_usage?.is_enabled ? { pay: true } : {}) };
}
/** 클로드 코드에게 남은 한도와 추가 사용이 켜졌는지 묻는다 — AI 는 부르지 않는다 */
async function claudeLimit() {
  const exe = claudeExe();
  if (!exe) throw trouble("none", "이 PC에 클로드 코드가 없습니다");
  const mark = markOf("claude");
  // 방금 읽은 것은 적어 두고 함께 쓴다 — 설치할 때 본 것을 곧이어 켜지는 심사기가 이어 쓰게
  const memo = path.join(BASE, "claude", "limit.json");
  const had = mineJson(memo);
  if (mark && had?.mark === mark && Date.now() - had.at < CLAUDE_KEEP) return had.limit;
  /** @type {Record<string, string>} */
  const env = { DISABLE_AUTOUPDATER: "1", DISABLE_TELEMETRY: "1", DISABLE_ERROR_REPORTING: "1" };
  if (!MAC) {
    // 갱신하는 권한은 옮기지 않는다 — 두 곳에서 갱신하면 주인의 로그인이 풀린다
    const { refreshToken: _, ...login } = claudeLogin();
    env.CLAUDE_CONFIG_DIR = path.join(BASE, "claude", "limit");
    put(path.join(env.CLAUDE_CONFIG_DIR, ".credentials.json"), JSON.stringify({ claudeAiOauth: login }));
  }
  /** @type {any} */
  let got;
  const r = await run(exe, ["-p", "--tools", "", "--safe-mode", "--strict-mcp-config", "--setting-sources", "", "--no-session-persistence", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose"], {
    env, ms: 40_000,
    talk(text, line) {
      if (!text) return line.say({ type: "control_request", request_id: "limit", request: { subtype: "get_usage", skip_behaviors: true } });
      const m = rowsOf(text)[0];
      if (m?.type === "control_response" && m.response?.request_id === "limit") { got = m.response; line.close(); }
    },
  });
  if (!got && r.late) throw trouble("late", LATE);
  if (got?.subtype !== "success") throw whyOf(`${got?.error ?? r.err} (클로드 코드가 옛것이면 새 판으로 올려 주세요)`);
  const limit = readClaudeLimit(got.response);
  put(memo, JSON.stringify({ mark, at: Date.now(), limit }));
  return limit;
}

// ---- 코덱스 ------------------------------------------------------
function codexExe() {
  const exe = WIN ? "codex.exe" : "codex";
  const under = (/** @type {string} */ dir) => list(dir).map((d) => path.join(dir, d));
  const npm = packages("@openai/codex").flatMap((d) => under(path.join(d, "node_modules", "@openai"))).flatMap((d) => under(path.join(d, "vendor"))).flatMap((d) => [path.join(d, "bin", exe), path.join(d, "codex", exe)]);
  // 편집기 확장과 데스크톱 앱에도 같은 프로그램이 들어 있다. 판 번호를 매기는 법이 저마다 달라, 가장 나중에 깔린 것을 고른다
  const inside = extensions(/^openai\.chatgpt-([\d.]+)/).flatMap(({ dir }) => under(path.join(dir, "bin"))).map((d) => path.join(d, exe));
  const app = path.join(LOCAL, "OpenAI", "Codex", "bin");
  const mac = ["/Applications", path.join(HOME, "Applications")].flatMap((d) => ["Codex.app", "ChatGPT.app"].map((a) => path.join(d, a, "Contents", "Resources")));
  const all = [...npm, ...inside, ...[app, ...under(app), ...(MAC ? mac : [])].map((d) => path.join(d, exe))].filter((f) => existsSync(f));
  return all.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0] ?? inPath("codex");
}
const CODEX_OFF = ["apps", "shell_tool", "unified_exec", "image_generation", "view_image", "plugins", "remote_plugin", "hooks", "goals", "browser_use", "browser_use_external", "browser_use_full_cdp_access", "computer_use", "in_app_browser", "in_app_chat", "in_app_voice", "in_app_local_automation", "tool_suggest", "skill_mcp_dependency_install", "workspace_dependencies", "sleep_tool", "code_mode_host", "shell_snapshot", "model_catalog_lookup", "model_catalog_in_context", "tool_call_mcp_elicitation", "realtime_conversation", "daemon_auto_start", "daemon_updates", "mentions_v2"];
/** 심사 전용 설정 폴더 — 주인의 AGENTS.md 가 섞이지 않게 하려면 폴더를 나누는 길뿐이다 */
function codexHome() {
  const home = path.join(BASE, "codex");
  const from = path.join(HOME, ".codex", "auth.json");
  const auth = existsSync(from) ? readJson(from) : undefined;
  if (!auth?.tokens?.access_token) throw trouble("login", '이 PC에 코덱스 로그인이 없습니다. 로그인해 두었는데도 이러면 ~/.codex/config.toml 에 cli_auth_credentials_store = "file" 을 적고 다시 로그인해 주세요');
  const ends = JSON.parse(Buffer.from(auth.tokens.access_token.split(".")[1], "base64url").toString()).exp * 1000;
  if (ends < Date.now() + 60_000) throw trouble("login", "코덱스 로그인이 오래돼 새로 받아야 합니다. 코덱스를 한 번 쓰면 풀립니다");
  const mine = path.join(home, "auth.json");
  const had = mineJson(mine);
  // 갱신하는 권한은 옮기지 않는다 — 두 곳에서 갱신하면 주인의 로그인이 풀린다
  if (had?.tokens?.access_token !== auth.tokens.access_token || Date.now() - Date.parse(had.last_refresh) > 86_400_000) {
    put(mine, JSON.stringify({ ...auth, OPENAI_API_KEY: null, tokens: { ...auth.tokens, refresh_token: "" }, last_refresh: new Date().toISOString() }));
  }
  put(path.join(home, "config.toml"), [
    'forced_login_method = "chatgpt"', 'web_search = "disabled"', 'approval_policy = "never"', "project_doc_max_bytes = 0", "check_for_update_on_startup = false",
    "include_permissions_instructions = false", "include_apps_instructions = false", "include_environment_context = false", "include_collaboration_mode_instructions = false",
    "", "[skills]", "include_instructions = false", "", "[agents]", "enabled = false", "", "[history]", 'persistence = "none"', "", "[analytics]", "enabled = false", "", "[features]", ...CODEX_OFF.map((f) => `${f} = false`), "",
  ].join("\n"));
  return { CODEX_HOME: home };
}
/** @returns {Said} */
export function readCodex(/** @type {string} */ out, /** @type {string} */ err = "") {
  const rows = rowsOf(out);
  const bad = rows.find((r) => r.type === "turn.failed");
  const text = rows.filter((r) => r.type === "item.completed" && r.item?.type === "agent_message").pop()?.item.text;
  if (bad || !rows.some((r) => r.type === "turn.completed") || !text) throw whyOf(`${bad?.error?.message ?? ""} ${rows.filter((r) => r.type === "error").map((r) => r.message).join(" ")} ${rows.length ? "" : err}`);
  return { json: jsonOf(text) };
}
async function codex(/** @type {Call} */ a) {
  const exe = codexExe();
  if (!exe) throw trouble("none", "이 PC에 코덱스가 없습니다");
  const p = papers(a);
  const args = ["exec", "--ignore-rules", "--ephemeral", "--skip-git-repo-check", "-s", "read-only", "-m", a.model, "-c", `model_reasoning_effort="${a.effort}"`, "-c", `model_instructions_file="${p.system.replaceAll("\\", "/")}"`, "--output-schema", p.schema, "--json", "-C", DESK, "-"];
  const r = await run(exe, args, { input: a.user, env: codexHome(), ms: a.ms });
  if (r.late) throw trouble("late", LATE);
  return readCodex(r.out, r.err);
}
/** @returns {Limit} */
export function readCodexLimit(/** @type {any} */ answer) {
  const l = answer?.rateLimits ?? {};
  const windows = [l.primary, l.secondary].filter(Boolean).map((w) => ({ used: (Number(w.usedPercent) || 0) / 100, reset: Number(w.resetsAt) * 1000 || undefined }));
  // 정해진 한도 없이 첫 부름부터 크레딧이 나가는 회사 요금제가 있다
  if (/usage_based$/.test(l.planType ?? "") || (!windows.length && l.credits)) return { used: 0, pay: true };
  if (!windows.length) throw trouble("bad", "코덱스가 남은 한도를 알려 주지 않았습니다");
  // 막힌 표시가 있으면 비율이 얼마든 다 찬 것으로 본다. 그 밖의 요금제에서 사 둔 크레딧은 한도를 다 쓴 뒤에야 나가므로 그 앞에서 멈춘다
  if (l.rateLimitReachedType || l.spendControlReached === true || answer.ordinaryUsageAllowed === false) windows.push({ used: 1, reset: windows.map((w) => w.reset).find(Boolean) });
  // 사 둔 크레딧이 있으면 한도를 다 쓴 바로 다음부터 나간다. 심사 한 번이 남은 한도를 넘길 수 있어 조금 일찍 멈춘다
  const near = l.credits?.hasCredits ? windows.find((w) => w.used >= 0.9) : undefined;
  if (near) windows.push({ used: 1, reset: near.reset });
  return limitOf(windows);
}
async function codexLimit() {
  const exe = codexExe();
  if (!exe) throw trouble("none", "이 PC에 코덱스가 없습니다");
  /** @type {any} */
  let got;
  const r = await run(exe, ["app-server"], {
    env: codexHome(), ms: 25_000,
    talk(text, line) {
      if (!text) return line.say({ id: 1, method: "initialize", params: { clientInfo: { name: "neander-judge", title: "neander-judge", version: "1" } } });
      const m = rowsOf(text)[0];
      if (m?.id === 1) { line.say({ method: "initialized" }); line.say({ id: 2, method: "account/rateLimits/read" }); }
      if (m?.id === 2) { got = m; line.kill(); }
    },
  });
  if (r.late) throw trouble("late", LATE);
  if (!got?.result) throw whyOf(got?.error?.message ?? "한도를 읽지 못했습니다");
  return readCodexLimit(got.result);
}

// ---- 안티그래비티 --------------------------------------------------
const agyExe = () => [path.join(HOME, ".gemini", "bin"), path.join(LOCAL, "agy", "bin")].map((d) => path.join(d, WIN ? "agy.exe" : "agy")).find((f) => existsSync(f)) ?? inPath("agy");
/** 심사하는 도중에 새 판을 받느라 멈추지 않게 */
const AGY_ENV = { AGY_CLI_DISABLE_AUTO_UPDATE: "1" };
/** 한도를 넘겨도 AI 크레딧을 쓰지 않는다. 심사한 대화가 주인의 목록에 섞이지 않게 한다 */
const AGY_SETTINGS = JSON.stringify({ useG1Credits: false, toolPermission: "strict", enableTerminalSandbox: true, showFeedbackSurvey: false, showHeadlessSessions: false });
/**
 * 안티그래비티는 대화를 늘 저장하고, 지우는 명령은 오간 글(brain)을 남긴다. 그래서 심사한 대화를 번호로 짚어 둘 다 지운다.
 * 번호는 대화가 열리자마자 적어 둔다. 도중에 PC 가 꺼져 못 지운 것도 다음에 지운다. 주인의 대화는 건드리지 않는다.
 */
const TALKS = path.join(BASE, "agy-talks.txt");
const isTalk = (/** @type {unknown} */ id) => typeof id === "string" && /^[0-9a-f-]{36}$/.test(id);
const talks = () => (existsSync(TALKS) ? read(TALKS).split("\n").filter(isTalk) : []);
/** @type {Set<string>} 지금 답하고 있거나 지우고 있는 대화 */
const inUse = new Set();
/** 심사한 대화를 지운다 — 번호를 주지 않으면 적어 둔 것 모두. 목록은 이 폴더를 쓰는 다른 심사기와 함께 쓰므로, 답하고 난 뒤에는 제 것만 지운다 */
export async function forget(ids = talks()) {
  const exe = agyExe();
  const home = path.join(HOME, ".gemini", "antigravity-cli");
  for (const id of new Set(ids.filter(isTalk))) {
    if (inUse.has(id)) continue;
    inUse.add(id);
    const file = path.join(home, "conversations", `${id}.db`);
    try {
      if (exe && existsSync(file)) await run(exe, ["conversations", "clean", "--yes", id], { env: AGY_ENV, ms: 60_000 }).catch(() => undefined);
      // PC 가 바빠 명령이 끝나지 못했어도 글은 남기지 않는다
      for (const f of [file, `${file}-wal`, `${file}-shm`, path.join(home, "brain", id)]) await rm(f, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
      put(TALKS, talks().filter((x) => x !== id).join("\n"));
    } catch { /* 아직 쓰고 있는 파일이다 — 다음에 지운다 */ }
    inUse.delete(id);
  }
}
/** @returns {Said} */
export function readAgy(/** @type {string} */ out, /** @type {string} */ err = "") {
  const rows = rowsOf(out);
  const r = rows.filter((x) => x.event === "result").pop()?.result;
  if (r?.status !== "SUCCESS") throw whyOf(`${r?.error ?? ""} ${/AGY_ERROR.*/.exec(err)?.[0] ?? (r ? "" : err)}`);
  if (!r.structured_output) throw misshapen(r.response);
  return { json: jsonOf(r.structured_output), model: rows.find((x) => x.event === "init")?.init?.model };
}
async function agy(/** @type {Call} */ a) {
  const exe = agyExe();
  if (!exe) throw trouble("none", "이 PC에 안티그래비티가 없습니다");
  const p = papers(a);
  // 기본 지시문과 도구를 모두 빼고 심사 지시문만 둔 에이전트. finish 는 답을 정해진 모양으로 내는 데 쓴다
  const name = `neander-${a.kind}-${p.mark}`;
  put(path.join(DESK, ".agents", "agents", `${name}.md`), `---\nname: ${name}\ndescription: ${a.kind}\ntools:\n  - finish\nexcludeDefaultComponents: true\nmainAgent: true\nsubagent: false\ncommandExecutionPolicy: "off"\n---\n\n${a.system}\n`);
  const args = ["--model", `${a.model}-${a.effort}`, "--agent", name, "--no-server", "--sandbox", "--disable-slash-commands", "--settings", AGY_SETTINGS, "--input-format", "stream-json", "--output-format", "stream-json", "--json-schema", p.schema, "-p="];
  let id = "";
  try {
    const r = await run(exe, args, {
      env: AGY_ENV, ms: a.ms,
      talk(text, line) {
        if (!text) { line.say({ event: "user", message: { role: "user", content: a.user } }); return line.close(); }
        const got = id ? "" : rowsOf(text)[0]?.conversation_id;
        if (!isTalk(got)) return;
        inUse.add((id = got));
        try { put(TALKS, [...talks(), id].join("\n")); } catch { /* 적지 못해도 답하고 나서 지운다 */ }
      },
    });
    if (r.late) throw trouble("late", LATE);
    return readAgy(r.out, r.err);
  } finally {
    inUse.delete(id);
    void forget([id]).catch(() => undefined);
  }
}
/** @returns {Limit} */
export function readAgyLimit(/** @type {any} */ answer) {
  const buckets = (answer?.command?.data?.groups ?? []).find((/** @type {any} */ g) => /gemini/i.test(g.name))?.buckets ?? [];
  // 쓴 만큼 돈을 내는 계정에는 구독의 한도 칸이 아예 없다
  if (!buckets.length) throw trouble("pay", "안티그래비티 계정에 구독의 한도가 없습니다. 쓴 만큼 돈이 나갈 수 있어 부르지 않습니다");
  // 남은 양을 모르는 칸은 비워서 온다. 아는 칸만 본다
  const known = buckets.filter((/** @type {any} */ b) => Number.isFinite(b.remaining_fraction));
  if (!known.length) throw trouble("bad", "안티그래비티가 남은 한도를 알려 주지 않았습니다");
  return limitOf(known.map((/** @type {any} */ b) => ({ used: 1 - b.remaining_fraction, reset: Date.parse(b.reset_time) || undefined })));
}
async function agyLimit() {
  const exe = agyExe();
  if (!exe) throw trouble("none", "이 PC에 안티그래비티가 없습니다");
  // 프로그램이 300MB 가 넘어, PC 가 바쁠 때는 켜지는 데만 2분 가까이 걸린다
  const r = await run(exe, ["usage", "--json"], { env: AGY_ENV, ms: 170_000 });
  if (r.late) throw trouble("late", LATE);
  const got = rowsOf(r.out.replace(/\s*\n\s*/g, " "))[0];
  if (got?.status !== "SUCCESS") throw whyOf(`${got?.error ?? ""} ${r.err}`);
  return readAgyLimit(got);
}

// ---- 밖에서 쓰는 것 ------------------------------------------------
const CALL = { claude, codex, agy };
const LIMIT = { claude: claudeLimit, codex: codexLimit, agy: agyLimit };
/** 한 번 부른다. 답하지 못하면 까닭(why)이 적힌 오류를 던진다 @returns {Promise<Said>} */
export const callTool = async (/** @type {Call} */ a) => CALL[a.tool](a);
/** 지금 부를 수 있나 — AI 를 부르지 않고 로그인과 남은 한도만 본다 @returns {Promise<Limit>} */
export const readLimit = async (/** @type {Tool} */ tool) => LIMIT[tool]();
/** 이 한도로는 부르지 않는 까닭 — 없으면 불러도 된다 @returns {"pay" | "full" | undefined} */
export const stopBy = (/** @type {Limit | undefined} */ l) => (l?.pay ? "pay" : l && l.used >= FULL ? "full" : undefined);
/** 맥의 클로드 코드가 적어 둔, 지금 로그인한 계정의 번호 */
const macAccount = () => { const a = readJson(path.join(HOME, ".claude.json")).oauthAccount; return a?.accountUuid && `${a.accountUuid} ${a.organizationUuid}`; };
/** 지금 로그인의 표시 — 다시 로그인하면 달라진다. 앞 로그인으로 안 것을 새 로그인에까지 매기지 않게. 안티그래비티처럼 가릴 수 없으면 비어 있다 */
export function markOf(/** @type {Tool} */ tool) {
  try {
    const key = tool === "claude" ? (MAC ? macAccount() : claudeLogin().accessToken) : tool === "codex" ? readJson(path.join(HOME, ".codex", "auth.json")).tokens.access_token : "";
    return key ? createHash("sha256").update(key).digest("hex").slice(0, 12) : "";
  } catch {
    return "";
  }
}
