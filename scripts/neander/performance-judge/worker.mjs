// ============================================================
//  심사기 — 임원의 PC 에서 돌며, 서버가 적어 둔 물음을 받아 그 PC 의 구독으로 답한다
// ------------------------------------------------------------
//  몇 초마다 서버에 들른다. 받는 것은 공개된 지시문과 이름을 가린 글뿐이고, 하는 일은 넷뿐이다:
//  들르기 · 답하기 · 심사 시작 · 감사 시작. 가리기 · 답 검사 · 점수 · 저장은 모두 서버가 한다.
//  이 PC 의 파일은 서버로 보내지 않는다. 기록 파일에는 언제 무엇을 했는지만 적고 글의 내용은 적지 않는다.
//
//    node worker.mjs          돈다 (setup.mjs 가 PC 를 켤 때마다 저절로 돌게 해 둔다)
//    node worker.mjs check    세 프로그램을 지금 부를 수 있는지 본다
// ============================================================
import { createHash, randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BASE, FULL, callTool, forget, hush, markOf, readLimit, stopBy } from "./tools.mjs";

/** 서버와 주고받는 모양의 판 — lib/neander/performance/pcs.ts 의 PC_VERSION 과 같아야 한다 */
export const VERSION = 1;
export const SITE = "https://neander-erp.vercel.app";
/** @typedef {import("./tools.mjs").Tool} Tool */
/** @typedef {"full" | "login" | "none" | "pay" | "sick"} Halt */
/** @type {Tool[]} */
const TOOLS = ["claude", "codex", "agy"];
const NAME = { claude: "클로드", codex: "코덱스", agy: "안티그래비티" };
const WHY = { full: "한도가 거의 참", login: "로그인이 없거나 오래됨", none: "이 PC에 없음", pay: "돈이 나갈 수 있어 부르지 않음", sick: "답이나 남은 한도를 받지 못해 쉼", late: "시간 안에 답하지 못함", bad: "읽을 수 없는 답" };
const HALTS = ["full", "login", "none", "pay"];
/** 프로그램 하나의 상태를 이 PC 에서 볼 한 줄로 */
const lineOf = (/** @type {Tool} */ t, /** @type {{ ok: boolean, why?: Halt, until?: number }} */ s, more = "") => `  ${s.ok ? "○" : "×"} ${NAME[t]} — ${s.ok ? "부를 수 있음" : WHY[s.why ?? "none"]}${s.until && s.why !== "pay" ? ` (${kst(s.until)}까지)` : ""}${more}`;

/** 한꺼번에 하는 일 — 프로그램마다 셋, 심사와 감사는 둘까지. 주인이 PC 를 쓰고 있어도 버겁지 않게 */
const ROOM = 3;
const RUNS = 2;
/** 잇달아 이만큼 답하지 못하면 그 프로그램은 잠시 쉰다 — 프로그램이 바뀌어 답을 못 읽게 됐을 때 성과마다 헛되이 부르지 않게 */
const SICK = 3;
export const PACE = {
  /** 들르는 간격 — 일하는 동안과 그 뒤 잠깐(warm) · 조용할 때 */
  busy: 2_000, quiet: 30_000, warm: 120_000,
  /** 이만큼마다 살아 있다고 알린다. 서버는 90초 동안 소식이 없으면 꺼진 것으로 본다 — 그만큼 들르지 못했으면 PC 가 잠들었다 깬 것이다 */
  tell: 55_000, slept: 90_000,
  /** 남은 한도를 다시 읽는 간격 — 그냥 쉴 때 · 부를 수 없는 까닭이 있거나 지난번에 못 읽었을 때 · 처음으로 읽지 못했을 때. 클로드는 못 읽는 때가 있어 자주 읽는다 — 지난 값을 믿는 동안 몇 번 더 읽어 볼 수 있게 */
  limit: { claude: 600_000, codex: 1_800_000, agy: 1_800_000 }, again: 300_000, retry: 20_000,
  /** 부르기 바로 앞에 이보다 오래된 것이면 다시 읽는다 */
  stale: { claude: 60_000, codex: 60_000, agy: 180_000 },
  /** 읽지 못했을 때 지난 값을 믿는 시간 — 남은 여유 1%에 30초씩. 30%를 썼으면 30분, 85%를 썼으면 2분 30초 */
  trust: 3_000_000,
  /** 부르려면 물음의 남은 시간이 적어도 이만큼은 있어야 한다 — 늦어서 버려질 답에 구독을 쓰지 않게 */
  least: 60_000,
  /** 잇달아 답하지 못한 것과, 언제 풀릴지 모르는 채 거절당한 것을 쉬는 시간 */
  sick: 1_800_000,
  /** 풀릴 때를 모르는 채 잇달아 거절당하면 그 몇 배로 늘린다 — 30분 · 2시간 · 하루. 함께 답하는 다른 AI 만 되풀이해 부르고 그 답을 버리지 않게 */
  longer: [1, 4, 48],
  /** 시작하지 못한 심사를 다시 시작하기까지 */
  rest: 60_000, soon: 10_000,
  /** 서버가 이 PC 를 모른다고 하거나 심사기의 판이 다를 때 */
  off: 300_000,
};

