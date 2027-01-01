import "server-only";

// ============================================================
//  심사 자리 — 한 성과의 한 달을 심사하는 것은 언제나 하나뿐이다
// ------------------------------------------------------------
//  자리는 성과 문서의 jobs 칸에 달마다 따로 있다. 12월을 심사하는 사이에 1월 일을 덧붙여도 서로 지우지 않는다.
//    · 자리를 먼저 잡고 나서 자료를 읽는다. 그 뒤에 사람이 바꾼 것은 again 으로 남아, 끝나면 다시 줄에 선다
//    · 자리를 잡은 심사는 번호(run)를 받는다. 진행도 결과도 그 번호가 그대로일 때만 적힌다. 소식이 끊긴 줄 알고
//      다시 시작했으면, 앞의 심사는 뒤늦게 끝나도 아무것도 적지 못한다
//  줄에 선 것을 부르는 것은 네 사람의 PC 에서 도는 심사기다(desk.ts). 켜진 PC 가 없으면 줄에서 그대로 기다린다.
//  진행은 작은 문서 하나(live)에도 적는다. 화면은 그것만 읽고 「심사 2 가 답했다」 를 그린다.
//  번호(rev)를 올리면 단계마다 전체를 다시 읽게 된다.
// ============================================================
import { FieldValue, type Firestore, type Transaction } from "firebase-admin/firestore";
import { shortId, type Job, type PerfItem } from "../model";
import { asItem, clean, openMonthIn, refs } from "./store";

/** 이만큼 소식이 없으면 끊긴 심사로 본다 */
export const LEASE_MS = 90_000;
/** 소식 없이 두 번 끊기면 저절로 다시 부르지 않는다 */
const BROKE_MAX = 2;
const RUNNING: Job["step"][] = ["read", "judge", "talk", "count"];
export const isBusy = (j: Job | undefined, now = Date.now()) => !!j && RUNNING.includes(j.step) && now - j.updatedAt < LEASE_MS;

const blank = (month: string) => ({ month, startedAt: Date.now(), updatedAt: Date.now(), done: [] });
export const queued = (month: string, until?: number): Job => ({ step: "queued", ...blank(month), ...(until ? { until } : {}) });
/** 점수는 답한 둘로 냈고, 답하지 못한 심사가 돌아오기를 기다린다. until 이 있으면 그때까지는 쉰다 */
export const short = (month: string, need: string[], until?: number): Job => ({ ...queued(month, until), need });
export const broken = (month: string, error: string): Job => ({ step: "failed", ...blank(month), error });
/** 사람이 무엇을 바꿨을 때 줄에 세운다. 도는 중이면 그대로 두고, 끝난 뒤에 다시 심사하라고만 적는다 */
export const lineUp = (i: Pick<PerfItem, "jobs">, month: string): Record<string, Job> => {
  const j = i.jobs?.[month];
  return { [`jobs.${month}`]: isBusy(j) ? { ...j!, again: true } : queued(month) };
};

export interface Seat {
  /** 이 심사의 번호 */
  run: string;
  /** 아직 이 심사의 자리인가 */
  own(cur: Pick<PerfItem, "jobs">): Job | undefined;
  /** 자리에 적는다(null 이면 비운다). own 을 본 트랜잭션 안에서만 부른다 */
  put(tx: Transaction, job: Job | null): void;
  /** 진행을 적는다 — 다른 심사가 자리를 가져갔으면 적지 않고 false */
  tell(patch: Partial<Job>): Promise<boolean>;
  /** 자리를 비우며 다음에 할 일을 적는다 (다시 줄에 서기 · 끊긴 까닭). more 는 성과 문서에 함께 적을 수 */
  leave(next: (cur: Job) => Job | null, more?: Record<string, number>): Promise<boolean>;
}
export async function takeSeat(db: Firestore, itemId: string, month: string): Promise<Seat | { reason: string; quiet?: true }> {
  const r = refs(db);
  const ref = r.items.doc(itemId);
  const field = `jobs.${month}`;
  const run = shortId();
  const got = await db.runTransaction(async (tx): Promise<{ reason: string; quiet?: true } | undefined> => {
    await openMonthIn(tx, db, month);
    const cur = asItem(itemId, (await tx.get(ref)).data() ?? {});
    if (!cur.no || cur.void) return { reason: "성과가 없습니다.", quiet: true };
    const old = cur.jobs?.[month];
    if (isBusy(old)) return { reason: "이미 심사하고 있습니다.", quiet: true };
    // 쉬었다 부르기로 한 것을 앞당겨 부르면 다시 부르는 횟수만 닳는다
    if (old?.step === "queued" && (old.until ?? 0) > Date.now()) return { reason: "아직 다시 심사할 때가 아닙니다.", quiet: true };
    const broke = (old?.broke ?? 0) + (old && RUNNING.includes(old.step) ? 1 : 0);
    if (broke >= BROKE_MAX) {
      const error = "심사하던 서버가 두 번 끊겼습니다.";
      tx.update(ref, { [field]: broken(month, error) });
      return { reason: `${error} 「다시 심사」를 눌러 주세요.` };
    }
    tx.update(ref, { [field]: { step: "read", ...blank(month), run, ...(broke ? { broke } : {}) } satisfies Job });
    return undefined;
  });
  if (got) return got;

  const own: Seat["own"] = (cur) => (cur.jobs?.[month]?.run === run ? cur.jobs[month] : undefined);
  const put: Seat["put"] = (tx, job) => {
    tx.update(ref, { [field]: job ? clean(job) : FieldValue.delete() });
    tx.set(r.live, { jobs: { [`${itemId}|${month}`]: job && RUNNING.includes(job.step) ? clean(job) : FieldValue.delete() } }, { merge: true });
  };
  const leave: Seat["leave"] = (next, more) => db.runTransaction(async (tx) => {
    const cur = own(asItem(itemId, (await tx.get(ref)).data() ?? {}));
    if (!cur) return false;
    if (more) tx.update(ref, more);
    put(tx, next(cur));
    return true;
  });
  return { run, own, put, leave, tell: (patch) => leave((cur) => ({ ...cur, ...patch, updatedAt: Date.now() })) };
}
