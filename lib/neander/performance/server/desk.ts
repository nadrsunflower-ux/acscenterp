import "server-only";

// ============================================================
//  심사기 창구 — 네 사람의 PC 에서 도는 심사기에게 일을 나눠 주고 답을 받는다
// ------------------------------------------------------------
//  서버에는 AI 를 부르는 키가 없다. 심사 · 감사 · 글 정리가 AI 에게 물을 것이 생기면 물음 하나를 적어 두고(ai.ts),
//  심사기가 몇 초마다 들러 그것을 받아 가서 그 PC 의 구독으로 답을 만들어 돌려준다.
//  심사와 감사를 시작하는 것도 심사기다. 켜진 PC 가 없으면 아무것도 시작하지 않고 줄에서 기다린다.
//
//  심사기가 받는 것은 이름을 가린 글뿐이고, 할 수 있는 것은 들르기 · 답하기 · 심사 시작 · 감사 시작 넷뿐이다.
//  세 사람의 PC 가 켜져 있고 저마다 셋을 부를 수 있으면 세 심사를 하나씩 나눠 맡는다. 이미 하나를 맡은 사람과 그 성과에 적힌 사람의
//  PC 는 다른 사람의 PC 에 잠깐 양보한다. 답 셋이 서로 다른 사람의 PC 에서 나오면, 누가 제 PC 의 답을 바꿔도 점수에 쓰는 가운데 값은
//  거의 움직이지 않는다. 두 사람뿐이면 한 사람이 둘을 맡으므로 그만큼 약하다. 감사 셋도 똑같이 나눈다.
// ============================================================
import { randomBytes } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { FieldPath, FieldValue, type DocumentSnapshot, type Firestore } from "firebase-admin/firestore";
import { AccessError } from "@/lib/neander/server/auth";
import { fitJosa } from "../blind";
import { shortId, type Job, type MonthDoc, type PerfItem } from "../model";
import { AUDITORS, JUDGES } from "../panel";
import { HALTS, LEAST, ON_MS, PC_VERSION, TOOLS, ableOf, haltText, isOn, type Effort, type Halt, type Pc, type Tool, type ToolState } from "../pcs";
import { idOf, kstToday, monthOf, text, type Body } from "./input";
import { LEASE_MS, isBusy } from "./jobs";
import { AUDIT_SCHEMA, AUDIT_SYSTEM, JUDGE_SCHEMA, JUDGE_SYSTEM, RECORD_SCHEMA, RECORD_SYSTEM } from "./prompts";
import { compute, monthsFrom } from "./service";
import { auditDue } from "./state";
import { AUDIT_LEASE_MS, AUDIT_TRIES, asItem, auditLock, bump, change, forgetGate, isHeld, pcsOf, refs, sha256, type Gate, type PcGate, type PcRow } from "./store";

export type AskKind = "judge" | "audit" | "record";
const PAPER: Record<AskKind, { system: string; schema: object }> = {
  judge: { system: JUDGE_SYSTEM, schema: JUDGE_SCHEMA },
  audit: { system: AUDIT_SYSTEM, schema: AUDIT_SCHEMA },
  record: { system: RECORD_SYSTEM, schema: RECORD_SCHEMA },
};
/** 답하지 못한 까닭 — 지금 부를 수 없는 것(한도 · 로그인 · 프로그램 없음 · 돈이 나갈 계정 · 쉬는 중)은 다른 PC 에 넘기고, 늦음 · 읽을 수 없음은 다시 부른다 */
type Bad = Halt | "late" | "bad";

/** 물음 하나 */
export interface AskDoc {
  kind: AskKind;
  tool: Tool;
  model: string;
  effort: Effort;
  /** 화면에 적을 이름 (「심사 2」) */
  who: string;
  /** 이름을 가린 글 — 한 달 치 감사 글은 길어서 눌러 담는다 */
  user: Buffer;
  /** 한 심사의 한 차례 — 같은 방의 물음은 되도록 서로 다른 사람의 PC 로 보낸다 */
  room?: string;
  /** 이 성과에 적힌 사람 */
  about?: string[];
  /** 이 사람의 PC 만 답할 수 있다 */
  only?: string;
  at: number;
  until: number;
  /** 맡은 PC */
  by?: string;
  /** 같은 방의 다른 물음을 이미 맡았던 사람 — 다시 물을 때도 이어진다 */
  sat?: string[];
  /** 맡았다가 답하지 못한 PC */
  tried?: string[];
  answer?: string;
  /** 답한 모델이 스스로 밝힌 이름 */
  said?: string;
  ms?: number;
  error?: { why: Bad };
}
export type Ask = AskDoc & { id: string };
const askOf = (d: DocumentSnapshot): Ask => ({ ...(d.data() as AskDoc), id: d.id });