/**
 * 돌기 시작한다. 서버와 이야기하는 법(post)과 AI 를 부르는 법(tools)을 받으므로, 시험에서는 둘 다 가짜로 바꿔 끼운다.
 * @param {{ post: (body: any, ms?: number) => Promise<any>, log?: (text: string) => void, tools?: { callTool: typeof callTool, readLimit: typeof readLimit, stopBy: typeof stopBy, markOf: typeof markOf }, pace?: Partial<typeof PACE> }} o
 */
export function serve({ post, log = () => undefined, tools = { callTool, readLimit, stopBy, markOf }, pace = {} }) {
  const P = { ...PACE, ...pace };
  let on = true;
  /** @type {(() => void) | undefined} */
  let wake;
  const nap = (/** @type {number} */ ms) => new Promise((/** @type {(v?: unknown) => void} */ r) => { const t = setTimeout(r, ms); wake = () => { clearTimeout(t); r(); }; });
  /** 기다리지 말고 바로 들른다 */
  const poke = () => wake?.();

  // ---- 세 프로그램의 상태 ----------------------------------------
  /**
   * at 마지막으로 읽어 본 때 · sure 남은 한도를 마지막으로 안 때 · mark 그때의 로그인 · heard 읽어서가 아니라 부르다 거절당해 안 까닭인가
   * bad 잇달아 답하지 못한 횟수 · no 풀릴 때를 모르는 채 잇달아 거절당한 횟수 · noAt 마지막으로 그렇게 거절당한 때 · used 그때 쓴 비율 · note 까닭을 풀어 적은 말 — 이 PC 에서만 보인다
   * @typedef {{ ok: boolean, why?: Halt, until?: number, heard?: boolean, note?: string, at: number, sure: number, used: number, mark: string, bad: number, no: number, noAt: number }} State
   */
  /** @type {() => State} */
  const blank = () => ({ ok: false, why: "none", at: 0, sure: 0, used: 1, mark: "", bad: 0, no: 0, noAt: 0 });
  /** @type {Record<Tool, State>} */
  const state = { claude: blank(), codex: blank(), agy: blank() };
  /** 서버에서 지난번에 본 번호와, 번호가 그대로여도 다시 봐 달라는 표시. 들르는 도중에 표시가 서면 그다음 번에 쓴다 */
  const seen = { rev: -1, knock: -1 };
  const again = { rev: true, knock: true };
  const shown = () => Object.fromEntries(TOOLS.map((t) => [t, state[t].ok ? { ok: true } : { ok: false, why: state[t].why, ...(state[t].until ? { until: state[t].until } : {}) }]));
  function put(/** @type {Tool} */ t, /** @type {Partial<State> & { ok: boolean }} */ next) {
    const was = state[t];
    state[t] = { ...was, why: undefined, until: undefined, heard: undefined, note: undefined, at: Date.now(), ...next };
    // 다른 로그인이면 앞 로그인이 거절당한 것은 잊는다
    if (state[t].mark !== was.mark && !next.no) state[t].no = 0;
    if (was.ok === next.ok && was.why === next.why) return;
    log(lineOf(t, next).trim());
    // 부를 수 있게 됐으면 기다리던 심사가 있는지 다시 본다
    if (next.ok) again.rev = again.knock = true;
    poke();
  }
  /** @type {Partial<Record<Tool, Promise<void>>>} */
  const reading = {};
  /** 한도를 잇달아 읽지 못한 횟수 — 처음 한 번은 프로그램이 늦게 켜진 것일 때가 많아 곧 다시 읽는다 */
  const missed = { claude: 0, codex: 0, agy: 0 };
  const look = (/** @type {Tool} */ t) => (reading[t] ??= (async () => {
    const mark = tools.markOf(t);
    // 쉬기로 한 것은 그때까지 쉰다. 부르면 거절하면서 한도는 남았다고 알려 주는 때가 있어, 거절당한 것도 읽은 것만으로 풀지 않는다. 다시 로그인하면 풀린다
    const waits = () => !state[t].ok && (state[t].until ?? 0) > Date.now() && (state[t].heard ? state[t].mark === mark : state[t].why === "sick");
    try {
      const limit = await tools.readLimit(t);
      missed[t] = 0;
      if (waits()) return void Object.assign(state[t], { at: Date.now(), mark });
      const why = tools.stopBy(limit);
      put(t, { ok: !why, why, until: why === "full" ? limit.until : undefined, mark, sure: Date.now(), used: limit.used });
    } catch (e) {
      const { why, until, message } = /** @type {any} */ (e);
      const now = Date.now();
      if (HALTS.includes(why)) return put(t, { ok: false, why, until, mark, note: message });
      // 남은 한도를 모르는 채로는 부르지 않는다. 다만 앞서 읽은 여유가 그 사이에 바닥날 수 없는 동안은, 한 번 못 읽었다고 멈추지 않는다. 계정이 바뀌었는지 가릴 수 없는 것은 잠깐만 믿는다
      const s = state[t];
      const first = !missed[t]++;
      const trust = Math.min((FULL - s.used) * P.trust, mark ? Infinity : P.again);
      // 믿기로 한 때가 지난 뒤에 부르게 되면 그 앞에서 다시 읽도록, 읽어 본 때를 그만큼 앞으로 적는다
      if (waits() || (s.ok && s.mark === mark && now - s.sure < trust)) return void Object.assign(s, { at: s.ok ? Math.min(now, s.sure + trust - P.stale[t]) : now, mark });
      if (s.why !== "sick") log(`${NAME[t]}의 남은 한도를 읽지 못함 — ${message}`);
      put(t, { ok: false, why: "sick", until: until ?? (first ? now + P.retry : undefined), mark, note: message });
    }
  })().finally(() => delete reading[t]));
  /** 부른 뒤 — 답이 한도를 함께 알려 왔거나(클로드), 답하지 못한 까닭이 있다. mark 는 부를 때의 로그인(부르는 사이 다른 계정으로 바뀌었으면 새 계정은 묶지 않는다), from 은 부른 때다 */
  function after(/** @type {Tool} */ t, /** @type {{ limit?: import("./tools.mjs").Limit, why?: string, until?: number, note?: string }} */ r, /** @type {string} */ mark, /** @type {number} */ from) {
    const now = Date.now();
    if (r.why && HALTS.includes(r.why)) {
      if ((r.until ?? 0) > now) return put(t, { ok: false, why: /** @type {Halt} */ (r.why), until: r.until, mark, heard: true, note: r.note });
      const same = state[t].mark === mark;
      // 함께 부른 것들이 나란히 거절당한 것은 한 번으로 센다
      if (same && from <= state[t].noAt) return;
      const no = (same ? state[t].no : 0) + 1;
      // 안티그래비티는 다시 로그인한 것을 알 수 없다. 로그인 때문이면 처음에는 한도를 다시 읽는 것에 맡기고, 그 뒤로도 하루까지 쉬지는 않는다
      const blind = t === "agy" && r.why === "login";
      const times = P.longer[Math.min(no - (blind ? 1 : 0), P.longer.length - (blind ? 1 : 0)) - 1];
      // 풀리는 때를 모르면 한도가 찼다고 적지 않는다 — 화면에 지어낸 때가 나온다
      return put(t, { ok: false, why: r.why === "full" ? "sick" : /** @type {Halt} */ (r.why), until: times && now + P.sick * times, mark, heard: true, no, noAt: now, note: r.note });
    }
    const bad = r.why ? state[t].bad + 1 : 0;
    state[t].bad = bad;
    if (!bad) state[t].no = 0;
    if (bad >= SICK) return put(t, { ok: false, why: "sick", until: now + P.sick, bad: SICK - 1, note: r.note });
    if (!r.limit) return;
    const why = tools.stopBy(r.limit);
    const { used } = r.limit;
    if (why) put(t, { ok: false, why, until: why === "pay" ? now + P.sick : r.limit.until, mark, sure: now, used, heard: why === "pay" });
    else if (state[t].mark === mark) Object.assign(state[t], { at: now, sure: now, used });
  }

  // ---- 답하기 ---------------------------------------------------
  /** @type {Map<string, Tool>} 지금 답하고 있는 물음 */
  const held = new Map();
  let worked = 0;
  /** 몇 번 더 해 본다 — 잠깐 끊긴 것 때문에 받은 답을 버리지 않게 */
  async function send(/** @type {object} */ body, /** @type {number} */ until) {
    for (let n = 1; ; n++) {
      try {
        return await post(body);
      } catch (e) {
        if (!on || n >= 6 || Date.now() > until || [401, 403].includes(/** @type {any} */ (e).status)) throw e;
        await new Promise((r) => setTimeout(r, Math.min(8_000, P.busy * n)));
      }
    }
  }
  async function reply(/** @type {any} */ a) {
    const at = Date.now();
    /** @type {Tool} */
    const t = a.tool;
    held.set(a.id, t);
    /** @type {{ json: unknown, model?: string, ms: number } | { why: string }} */
    let said;
    let mark = "", from = at;
    try {
      // 로그인이 바뀐 뒤 아직 들여다보지 않았으면 그 계정의 한도를 모르는 것이다. 읽는 도중에 바뀌었으면 앞 계정의 것을 읽은 것이라 한 번 더 본다
      for (let n = 0; on && n < 2 && (state[t].mark !== tools.markOf(t) || Date.now() - state[t].at > P.stale[t]); n++) await look(t);
      // 심사기를 멈추는 중이다 — 답하지 못했다고 적지 않고 두면, 서버가 켜져 있는 PC 에 다시 묻는다
      if (!on) return;
      mark = tools.markOf(t);
      if (!state[t].ok || state[t].mark !== mark) said = { why: state[t].ok ? "sick" : state[t].why ?? "none" };
      else {
        from = Date.now();
        const left = a.ms - (from - at);
        if (left < Math.min(P.least, a.ms / 2)) {
          said = { why: "sick" };
          log(`${NAME[t]} ${KIND[a.kind] ?? ""} ${sec(at)} — 남은 한도를 읽는 데 오래 걸려 부르지 않음`);
        } else {
          const r = await tools.callTool({ ...a, ms: left });
          said = { json: r.json, model: r.model, ms: Date.now() - at };
          after(t, { limit: r.limit }, mark, from);
        }
      }
    } catch (e) {
      if (!on) return;
      const { why = "bad", until, message } = /** @type {any} */ (e);
      said = { why };
      after(t, { why, until, note: message }, mark, from);
      // 프로그램이 왜 답하지 못했는지는 이 PC 의 기록에만 남긴다
      log(`${NAME[t]} ${KIND[a.kind] ?? ""} ${sec(at)} — ${WHY[/** @type {keyof typeof WHY} */ (why)] ?? why}: ${message}`);
    }
    try {
      const got = await send({ action: "pc.answer", id: a.id, ...said, ...("why" in said ? { v: VERSION, tools: shown() } : {}) }, at + a.ms);
      if (!("why" in said)) log(`${NAME[t]} ${KIND[a.kind] ?? ""} ${sec(at)}${got?.ok === false ? " — 늦어서 쓰이지 않음" : ""}`);
    } catch (e) {
      log(`답을 보내지 못함 — ${/** @type {any} */ (e).message}`);
    } finally {
      held.delete(a.id);
      worked = Date.now();
      poke();
    }
  }
  /** 서버가 준 것이 아는 모양인가 — 이름은 파일 이름과 명령 줄에 들어간다 */
  const isAsk = (/** @type {any} */ a) => TOOLS.includes(a?.tool) && !!KIND[a.kind] && /^[a-z0-9][\w.-]{1,60}$/i.test(a.model) && ["low", "medium", "high"].includes(a.effort) && typeof a.user === "string" && typeof a.system === "string" && !!a.schema && a.ms > 0;

  // ---- 심사 · 감사 시작 -------------------------------------------
  /** @type {Set<string>} */
  const runs = new Set();
  /** @type {Map<string, number>} 시작하지 못한 것 — 이때까지는 다시 시작하지 않는다 */
  const resting = new Map();
  async function start(/** @type {"judge.run" | "audit.run"} */ action, /** @type {{ id?: string, month: string }} */ job) {
    const key = `${action}|${job.id ?? ""}|${job.month}`;
    const at = Date.now();
    runs.add(key);
    try {
      const r = await post({ action, ...job }, 320_000);
      log(`${action === "judge.run" ? `심사 ${job.id}` : "감사"} (${job.month}) ${sec(at)} — ${r.ok ? (r.points === undefined ? `지적 ${r.flags}건` : `${Number(r.points).toFixed(2)}점`) : r.reason}`);
      if (!r.ok) resting.set(key, Date.now() + (r.quiet || r.busy ? P.soon : P.rest));
    } catch (e) {
      resting.set(key, Date.now() + P.rest);
      log(`${action === "judge.run" ? "심사" : "감사"}를 시작하지 못함 (${job.month}) — ${/** @type {any} */ (e).message}`);
    } finally {
      runs.delete(key);
      again.rev = true;
      worked = Date.now();
      poke();
    }
  }

  // ---- 들르기 ---------------------------------------------------
  let told = "", toldAt = 0, cameAt = 0, trouble = "", fails = 0;
  /** @type {number | undefined} */
  let lookAt;
  /** 한 번 들르고, 다음에 들르기까지 기다릴 시간을 돌려준다 */
  async function visit() {
    const now = Date.now();
    for (const [key, until] of resting) if (until <= now) { resting.delete(key); again.rev = true; }
    if (lookAt && lookAt <= now) { lookAt = undefined; again.rev = true; }
    // 잠들었다 깼으면 그 사이의 일을 처음부터 다시 본다 — 함께 부를 다른 PC 는 이 PC 가 꺼진 줄 알고 시작하지 않았을 수 있다
    if (cameAt && now - cameAt > P.slept) again.rev = again.knock = true;
    for (const t of TOOLS) {
      const s = state[t];
      if (now - s.at > (s.ok && !missed[t] ? P.limit[t] : P.again) || (!s.ok && !!s.until && s.until <= now) || s.mark !== tools.markOf(t)) void look(t);
    }
    const free = Math.max(0, RUNS - runs.size);
    const words = JSON.stringify(shown());
    const tell = words !== told || now - toldAt >= P.tell;
    const room = Object.fromEntries(TOOLS.map((t) => [t, ROOM - [...held.values()].filter((x) => x === t).length]));
    const from = { rev: again.rev ? -1 : seen.rev, knock: again.knock ? -1 : seen.knock };
    again.knock = false;
    if (free) again.rev = false;
    // 잠시 쉬게 둔 심사가 줄 앞을 막고 있으면 그 뒤의 것을 받아야 한다
    const out = await post({ action: "pc.visit", v: VERSION, room, free: free && free + resting.size, ...from, have: [...held.keys()], ...(tell ? { tools: shown() } : {}) });
    if (tell) { told = words; toldAt = now; }
    const stop = out.twin ? TWIN : out.old ? OLD : "";
    if (stop) {
      if (trouble !== stop) log(stop);
      trouble = stop;
      return P.off;
    }
    if (trouble) log("서버와 다시 이어짐");
    trouble = "";
    cameAt = now;
    if (free) seen.rev = out.rev;
    seen.knock = out.knock;
    if (out.more) again.knock = true;
    for (const a of out.asks ?? []) {
      if (isAsk(a)) void reply(a);
      else log("모르는 모양의 물음이 와서 답하지 않음");
    }
    (out.start ?? []).filter((/** @type {any} */ j) => { const k = `judge.run|${j.id}|${j.month}`; return !resting.has(k) && !runs.has(k); }).slice(0, free).forEach((/** @type {any} */ j) => void start("judge.run", { id: j.id, month: j.month }));
    if (out.audit && runs.size < RUNS && !resting.has(`audit.run||${out.audit}`) && !runs.has(`audit.run||${out.audit}`)) void start("audit.run", { month: out.audit });
    if (out.wake) lookAt = Math.min(lookAt ?? Infinity, now + out.wake);
    const wait = held.size || runs.size || out.more || now - worked < P.warm ? P.busy : P.quiet;
    return Math.max(P.busy, Math.min(wait, ...[...resting.values(), ...(lookAt ? [lookAt] : [])].map((t) => t - now)));
  }
  const done = (async () => {
    await Promise.all(TOOLS.map(look));
    while (on) {
      let wait;
      try {
        wait = await visit();
        fails = 0;
      } catch (e) {
        const { status, message } = /** @type {any} */ (e);
        // 답을 받지 못했다. 그 사이 맡겨진 물음이 있을 수 있으니 다음에는 처음부터 다시 본다
        again.rev = again.knock = true;
        toldAt = 0;
        fails++;
        if (trouble !== message) log(`서버에 들르지 못함 — ${message}`);
        trouble = message;
        wait = status === 401 || status === 403 ? P.off : Math.min(60_000, P.busy * 2 ** Math.min(fails, 5));
      }
      if (on) await nap(wait);
    }
  })();
  /** 이 PC 에서 상태를 물을 때 보일 글 */
  const words = () => TOOLS.map((t) => (state[t].at ? lineOf(t, state[t], state[t].note ? `\n      ${state[t].note}` : "") : `  … ${NAME[t]} — 확인하는 중`)).join("\n");
  return { done, state, words, stop: () => { on = false; poke(); return done; } };
}
/** @type {Record<string, string>} */
const KIND = { judge: "심사", audit: "감사", record: "글 정리" };
const sec = (/** @type {number} */ at) => `${((Date.now() - at) / 1000).toFixed(1)}초`;
const OLD = "심사기가 옛것이라 쉼 — 성과 관리의 「심사 기록」에 있는 명령을 다시 돌려 주세요";
const TWIN = "같은 열쇠를 다른 PC가 쓰고 있어 쉼 — 성과 관리의 「심사 기록」에서 이 PC를 따로 연결하고, 새로 나온 명령을 돌려 주세요";
const kst = (at = Date.now()) => new Date(at + 9 * 3600_000).toISOString().slice(0, 19).replace("T", " ");

