// 성과 관리 — 브라우저 쪽 요청 (임원 네 사람 · 서버는 app/api/neander/performance)
import { getNeanderAuth } from "@/lib/neander/firebase";
import { bodyPrint } from "./content";
import type { ItemInput, Job, LogRow, ObjectionKind, PerfItem } from "./model";
import type { Pc } from "./pcs";
import type { JudgementDoc } from "./server/judge";
import type { Draft } from "./server/record";
import type { Candidate, PerfData, QuoteCount } from "./server/service";

const URL_ = "/api/neander/performance";

export class PerfError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}
/** 읽는 요청은 이만큼만 기다린다 — 휴대폰의 연결이 바뀌면 답이 영영 오지 않는 요청이 남아, 끊지 않으면 화면이 거기서 멈춘다 */
const READ_MS = 40_000;
async function call<T>(query: string, init?: RequestInit): Promise<T> {
  const user = getNeanderAuth().currentUser;
  if (!user) throw new PerfError("로그인이 필요합니다.", 401);
  const headers = { Authorization: `Bearer ${await user.getIdToken()}`, "Content-Type": "application/json" };
  const cut = new AbortController();
  const timer = init ? undefined : setTimeout(() => cut.abort(), READ_MS);
  try {
    const res = await fetch(`${URL_}${query}`, { cache: "no-store", ...init, headers, signal: cut.signal })
      .catch(() => { throw new PerfError("서버에 닿지 못했습니다. 인터넷 연결을 확인해 주세요.", 0); });
    const body = await res.json().catch(() => {
      if (res.ok) throw new PerfError("받는 도중에 연결이 끊겼습니다. 다시 시도해 주세요.", 0);
      return {};
    });
    if (!res.ok) throw new PerfError(body.error || `요청이 실패했습니다 (HTTP ${res.status})`, res.status);
    return body as T;
  } finally {
    clearTimeout(timer);
  }
}
const act = <T = { ok: true }>(action: string, body: Record<string, unknown>) => call<T>("", { method: "POST", body: JSON.stringify({ action, ...body }) });

/** 기록과 심사 글의 지문을 이 브라우저가 직접 낸다 */
export const sha256 = async (s: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");

export const fetchPerf = (month?: string) => call<PerfData>(month ? `?month=${month}` : "");
export const fetchRev = () => call<{ rev: number; jobs: Record<string, Job>; pcs: Pc[] }>("?view=rev");
export const fetchPrompts = () => call<{ judge: string; rethink: string; again: string; twin: string; audit: string; record: string }>("?view=prompts");
export const fetchItemLog = (id: string) => call<{ rows: LogRow[] }>(`?view=log&item=${encodeURIComponent(id)}`);
export const fetchJudgement = (id: string) => call<{ judgement: JudgementDoc }>(`?view=judgement&id=${encodeURIComponent(id)}`);
/** 공개 기록 전부 — 끊어 받아 잇는다. known 은 이미 받아 둔 앞부분 */
export async function fetchLog(known: LogRow[] = []) {
  const rows = [...known];
  for (;;) {
    const r = await call<{ rows: LogRow[]; more: boolean; head: { seq: number; hash: string } }>(`?view=log&after=${rows.length ? rows[rows.length - 1].seq : 0}`);
    rows.push(...r.rows);
    if (!r.more) return { rows, head: r.head };
  }
}
export const fetchCandidates = (month: string) => call<{ candidates: Candidate[]; quotes: QuoteCount }>(`?view=candidates&month=${month}`);

export interface LinkInput {
  to?: string;
  toText?: string;
  via?: string;
  how: string;
  proof?: string;
}
export const draftItems = (month: string, text: string) => act<{ drafts: Draft[]; skipped: string[] }>("draft", { month, text });
/** seen 은 고치기 창을 열었을 때 본 내용의 지문 — 그 사이 다른 사람이 고쳤으면 서버가 받지 않는다 */
export const saveItem = (month: string, input: ItemInput, opts: { id?: string; seen?: number; links?: LinkInput[] } = {}) => act<{ id: string }>("item.save", { month, input, ...opts });
export const appendItem = (month: string, id: string, body: { text: string; who?: string[]; qtyAfter?: number; url?: string; urlLabel?: string }) => act<{ id: string }>("item.append", { month, id, ...body });
/** 화면에서 본 바로 그 내용에 확인을 남긴다 */
export const confirmItems = (month: string, items: PerfItem[], on = true) => act<{ count: number }>("item.confirm", { month, on, list: items.map((i) => ({ id: i.id, seen: bodyPrint(i) })) });
export const joinItem = (month: string, id: string, did: string) => act<{ id: string }>("item.join", { month, id, did });
export const notMine = (month: string, id: string) => act<{ id: string }>("item.join", { month, id, on: false });
export const seeItem = (month: string, item: PerfItem, on: boolean) => act<{ id: string }>("item.seen", { month, id: item.id, on, seen: bodyPrint(item) });
export const answerItem = (month: string, id: string) => act<{ id: string }>("item.answer", { month, id });
export const objectItem = (month: string, id: string, kind: ObjectionKind, text: string) => act("item.object", { month, id, kind, text });
export const voidItem = (month: string, id: string, reason: string) => act("item.void", { month, id, reason });
export const proposeRuling = (month: string, id: string, factor: number, reason: string) => act("item.rule", { month, id, factor, reason });
export const voteRuling = (month: string, id: string, rulingId: string, on: boolean) => act("item.rule", { month, id, rulingId, on });
export const saveLink = (month: string, from: string, link: LinkInput) => act<{ id: string }>("link.save", { month, from, ...link });
export const deleteLink = (month: string, id: string) => act("link.delete", { month, id });
export const consentMonth = (month: string, digest: string, on: boolean, early = false) => act<{ closed: boolean }>("month.consent", { month, digest, on, early });
/** 연습 달(계산만 하고 지급하지 않음)로 하기 · 되돌리기 */
export const setTrial = (month: string, on: boolean) => act<{ on: boolean }>("month.trial", { month, on });
export const queueJudge = (month: string, ids: string[]) => act<{ queued: number }>("judge.queue", { month, ids });
export const queueAudit = (month: string) => act("audit.queue", { month });
export const openToAll = () => act("gate.open", {});
/** 내 PC 연결 · 그 PC 의 클로드 코드 다시 연결 · 빼기. judge 는 심사도 돕나 — 열쇠는 연결할 때 한 번만 온다 */
export const addPc = (label: string, judge: boolean) => act<{ key: string }>("pc.add", { label, judge });
export const linkPc = (id: string, judge: boolean) => act<{ key: string }>("pc.link", { id, judge });
export const removePc = (id: string) => act("pc.remove", { id });