/** 다른 사람의 PC 에 양보하는 시간 — 쉬던 심사기가 한 번은 들를 만큼 */
export const YIELD_MS = 35_000;
/** 한 사람이 한 심사의 답을 둘 맡는 것을 가장 피하고(가운데 값을 혼자 움직일 수 있다), 그다음으로 그 성과에 적힌 사람이 맡는 것을 피한다 */
const SAT = 2;
/** 같은 방의 다른 물음을 맡은 사람 — 적혀 있는 사람과, 지금 그 물음을 쥐고 있는 PC 의 주인 */
const satIn = (a: Ask, asks: Ask[], pcs: Pc[]) => [...(a.sat ?? []), ...asks.flatMap((x) => (a.room && x.room === a.room && x.id !== a.id && x.by ? pcs.filter((p) => p.id === x.by).map((p) => p.who) : []))];
/**
 * 이 PC 가 지금 맡을 물음 — 오래 기다린 것부터. left 는 지금은 못 맡지만 곧 맡을 수 있는 것이 남았다는 뜻이다.
 * have 는 이 PC 가 지금 답하고 있는 물음. 맡긴 것으로 적혔는데 여기에 없으면 건네다 잃어버린 것이라 다시 준다.
 */
export function pick(asks: Ask[], me: Pc, pcs: Pc[], room: Partial<Record<Tool, number>>, have: string[] = [], now = Date.now()): { mine: Ask[]; left: boolean } {
  const free = { ...room };
  const mine: Ask[] = [];
  let left = false;
  for (const a of [...asks].sort((x, y) => x.at - y.at)) {
    if ((a.by && a.by !== me.id) || have.includes(a.id) || a.answer !== undefined || a.error || a.until <= now || (a.only && a.only !== me.who)) continue;
    if (a.tried?.includes(me.id) || !me.tools[a.tool]?.ok) continue;
    const sat = [...satIn(a, asks, pcs), ...(mine.some((x) => !!x.room && x.room === a.room) ? [me.who] : [])];
    const load = (who: string) => (sat.includes(who) ? SAT : 0) + (a.about?.includes(who) ? 1 : 0);
    const better = a.by !== me.id && ableOf(pcs, a.tool).some((p) => p.who !== me.who && !a.tried?.includes(p.id) && load(p.who) < load(me.who));
    if ((better && now - a.at < YIELD_MS) || (free[a.tool] ?? 0) <= 0) {
      left = true;
      continue;
    }
    free[a.tool]!--;
    mine.push(a);
  }
  return { mine, left };
}

export type Fate = { then: "wait" | "release" } | { then: "out" | "bad"; text: string };
const BAD_TEXT: Record<"late" | "bad", string> = { late: "정해진 시간 안에 답하지 못했습니다.", bad: "읽을 수 없는 답을 보냈습니다." };
/** 답을 기다리는 물음을 어떻게 할까 — 기다린다 · 다른 PC 에 내놓는다 · 부를 수 있는 PC 가 없다 · 답이 잘못됐다 */
export function fateOf(a: AskDoc, pcs: Pc[], now = Date.now()): Fate {
  const why = a.error?.why;
  if (why === "late" || why === "bad") return { then: "bad", text: `${a.who}: ${BAD_TEXT[why]}` };
  if (a.by && !why && pcs.some((p) => p.id === a.by && isOn(p))) return { then: "wait" };
  const own = a.only ? pcs.filter((p) => p.who === a.only) : pcs;
  // 맡았다가 꺼진 PC 는 다시 켜졌을 때 이어받을 수 있다. 답하지 못한다고 한 PC 는 빼고 본다
  if (ableOf(own, a.tool).some((p) => !a.tried?.includes(p.id))) return { then: a.by ? "release" : "wait" };
  return { then: "out", text: `${a.who}: ${haltText(own, a.tool, now)}` };
}