/** 이 PC 의 표시 — 같은 열쇠를 두 PC 에서 돌리면 서버가 알아보게 한다. 폴더를 통째로 옮긴 새 PC 도 가리되, 네트워크를 옮기면 바뀌는 PC 이름은 쓰지 않는다. 뜻 없는 글자로 바꿔 보낸다 */
function hereOf() {
  const file = path.join(BASE, "here.txt");
  mkdirSync(BASE, { recursive: true });
  if (!existsSync(file)) writeFileSync(file, randomUUID());
  return createHash("sha256").update([readFileSync(file, "utf8"), os.cpus()[0]?.model, Math.round(os.totalmem() / 2 ** 30)].join(" ")).digest("hex").slice(0, 12);
}
/** 서버에 묻는 법 — 열쇠는 이 PC 를 연결할 때 화면에 한 번 보인 것이다 */
export const poster = (/** @type {string} */ site, /** @type {string} */ key, here = hereOf()) => async (/** @type {object} */ body, ms = 45_000) => {
  const res = await fetch(`${site}/api/neander/performance`, { method: "POST", headers: { "content-type": "application/json", "x-neander-judge": key }, body: JSON.stringify({ ...body, here }), signal: AbortSignal.timeout(ms) });
  const out = await res.json().catch(() => undefined);
  if (!res.ok || !out) throw Object.assign(new Error(out?.error ?? `서버가 ${res.status}로 답함`), { status: res.status });
  return out;
};

