import "server-only";

// ============================================================
//  성과 관리 저장소 — 모든 바뀜은 한 트랜잭션 안에서 기록 사슬과 함께 쓴다
// ============================================================
import { createHash, timingSafeEqual } from "node:crypto";
import { FieldValue, type DocumentReference, type Firestore, type Transaction } from "firebase-admin/firestore";
import { NEANDER_COL } from "@/lib/neander/collections";
import { AccessError, requireMember } from "@/lib/neander/server/auth";
import { fitJosa } from "../blind";
import { GENESIS, chainInput } from "../chain";
import type { Exec, LogRow, MonthDoc, PerfItem, PerfLink } from "../model";
import { OLD_ON_MS, ON_MS, PC_VERSION, type Pc } from "../pcs";
import { BIZ, EXEC_COLORS, POOL_WON, type Biz } from "../rules";

export const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
/** Firestore 는 undefined 를 받지 않는다 */
export const clean = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export interface PerfSettings {
  execs: string[];
  /**
   * 임원이 로그인하는 메일 (팀원 문서 id → 메일). 이 문서는 서버만 쓴다 — 브라우저가 고칠 수 있는 명단으로
   * 사람을 가리면, 다른 팀원이 자기 메일을 임원에게 이어 놓고 임원 행세를 할 수 있다.
   */
  logins?: Record<string, string[]>;
  /**
   * 임원의 본명 (팀원 문서 id → 이름). 팀원 화면의 이름은 다른 팀원도 바꿀 수 있어서, 기록에 남길 이름과
   * 심사에 보낼 때 가릴 이름은 여기에서 읽는다. 비어 있으면 팀원 문서의 이름을 쓴다.
   */
  names?: Record<string, string>;
  /** 이름 말고도 사람이 드러나는 표기 (영문 아이디) — 심사에 보낼 때 가린다 */
  aliases?: Record<string, string[]>;
  /** 채점하지 않는 직원 이름 — 심사 AI 에 보낼 때 가린다 */
  staff?: string[];
  startMonth: string;
  /** 아직 네 사람에게 열지 않았을 때 먼저 보는 사람. 비어 있으면 모두 열린다 */
  preview?: string[];
}
export const refs = (db: Firestore) => ({
  items: db.collection(NEANDER_COL.perfItems),
  links: db.collection(NEANDER_COL.perfLinks),
  months: db.collection(NEANDER_COL.perfMonths),
  judgements: db.collection(NEANDER_COL.perfJudgements),
  log: db.collection(NEANDER_COL.perfLog),
  asks: db.collection(NEANDER_COL.perfAsks),
  drafts: db.collection(NEANDER_COL.perfDrafts),
  meta: db.collection(NEANDER_COL.perfMeta),
  head: db.collection(NEANDER_COL.perfMeta).doc("head"),
  /** 자주 바뀌고 기록에 남기지 않는 것 — 심사 진행(jobs) · PC 의 소식(pcs) · 클로드 코드를 마지막으로 쓴 때(used) · 새 물음이 왔다는 번호(knock) */
  live: db.collection(NEANDER_COL.perfMeta).doc("live"),
  pcs: db.collection(NEANDER_COL.perfMeta).doc("pcs"),
  settings: db.collection(NEANDER_COL.perfMeta).doc("settings"),
});

export interface Actor {
  /** 팀원 문서 id */
  id: string;
  name: string;
  email: string;
  /** 화면이 아니라 클로드 코드로 한 것 — 기록에 함께 남는다 */
  via?: "cc";
}
export interface Gate {
  me: Actor;
  settings: PerfSettings;
  execs: Exec[];
}

/** 임원이 연결한 PC 하나 — 열쇠는 지문만 둔다. 심사기의 열쇠로는 사람의 일을 하나도 할 수 없고, 클로드 코드의 열쇠로는 심사에 답할 수 없다 */
export interface PcRow {
  id: string;
  who: string;
  label: string;
  /** 심사기의 열쇠 — 심사를 돕지 않는 PC 에는 없다 */
  hash?: string;
  /** 이 PC 의 클로드 코드가 성과를 올릴 때 쓰는 열쇠 */
  up?: string;
  made: number;
}
/** 연결해 둔 PC 에 마지막 소식을 붙인다 */
export const pcsOf = (rows: PcRow[], live?: FirebaseFirestore.DocumentData): Pc[] => rows.map(({ id, who, label, made, hash, up }) => {
  const now = live?.pcs?.[id];
  const at = Number(now?.at ?? 0);
  const v = Number(now?.v ?? 0);
  return { id, who, label, made, judge: !!hash, linked: !!up, used: Number(live?.used?.[id] ?? 0), at, on: Date.now() - at < (v === PC_VERSION ? ON_MS : OLD_ON_MS), v, tools: now?.tools ?? {} };
});
/** live 를 이미 읽었으면 그것으로 */
export const pcsNow = async (db: Firestore, live?: FirebaseFirestore.DocumentData) => pcsOf((await roster(db)).pcs, live ?? (await refs(db).live.get()).data());