/** 잠깐 쉬었다 부를 심사가 있으면 감사는 그것까지 끝난 뒤에 한다 */
const SOON_MS = 300_000;
export interface Next {
  start: { id: string; month: string }[];
  /** 아직 심사가 남아 감사할 때가 아닌 달 */
  busy: Set<string>;
  /** 다시 들여다볼 때 */
  wake?: number;
}
/** 지금 시작할 심사 — 줄에 먼저 선 것부터. on 은 지금 부를 수 있는 심사 */
export function nextUp(items: Pick<PerfItem, "id" | "no" | "void" | "jobs">[], open: (month: string) => boolean, on: string[], now = Date.now()): Next {
  const ready: { id: string; no: number; month: string; at: number }[] = [];
  const busy = new Set<string>();
  let wake = Infinity;
  const look = (i: (typeof items)[number], month: string, j: Job) => {
    if (i.void || !open(month) || j.step === "failed") return;
    // 답하지 못한 심사가 돌아오기를 기다리는 것 — 점수는 이미 있으므로 감사도 확정도 막지 않는다
    if (j.need && !j.need.some((k) => on.includes(k))) return;
    if (isBusy(j, now)) {
      busy.add(month);
      wake = Math.min(wake, j.updatedAt + LEASE_MS);
      return;
    }
    const due = j.step === "queued" ? j.until ?? 0 : 0;
    if (due > now) {
      if (due < now + SOON_MS) busy.add(month);
      wake = Math.min(wake, due);
      return;
    }
    busy.add(month);
    if (j.need || on.length >= LEAST) ready.push({ id: i.id, no: i.no, month, at: j.startedAt });
  };
  items.forEach((i) => Object.entries(i.jobs ?? {}).forEach(([month, j]) => look(i, month, j)));
  ready.sort((a, b) => a.at - b.at || a.no - b.no);
  return { start: ready.map(({ id, month }) => ({ id, month })), busy, ...(Number.isFinite(wake) ? { wake } : {}) };
}

// ---- 심사기가 하는 일 ------------------------------------------------
/** 심사기가 보내는 것 */
export interface VisitIn {
  v?: unknown;
  /** 심사기가 PC 마다 하나씩 만들어 보내는 표시 */
  here?: unknown;
  /** 프로그램마다의 상태 — 소식을 전할 때만 온다 */
  tools?: unknown;
  /** 프로그램마다 더 맡을 수 있는 수 · 더 시작할 수 있는 심사 수 */
  room?: unknown;
  free?: unknown;
  /** 지난번에 본 번호들. 그대로면 더 읽지 않는다 — 다시 봐 달라고 할 때는 -1 을 보낸다 */
  rev?: unknown;
  knock?: unknown;
  /** 지금 답하고 있는 물음 */
  have?: unknown;
}
export interface Work extends Pick<AskDoc, "kind" | "tool" | "model" | "effort"> {
  id: string;
  user: string;
  system: string;
  schema: object;
  /** 이만큼 안에 답해야 한다 */
  ms: number;
}
export interface VisitOut {
  rev: number;
  knock: number;
  asks: Work[];
  start: { id: string; month: string }[];
  audit?: string;
  /** 지금은 못 맡은 것이 남았다 — 다음에 번호가 그대로여도 다시 물어 달라 */
  more: boolean;
  /** 이만큼 뒤에 다시 들여다봐 달라 */
  wake?: number;
  /** 심사기의 판이 다르다 */
  old?: true;
  /** 같은 열쇠를 다른 PC 가 쓰고 있다 */
  twin?: true;
}
const count = (v: unknown, max: number) => Math.min(max, Math.max(0, Math.floor(Number(v) || 0)));
const row = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
/** 구독의 한도는 길어도 한 달이면 풀린다 — 그보다 먼 때를 적어 보내면 여기까지로 자른다 */
const UNTIL_MAX_MS = 40 * 86_400_000;
/** 심사기가 보낸 상태에서 아는 칸만 남긴다 */
export const toolsOf = (v: unknown): Partial<Record<Tool, ToolState>> => Object.fromEntries(TOOLS.flatMap((t) => {
  const s = row(row(v)[t]);
  if (typeof s.ok !== "boolean") return [];
  const why = HALTS.find((h) => h === s.why) ?? "none";
  return [[t, s.ok ? { ok: true } : { ok: false, why, ...(Number(s.until) > 0 ? { until: Math.min(Number(s.until), Date.now() + UNTIL_MAX_MS) } : {}) }]];
}));
type News = Pick<VisitIn, "v" | "tools" | "here">;
const newsOf = (b: News) => ({ at: Date.now(), v: count(b.v, 1e6), tools: toolsOf(b.tools), here: String(b.here ?? "").slice(0, 20) });
/** 이 PC 의 칸을 통째로 갈아 끼운다 — 앞서 적힌 「한도가 참」 이 남지 않게 */
const heard = (db: Firestore, pc: PcRow, news: ReturnType<typeof newsOf>) => refs(db).live.set({ pcs: { [pc.id]: news } }, { mergeFields: [new FieldPath("pcs", pc.id)] });
/**
 * 같은 열쇠를 다른 PC 가 지금 쓰고 있나 (was 는 그 열쇠의 PC 가 마지막으로 보낸 소식). 설치 명령을 두 대에 붙여 넣으면 이렇게 된다.
 * 둘에 일을 주면 같은 물음을 두 번 부르고, 한쪽이 「이 PC 에 없음」 이라고 하면 다른 쪽이 만들던 답까지 버린다. 먼저 켜진 쪽에만 준다.
 */