// ---- 혼자 돌릴 때 ---------------------------------------------------
export const LOG = path.join(BASE, "log.txt");
const LOG_MAX = 1_000_000;
function note(/** @type {string} */ text) {
  const line = `${kst()}  ${text.replace(/\s+/g, " ").slice(0, 500)}\n`;
  process.stdout.write(line);
  try {
    mkdirSync(BASE, { recursive: true });
    if (existsSync(LOG) && statSync(LOG).size > LOG_MAX) renameSync(LOG, `${LOG}.old`);
    appendFileSync(LOG, line);
  } catch { /* 기록하지 못해도 심사는 한다 */ }
}
/** 한 PC 에 하나만 돈다. 이 문은 다시 설치하거나 지울 때 돌던 것을 멈추는 데에도 쓴다. 윈도는 대소문자를 다르게 적어도 같은 폴더라 이름도 같게 한다 */
export const DOOR = process.platform === "win32" ? `\\\\.\\pipe\\neander-judge-${createHash("sha256").update(BASE.toLowerCase()).digest("hex").slice(0, 12)}` : path.join(BASE, "door.sock");
/** 돌고 있는 심사기에 말을 건다 — state 는 세 프로그램의 상태를 묻는다. 돌고 있지 않으면 undefined @returns {Promise<string | undefined>} */
export const knockOn = (/** @type {"stop" | "hello" | "state"} */ word) => new Promise((done) => {
  let said = "";
  const s = net.connect(DOOR).setEncoding("utf8").on("connect", () => s.end(word)).on("data", (d) => (said += d)).on("close", () => done(said || undefined)).on("error", () => done(undefined));
});
async function alone(/** @type {() => void} */ stop, /** @type {() => string} */ words) {
  if (await knockOn("hello")) return false;
  if (process.platform !== "win32" && existsSync(DOOR)) unlinkSync(DOOR);
  return new Promise((done) => {
    net.createServer({ allowHalfOpen: true }, (s) => s.setEncoding("utf8").on("error", () => undefined).on("data", (word) => {
      s.end(String(word) === "state" ? words() : "ok");
      if (String(word) === "stop") stop();
    })).on("error", () => done(false)).listen(DOOR, () => done(true));
  });
}
export const keyIn = (name = "key.txt") => { const f = path.join(BASE, name); return existsSync(f) ? readFileSync(f, "utf8").trim() : ""; };