/** 화면과 심사기가 몇 초마다 물으므로 명단은 잠깐 기억해 둔다 */
const REMEMBER_MS = 20_000;
let known: { at: number; settings?: PerfSettings; execs: Exec[]; pcs: PcRow[] } | null = null;
export const forgetGate = () => void (known = null);
export async function roster(db: Firestore, ms = REMEMBER_MS) {
  if (known && Date.now() - known.at < ms) return known;
  const [told_, kept] = (await db.getAll(refs(db).settings, refs(db).pcs)).map((d) => d.data());
  const settings = told_ as PerfSettings | undefined;
  const pcs = Object.entries((kept ?? {}) as Record<string, Omit<PcRow, "id">>).map(([id, p]) => ({ id, ...p })).sort((a, b) => a.made - b.made);
  if (!settings?.execs?.length) return (known = { at: Date.now(), settings, execs: [], pcs });
  const rows = await db.getAll(...settings.execs.map((e) => db.collection(NEANDER_COL.members).doc(e)));
  const told = new Map(rows.map((d) => [d.id, String(d.data()?.name ?? "").trim()]));
  const execs = settings.execs.map((id, i) => ({ id, name: settings.names?.[id] || told.get(id) || "이름 없음", color: EXEC_COLORS[i % EXEC_COLORS.length] }));
  // 팀원 화면에 다른 이름이 적혀 있으면 그것도 함께 가린다
  const aliases = Object.fromEntries(execs.map((e) => [e.id, [...new Set([...(settings.aliases?.[e.id] ?? []), told.get(e.id)!])].filter((a) => a && a !== e.name)]));
  return (known = { at: Date.now(), settings: { ...settings, aliases }, execs, pcs });
}

/** 이 메일로 로그인한 임원 */
export const execOfEmail = (s: PerfSettings, email: string) => s.execs.find((e) => (s.logins?.[e] ?? []).some((x) => x.toLowerCase() === email.toLowerCase()));
/** 구글이 확인한 메일인가 — requireMember 가 서명을 확인한 바로 그 토큰에서 읽는다 */
export function verifiedEmail(req: Pick<Request, "headers">): boolean {
  try {
    const body = req.headers.get("authorization")!.split(".")[1];
    return JSON.parse(Buffer.from(body, "base64url").toString("utf8")).email_verified === true;
  } catch {
    return false;
  }
}
/** 임원 네 사람만 — 명단과 로그인 메일은 코드가 아니라 서버만 쓰는 설정 문서에 있다 */
export async function requireExec(req: Request, db: Firestore): Promise<Gate> {
  const user = await requireMember(req);
  const early = ({ settings: s }: { settings?: PerfSettings }) => !!s?.preview?.length && !s.preview.includes(execOfEmail(s, user.email) ?? "");
  let now = await roster(db);
  // 방금 네 사람에게 열었으면 이 서버가 기억하는 명단은 아직 옛것일 수 있다. 돌려보낸 화면은 저절로 다시 묻지 않으므로, 돌려보내기 전에 새로 읽는다
  if (early(now)) now = await roster(db, 0);
  const { settings, execs } = now;
  if (!settings?.execs?.length || !settings.logins) throw new AccessError(503, "성과 관리의 임원 명단이 아직 설정되지 않았습니다.");
  if (!verifiedEmail(req)) throw new AccessError(403, "확인된 메일로 로그인해야 성과 관리를 볼 수 있습니다.");
  const id = execOfEmail(settings, user.email);
  if (!id) throw new AccessError(403, "성과 관리는 임원 네 사람만 볼 수 있습니다.");
  if (early(now)) throw new AccessError(403, "성과 관리를 준비하고 있습니다. 준비가 끝나면 네 사람 모두에게 열립니다.");
  return { me: { id, name: execs.find((e) => e.id === id)!.name, email: user.email }, settings, execs };
}