export const isTaken = (was: { at?: unknown; here?: unknown } | undefined, here: unknown, now = Date.now()) => !!was?.here && !!here && was.here !== here && now - Number(was.at ?? 0) < ON_MS;

/**
 * 물음 하나를 맡는다. 같은 방의 물음을 다시 읽고 정하므로, 들르기를 한꺼번에 여럿 보내도 한 사람이 셋을 도맡지 못한다.
 * 방금 뺀 PC 는, 명단을 기억해 둔 서버가 아직 알아보더라도 맡지 못한다. left 는 지금은 양보하고 다음에 다시 보라는 뜻이다.
 */
async function claim(db: Firestore, a: Ask, me: Pc, pcs: Pc[]): Promise<{ got: boolean; left: boolean }> {
  const r = refs(db);
  return db.runTransaction(async (tx) => {
    const [room, known] = await Promise.all([a.room ? tx.get(r.asks.where("room", "==", a.room)).then((s) => s.docs.map(askOf)) : tx.get(r.asks.doc(a.id)).then((d) => (d.exists ? [askOf(d)] : [])), tx.get(r.pcs)]);
    const kin = room.filter((x) => x.id !== a.id);
    const { mine, left } = known.data()?.[me.id] ? pick(room, me, pcs, { [a.tool]: 1 }, kin.map((x) => x.id)) : { mine: [], left: false };
    if (!mine.length) return { got: false, left };
    tx.update(r.asks.doc(a.id), { by: me.id });
    kin.forEach((x) => tx.update(r.asks.doc(x.id), { sat: FieldValue.arrayUnion(me.who) }));
    return { got: true, left: false };
  });
}
async function whatNext(db: Firestore, gate: Gate, pcs: Pc[], now: number): Promise<Pick<VisitOut, "start" | "audit"> & { wake?: number }> {
  const r = refs(db);
  const [rows, papers] = await Promise.all([r.items.get(), r.months.get()]);
  const docs = new Map(papers.docs.map((d) => [d.id, d.data() as MonthDoc]));
  const closed = [...docs].filter(([, d]) => d.status === "closed").map(([m]) => m).sort().pop() ?? "";
  const open = (m: string) => m > closed;
  const on = JUDGES.filter((j) => ableOf(pcs, j.tool).length).map((j) => j.key);
  const next = nextUp(rows.docs.map((d) => asItem(d.id, d.data())), open, on, now);
  if (next.start.length || AUDITORS.filter((a) => ableOf(pcs, a.tool).length).length < LEAST) return next;
  let { wake } = next;
  for (const month of monthsFrom(gate.settings.startMonth, kstToday()).filter((m) => open(m) && !next.busy.has(m))) {
    const lock = (await auditLock(db, month).get()).data();
    if (Number(lock?.tries ?? 0) >= AUDIT_TRIES) continue;
    // 감사하던 서버가 끊겨도 자리가 풀리는 때에 다시 본다
    const rest = isHeld(lock) ? Number(lock!.at) + AUDIT_LEASE_MS : Number(lock?.rest ?? 0);
    if (rest > now) {
      wake = Math.min(wake ?? Infinity, rest);
      continue;
    }
    const c = await compute(db, gate, month);
    if (auditDue(c.items, c.doc, month)) return { start: [], audit: month, wake };
  }
  return { start: [], wake };
}