/** 세 프로그램을 지금 부를 수 있나 — 하나라도 되면 심사에 낄 수 있다 */
export async function check() {
  const rows = await Promise.all(TOOLS.map(async (t) => {
    try {
      const l = await readLimit(t);
      const why = stopBy(l);
      return { ok: !why, text: lineOf(t, { ok: !why, why, until: why && l.until }, why ? "" : ` (한도의 ${Math.round(l.used * 100)}% 씀)`) };
    } catch (e) {
      // 로그인이나 설치처럼 주인이 풀어야 하는 것이 아니면 기다리면 풀린다 — 깔다가 ×만 보고 잘못 깔린 줄 알지 않게
      const { why, message } = /** @type {any} */ (e);
      return { ok: false, text: `  × ${NAME[t]} — ${HALTS.includes(why) ? message : `${String(message).replace(/[.\s]+$/, "")}. 그대로 두시면 심사기가 몇 분 안에 다시 확인합니다`}` };
    }
  }));
  rows.forEach((r) => console.log(r.text));
  return rows.some((r) => r.ok);
}
async function main() {
  if (process.argv[2] === "check") return void (process.exitCode = (await check()) ? 0 : 1);
  const key = keyIn();
  if (!key) return void console.error("이 PC의 열쇠가 없습니다. 성과 관리의 「심사 기록」에서 내 PC를 심사도 돕게 연결하고, 나온 명령을 돌려 주세요.");
  /** @type {ReturnType<typeof serve> | undefined} */
  let me;
  const stop = () => { note("심사기를 멈춤"); void me?.stop(); hush(); setTimeout(() => process.exit(0), 300); };
  if (!(await alone(stop, () => me?.words() || "  세 프로그램을 확인하는 중"))) return;
  process.on("SIGINT", stop).on("SIGTERM", stop);
  process.on("unhandledRejection", (e) => { note(`뜻밖의 오류로 멈춤 — ${/** @type {any} */ (e)?.stack ?? e}`); process.exit(1); });
  note(`심사기를 켬 (판 ${VERSION})`);
  me = serve({ post: poster(keyIn("site.txt") || SITE, key), log: note });
  // 지난번에 못 지운 대화를 치운다. 앞에 돌던 심사기가 띄운 것이 아직 답하고 있을 수 있어 조금 뒤에 한다
  setTimeout(() => void forget().catch(() => undefined), 360_000);
}
/** 바로 부른 것인가 — 사용자 폴더를 다른 드라이브로 옮기고 이어 둔 PC 에서는 적힌 자리와 진짜 자리가 다르다 */
const same = (/** @type {string} */ a, /** @type {string} */ b) => { try { return realpathSync.native(a) === realpathSync.native(b); } catch { return false; } };
if (process.argv[1] && same(process.argv[1], fileURLToPath(import.meta.url))) await main();