/** 저장해 둔 지문의 열쇠가 맞나 */
const fits = (hash: string | undefined, secret: string | undefined) => !!hash && !!secret && timingSafeEqual(Buffer.from(hash), Buffer.from(sha256(secret)));
/** 심사기가 제 열쇠를 보이는 자리 — 「PC 번호.비밀」 */
export const PC_HEADER = "x-neander-judge";
/** 심사기는 쉴 때도 하루에 몇천 번 들르므로 명단을 더 오래 기억해 둔다. 모르는 PC 가 오면 방금 연결한 것인지 다시 읽어 본다 */
const PC_REMEMBER_MS = 300_000;
const PC_AGAIN_MS = 5_000;
export interface PcGate {
  pc: PcRow;
  /** 심사기가 심사와 감사를 시작할 때 쓰는 자리 — 어느 임원의 것도 아니다 */
  gate: Gate;
  rows: PcRow[];
}
/** 임원이 화면에서 연결한 PC 만 — 이름을 가린 물음을 받고 답하는 일만 할 수 있다 */
export async function requirePc(req: Pick<Request, "headers">, db: Firestore): Promise<PcGate> {
  const [id, secret] = (req.headers.get(PC_HEADER) ?? "").split(".");
  const old = await roster(db, PC_REMEMBER_MS);
  // 심사를 돕지 않던 PC 에 방금 열쇠를 더했을 수 있어, 기억하는 명단으로 맞지 않으면 다시 읽어 본다
  const { settings, execs, pcs } = old.pcs.some((p) => p.id === id && fits(p.hash, secret)) ? old : await roster(db, PC_AGAIN_MS);
  const pc = pcs.find((p) => p.id === id);
  if (!settings?.execs?.length || !pc || !fits(pc.hash, secret)) throw new AccessError(401, "연결해 둔 PC가 아닙니다. 성과 관리의 「심사 기록」에서 이 PC를 다시 연결해 주세요.");
  if (!settings.execs.includes(pc.who) || (settings.preview?.length && !settings.preview.includes(pc.who))) throw new AccessError(403, "이 PC로는 아직 심사할 수 없습니다.");
  return { pc, gate: { me: { ...JUDGE_AI, email: "" }, settings, execs }, rows: pcs };
}

/** 설치 명령이 열쇠만 확인할 때 붙인다 — 아직 클로드 코드에 연결하기 전이라, 화면에 「연결됨」으로 보이지 않게 쓴 때를 적지 않는다 */
const CHECK_HEADER = "x-neander-check";
/** 마지막으로 썼다고 적어 두는 간격 */
const USED_MS = 300_000;
/** 열쇠의 지문 → 적은 때. 다시 연결하면 지문이 바뀌므로 새 열쇠를 처음 쓴 것을 바로 적는다 */
const usedAt = new Map<string, number>();
/**
 * 임원의 PC 에 있는 클로드 코드 — 그 임원의 이름으로 올리고 고친다. 열쇠를 빼앗긴 PC 가 잠깐이라도 더 쓰지 못하게 명단을 늘 새로 읽는다.
 * 결과 동의 · 확정 · 조정안 · PC 연결과 빼기는 이 길에 없다(mcp/tools.ts). 그것은 사람이 화면에서 한다.
 */
export async function requireUploader(req: Pick<Request, "headers">, db: Firestore): Promise<Gate> {
  const [id, secret] = (/^Bearer\s+(\S+)$/i.exec(req.headers.get("authorization") ?? "")?.[1] ?? "").split(".");
  const { settings, execs, pcs } = await roster(db, 0);
  const pc = pcs.find((p) => p.id === id);
  if (!settings?.execs?.length || !pc || !fits(pc.up, secret) || !settings.execs.includes(pc.who)) throw new AccessError(401, "이 PC는 성과 관리에 연결돼 있지 않습니다. ERP 「성과 관리 → 심사 기록」의 「연결한 PC」에서 이 PC의 「다시 연결」을 누르고(목록에 없으면 「내 PC 연결」), 새로 나온 한 줄을 이 PC에서 돌린 뒤 클로드 코드를 다시 열어 주세요.");
  if (settings.preview?.length && !settings.preview.includes(pc.who)) throw new AccessError(403, "성과 관리를 준비하고 있습니다. 준비가 끝나면 네 사람 모두에게 열립니다.");
  const now = Date.now();
  if (!req.headers.get(CHECK_HEADER) && now - (usedAt.get(pc.up!) ?? 0) > USED_MS) {
    usedAt.set(pc.up!, now);
    await refs(db).live.set({ used: { [id]: now } }, { merge: true });
  }
  return { me: { id: pc.who, name: execs.find((e) => e.id === pc.who)!.name, email: "", via: "cc" }, settings, execs };
}