/** 심사기가 들렀다 — 소식을 적고, 맡을 물음과 시작할 심사를 준다. 바뀐 것이 없으면 문서 둘만 읽고 끝난다 */
export async function visit(db: Firestore, { pc, gate, rows }: PcGate, b: VisitIn): Promise<VisitOut> {
  const r = refs(db);
  const now = Date.now();
  const [head, told] = (await db.getAll(r.head, r.live)).map((d) => d.data());
  const out: VisitOut = { rev: Number(head?.rev ?? 0), knock: Number(told?.knock ?? 0), asks: [], start: [], more: false };
  if (isTaken(told?.pcs?.[pc.id], b.here, now)) return { ...out, twin: true };
  const news = b.tools ? newsOf(b) : undefined;
  if (news) await heard(db, pc, news);
  const live = news ? { ...told, pcs: { ...told?.pcs, [pc.id]: news } } : told;
  if (b.v !== PC_VERSION) return { ...out, old: true };
  const pcs = pcsOf(rows, live);
  const me = pcs.find((p) => p.id === pc.id);
  if (!me) return out;

  if (b.knock !== out.knock) {
    const all = (await r.asks.get()).docs.map(askOf);
    // 기다리던 서버가 끊겨 주인이 없어진 물음을 치운다
    await Promise.all(all.filter((a) => a.until + 60_000 < now).map((a) => r.asks.doc(a.id).delete().catch(() => undefined)));
    const room = row(b.room);
    const got = pick(all, me, pcs, Object.fromEntries(TOOLS.map((t) => [t, count(room[t], 9)])), Array.isArray(b.have) ? b.have.map(String) : [], now);
    out.more = got.left;
    for (const a of got.mine) {
      const { got: took, left } = await claim(db, a, me, pcs);
      if (left) out.more = true;
      if (!took) continue;
      out.asks.push({ id: a.id, kind: a.kind, tool: a.tool, model: a.model, effort: a.effort, user: gunzipSync(a.user).toString("utf8"), ...PAPER[a.kind], ms: Math.max(1_000, a.until - now - 4_000) });
    }
  }
  const free = count(b.free, 9);
  if (free > 0 && b.rev !== out.rev) {
    const next = await whatNext(db, gate, pcs, now);
    out.start = next.start.slice(0, free);
    if (next.audit) out.audit = next.audit;
    if (next.wake) out.wake = Math.max(1_000, next.wake - now);
  }
  return out;
}

/** 답 하나의 글자 수 — 이보다 길면 잘못된 답이다 */
const ANSWER_MAX = 200_000;
/**
 * 심사기가 답을 가져왔다. 그 사이 다른 PC 에 넘어갔거나 기다리던 쪽이 떠났으면 받지 않는다.
 * 답하지 못했으면 이 PC 의 상태를 먼저 적는다. 그래야 줄로 돌아간 심사를 부를 수 없는 채로 곧바로 다시 시작하지 않는다.
 */
export async function answer(db: Firestore, { pc }: PcGate, b: News & { id?: unknown; json?: unknown; model?: unknown; ms?: unknown; why?: unknown }): Promise<{ ok: boolean }> {
  const r = refs(db);
  if (b.tools && !isTaken((await r.live.get()).data()?.pcs?.[pc.id], b.here)) await heard(db, pc, newsOf(b));
  const ref = r.asks.doc(idOf(b.id, "물음"));
  const said = b.why === undefined ? JSON.stringify(b.json ?? null) : "";
  const why = b.why === undefined && said.length <= ANSWER_MAX && said !== "null" ? undefined : ([...HALTS, "late"] as Bad[]).find((w) => w === b.why) ?? "bad";
  return db.runTransaction(async (tx) => {
    const [ask, known] = (await tx.getAll(ref, r.pcs)).map((d) => d.data());
    const cur = ask as AskDoc | undefined;
    if (!cur || !known?.[pc.id] || cur.by !== pc.id || cur.answer !== undefined) return { ok: false };
    tx.update(ref, why ? { error: { why }, tried: FieldValue.arrayUnion(pc.id) } : { answer: said, said: String(b.model ?? "").slice(0, 80), ms: count(b.ms, 3_600_000) });
    return { ok: true };
  });
}