// ---- 읽기 ------------------------------------------------------
export const asItem = (id: string, d: FirebaseFirestore.DocumentData) => ({ id, ...d }) as PerfItem;
export async function readAll(db: Firestore): Promise<{ items: PerfItem[]; links: PerfLink[]; months: MonthDoc[] }> {
  const r = refs(db);
  const [i, l, m] = await Promise.all([r.items.get(), r.links.get(), r.months.get()]);
  return {
    items: i.docs.map((d) => asItem(d.id, d.data())).sort((a, b) => a.no - b.no),
    links: l.docs.map((d) => ({ id: d.id, ...d.data() }) as PerfLink),
    months: m.docs.map((d) => ({ ...emptyMonth(d.id), ...d.data(), month: d.id }) as MonthDoc),
  };
}
/** 감사 하나가 잡고 있는 시간 — 서버가 도중에 끊겨도 이만큼 지나면 다시 할 수 있다 */
export const AUDIT_LEASE_MS = 295_000;
/** 감사가 잇달아 실패하면 저절로 부르는 것은 이만큼에서 멈추고 사람에게 맡긴다 */
export const AUDIT_TRIES = 2;
/** 감사 자리 — at 은 시작한 때(끝나면 0), tries · error 는 잇달아 실패한 횟수와 까닭, rest 는 다시 부를 때 */
export const auditLock = (db: Firestore, month: string) => refs(db).meta.doc(`audit-${month}`);
export const isHeld = (lock?: FirebaseFirestore.DocumentData) => Date.now() - Number(lock?.at ?? 0) < AUDIT_LEASE_MS;
export const emptyMonth = (month: string): MonthDoc => ({ month, status: "open", pools: Object.fromEntries(BIZ.map((b) => [b, POOL_WON])) as Record<Biz, number>, consents: {}, flags: [] });

// ---- 쓰기 ------------------------------------------------------
export interface Head {
  seq: number;
  hash: string;
  /** 화면이 「바뀌었나」 만 물을 때 보는 번호 — 심사 진행처럼 기록에 남기지 않는 바뀜도 올린다 */
  rev: number;
  no: number;
}
export type NewRow = Pick<LogRow, "kind" | "month" | "text"> & { itemId?: string; data?: Record<string, unknown> };
export interface Tx {
  tx: Transaction;
  head: Head;
  /** 기록 한 줄 — 트랜잭션이 끝날 때 사슬에 이어 붙는다 */
  log(row: NewRow): void;
  nextNo(): number;
}

export const JUDGE_AI = { id: "ai:judge", name: "심사 AI" };
export const AUDIT_AI = { id: "ai:audit", name: "감사 AI" };
/** 바꾸기 한 번. fn 안에서 먼저 읽고 나중에 쓴다(Firestore 규칙). 기록과 번호 올리기는 여기서 한다 */
export async function change<T>(db: Firestore, actor: Pick<Actor, "id" | "name" | "via">, fn: (t: Tx) => Promise<T>): Promise<T> {
  const r = refs(db);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(r.head);
    const head = { seq: 0, hash: GENESIS, rev: 0, no: 0, ...(snap.data() ?? {}) } as Head;
    const rows: NewRow[] = [];
    const out = await fn({ tx, head, log: (row) => void rows.push(row), nextNo: () => ++head.no });
    const at = Date.now();
    for (const row of rows) {
      const body: Omit<LogRow, "hash"> = clean({ seq: head.seq + 1, at, actor: actor.name, by: actor.id, ...row, ...(actor.via ? { data: { ...row.data, via: actor.via } } : {}), prev: head.hash });
      const hash = sha256(chainInput(body));
      tx.create(r.log.doc(String(body.seq).padStart(7, "0")), { ...body, hash });
      head.seq = body.seq;
      head.hash = hash;
    }
    tx.set(r.head, { ...head, rev: head.rev + 1 });
    return out;
  });
}
/** 기록에 남길 일이 아닌 바뀜 — 번호만 올린다 */
export const bump = (db: Firestore) => refs(db).head.set({ rev: FieldValue.increment(1) }, { merge: true });

export async function readIn<T>(tx: Transaction, ref: DocumentReference, what: string): Promise<T> {
  const s = await tx.get(ref);
  if (!s.exists) throw new Error(`${what}${fitJosa(what, "이")} 없습니다.`);
  return { id: s.id, ...s.data() } as T;
}
/** 확정된 달은 아무도 고치지 못한다. 뒤 달이 이미 확정됐으면 앞 달도 닫힌 것이다 — 그 달에 이미 센 것을 앞 달에 또 셀 수 없게 */
export async function openMonthIn(tx: Transaction, db: Firestore, month: string): Promise<MonthDoc> {
  const r = refs(db);
  const [s, done] = await Promise.all([tx.get(r.months.doc(month)), tx.get(r.months.where("status", "==", "closed"))]);
  const doc = { ...emptyMonth(month), ...(s.data() ?? {}), month } as MonthDoc;
  if (doc.status === "closed") throw new Error(`${Number(month.slice(5))}월은 이미 확정돼 고칠 수 없습니다.`);
  const later = done.docs.map((d) => d.id).filter((m) => m > month).sort()[0];
  if (later) throw new Error(`${Number(later.slice(5))}월이 이미 확정돼 그보다 앞인 ${Number(month.slice(5))}월은 고칠 수 없습니다.`);
  return doc;
}