// ---- 사람이 하는 일 -------------------------------------------------
/** 한 사람이 더해 둘 수 있는 PC */
const PCS_EACH = 5;
const secretOf = () => randomBytes(24).toString("base64url");
type PcRows = Record<string, Omit<PcRow, "id">>;
export function deskOf(db: Firestore, gate: Gate) {
  const r = refs(db);
  const me = gate.me;
  const month = kstToday().slice(0, 7);
  return {
    /**
     * 내 PC 를 연결한다 — 그 PC 의 클로드 코드로 성과를 올리고, judge 를 끄지 않았으면 심사도 돕는다.
     * 열쇠는 이때 한 번만 보여 주고 서버에는 지문만 남긴다. 모양은 「PC 번호.심사기의 비밀.클로드 코드의 비밀」 이고, 쓰지 않는 쪽은 비어 있다.
     */
    async "pc.add"(b: Body) {
      const label = text(b.label, 30, "PC 이름") || "내 PC";
      const id = shortId();
      const [judge, up] = [b.judge === false ? "" : secretOf(), secretOf()];
      await change(db, me, async ({ tx, log }) => {
        const rows = ((await tx.get(r.pcs)).data() ?? {}) as PcRows;
        if (Object.values(rows).filter((p) => p.who === me.id).length >= PCS_EACH) throw new Error(`PC는 한 사람이 ${PCS_EACH}대까지 연결할 수 있습니다. 쓰지 않는 PC를 먼저 빼 주세요.`);
        tx.set(r.pcs, { ...rows, [id]: { who: me.id, label, ...(judge ? { hash: sha256(judge) } : {}), up: sha256(up), made: Date.now() } });
        log({ kind: "pc", month, text: `「${label}」${fitJosa(label, "를")} 연결함 — 클로드 코드로 성과 올리기${judge ? " · 심사 돕기" : ""}` });
      });
      forgetGate();
      return { key: `${id}.${judge}.${up}` };
    },
    /** 이미 있는 내 PC 의 클로드 코드를 다시 연결한다 — 앞서 준 열쇠는 그 순간부터 쓸 수 없다. 심사기의 열쇠는 그대로 둔다. judge 를 켜면 그것도 새로 준다 — 심사를 돕지 않던 PC 와, 심사기를 깔기 전에 앞의 한 줄을 잃어버린 PC */
    async "pc.link"(b: Body) {
      const id = idOf(b.id, "PC");
      const up = secretOf();
      let judge = "";
      await change(db, me, async ({ tx, log }) => {
        const rows = ((await tx.get(r.pcs)).data() ?? {}) as PcRows;
        const pc = rows[id];
        if (!pc) throw new Error("이미 뺀 PC입니다.");
        if (pc.who !== me.id) throw new AccessError(403, "본인의 PC만 연결할 수 있습니다.");
        judge = b.judge === true ? secretOf() : "";
        tx.set(r.pcs, { ...rows, [id]: { ...pc, up: sha256(up), ...(judge ? { hash: sha256(judge) } : {}) } });
        // 새 열쇠로 들르기 전까지는 연결된 것으로 보이지 않게
        tx.set(r.live, { used: { [id]: FieldValue.delete() } }, { merge: true });
        log({ kind: "pc", month, text: `「${pc.label}」의 클로드 코드를 다시 연결함${judge ? " · 심사 돕기" : ""}` });
      });
      forgetGate();
      return { key: `${id}.${judge}.${up}` };
    },
    /** PC 를 뺀다 — 네 사람 누구나 뺄 수 있고, 누가 뺐는지 기록에 남는다 */
    async "pc.remove"(b: Body) {
      const id = idOf(b.id, "PC");
      await change(db, me, async ({ tx, log }) => {
        const { [id]: gone, ...rest } = ((await tx.get(r.pcs)).data() ?? {}) as PcRows;
        if (!gone) throw new Error("이미 뺀 PC입니다.");
        tx.set(r.pcs, rest);
        tx.set(r.live, { pcs: { [id]: FieldValue.delete() }, used: { [id]: FieldValue.delete() } }, { merge: true });
        log({ kind: "pc", month, text: `연결한 PC에서 ${gate.execs.find((e) => e.id === gone.who)?.name ?? "?"}의 「${gone.label}」${fitJosa(gone.label, "를")} 뺌` });
      });
      forgetGate();
      return {};
    },
    /** 감사가 잇달아 실패해 멈췄을 때 다시 부른다 */
    async "audit.queue"(b: Body) {
      await auditLock(db, monthOf(b.month, gate.settings.startMonth)).set({ tries: 0, rest: 0, error: FieldValue.delete() }, { merge: true });
      await bump(db);
      return {};
    },
  };
}
