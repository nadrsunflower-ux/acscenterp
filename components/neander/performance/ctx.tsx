"use client";

// ============================================================
//  성과 관리 — 화면이 함께 쓰는 자료 · 실시간 받기
// ------------------------------------------------------------
//  Firestore 를 브라우저가 직접 보지 않으므로(임원만 보는 자료) 몇 초마다 번호(rev)만 묻고,
//  번호가 바뀌었을 때만 전체를 다시 받는다. 심사 진행(jobs)과 심사 AI 를 부르는 PC 의 상태(pcs)는 번호와 함께 와서 바로 그린다.
//  재무에서 바뀐 계약 · 입금은 번호를 올리지 않으므로, 창으로 돌아왔을 때와 10분마다 전체를 다시 받는다.
//
//  심사와 감사는 네 사람의 PC 에서 도는 심사기가 시작한다(pcs.ts). 이 화면은 줄에 세우고 지켜보기만 하므로,
//  창을 닫아도 심사는 이어지고 여러 사람이 열어 두어도 같은 심사를 두 번 부르지 않는다.
// ============================================================
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useAuth } from "@/components/neander/auth";
import { useToast } from "@/components/neander/ui";
import { PerfError, fetchPerf, fetchRev, queueAudit, queueJudge } from "@/lib/neander/performance/client";
import type { Exec, Job } from "@/lib/neander/performance/model";
import { AUDITORS, JUDGES } from "@/lib/neander/performance/panel";
import { stopOf, type Pc } from "@/lib/neander/performance/pcs";
import type { ItemView, PerfData } from "@/lib/neander/performance/server/service";

const IDLE_MS = 600_000;
/** 번호가 그대로여도 전체를 다시 받는 간격 — 창으로 돌아왔을 때는 이보다 짧게 */
const FULL_MS = 600_000;
const BACK_MS = 15_000;

/** 아직 부를 때가 아닌 심사 — 답하지 못한 심사를 잠깐 쉬었다 부르거나, 하루 한 번으로 넘어갔을 때 */
export const isResting = (j?: Job) => j?.step === "queued" && (j.until ?? 0) > Date.now();
/** 점수는 답한 둘로 이미 냈고, 답하지 못한 심사를 부를 수 있게 되기를 기다린다 */
export const isShort = (j?: Job) => j?.step === "queued" && !!j.need?.length && !isResting(j);
export const isActive = (j?: Job) => !!j && j.step !== "failed" && !isResting(j) && !isShort(j);
/** 언제부터 다시 심사하나 (0 이면 지금) */
export const restsUntil = (i: Pick<ItemView, "job" | "until">) => (isResting(i.job) ? i.job!.until! : (i.until ?? 0) > Date.now() ? i.until! : 0);
/** 보이는 내용이 적힌 달 — 이 달에 손대지 않은 성과는 앞 달에 적은 것이 그대로 보인다 */
export const writtenIn = (i: Pick<ItemView, "at" | "month">) => i.at ?? i.month;
/** 이 달 화면에 나오는 성과 — 이 달에 올렸거나 덧붙였거나 이 달에 점수가 있는 것 */
export const inMonth = (i: ItemView, month: string) => !i.void && (writtenIn(i) === month || !!i.months[month]);

export interface PerfCtx {
  data: PerfData;
  me: Exec;
  /** 확정된 달은 볼 수만 있다 */
  closed: boolean;
  /** 심사가 돌거나 줄에 선 성과 */
  active: ItemView[];
  /** 줄에 서지 않았는데 심사가 필요한 성과 */
  waiting: ItemView[];
  /** 정해진 때가 되면 저절로 다시 심사하는 성과 */
  resting: ItemView[];
  /** 둘의 답으로 점수를 내고 나머지 심사 하나를 기다리는 성과 */
  short: ItemView[];
  /** 심사 · 감사를 시작하지 못하는 까닭 — 부를 수 있는 PC 가 없을 때만 있다 */
  stop?: string;
  auditStop?: string;
  /** 감사가 잇달아 실패했을 때 다시 부른다 */
  audit: () => Promise<void>;
  execOf: (id: string) => Exec | undefined;
  itemOf: (id: string) => ItemView | undefined;
  /** among 은 목록에서 열 때 그 차례 — 상세에서 앞뒤로 넘겨 본다 */
  openItem: (id: string, among?: string[]) => void;
  openAdd: (init?: AddInit) => void;
  /** 내 PC 연결(번호를 주면 그 PC 를 다시 연결) — 창은 페이지가 띄운다. 열쇠가 한 번만 보이므로, 누른 단추가 사라져도 창은 남아야 한다 */
  openPc: (id?: string) => void;
  /** 다른 달 보기 */
  goMonth: (m: string) => void;
  /** 아직 고칠 수 있는 달인가 */
  isOpen: (m: string) => boolean;
  reload: () => Promise<void>;
  /** 저장 · 다시 받기 · 알림까지 한 번에 */
  run: <T>(fn: () => Promise<T>, done?: string | ((r: T) => string)) => Promise<T | undefined>;
  judge: (ids: string[]) => Promise<void>;
}
/** 추가 창을 열 때 미리 채워 둘 것 */
export interface AddInit {
  text?: string;
  projectId?: string;
}

const Ctx = createContext<PerfCtx | null>(null);
export const PerfProvider = Ctx.Provider;
export function usePerf(): PerfCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error("성과 관리 화면 밖에서 쓸 수 없습니다.");
  return v;
}

const cache = new Map<string, PerfData>();
let lastMonth: string | undefined;
/** 받아 둔 자료의 주인 — 로그아웃해도 페이지를 새로 읽지 않아 자료가 남는다. 같은 창에서 다른 사람이 로그인하면 앞사람의 것을 보이지 않는다 */
let owner: string | undefined;
const drop = () => {
  cache.clear();
  lastMonth = undefined;
};

/** 마지막으로 서버와 맞춰 본 때 — 큰 화면을 다시 그리지 않게 이것만 따로 알린다 (끊기면 음수) */
let beatAt = 0;
const hears = new Set<() => void>();
const beat = (ok: boolean) => {
  beatAt = ok ? Date.now() : -Math.abs(beatAt || Date.now());
  hears.forEach((f) => f());
};
const listen = (f: () => void) => {
  hears.add(f);
  return () => void hears.delete(f);
};
export const useBeat = () => useSyncExternalStore(listen, () => beatAt, () => 0);

/** 화면에 그릴 만큼 달라졌나 — 켜진 PC 는 1분마다 소식을 보내지만, 그때마다 화면을 다시 그릴 일은 아니다 */
const faceOf = (pcs: Pc[]) => JSON.stringify(pcs.map(({ at, ...p }) => (p.on ? p : { ...p, at })));
/** 화면에 얹는 진행 상태 — 심사가 끝났다는 소식은 전체를 다시 받을 때 온다 */
const withLive = (d: PerfData, jobs: Record<string, Job>, pcs: Pc[]): PerfData => {
  const moved = faceOf(d.pcs) !== faceOf(pcs);
  let changed = false;
  const items = d.items.map((i) => {
    const j = jobs[`${i.id}|${d.month}`];
    if (!j || !i.job || j.updatedAt <= i.job.updatedAt) return i;
    changed = true;
    return { ...i, job: j };
  });
  return changed || moved ? { ...d, ...(changed ? { items } : {}), ...(moved ? { pcs } : {}) } : d;
};

export interface Live {
  data: PerfData | null;
  error: PerfError | null;
  /** 다른 달을 받는 중 */
  moving: boolean;
  setMonth: (m: string) => void;
  reload: () => Promise<void>;
}

/** 한 달 자료를 받아 두고 바뀌는 대로 따라간다 */
export function usePerfLive(start?: string): Live {
  const uid = useAuth().user?.uid;
  if (uid !== owner) {
    owner = uid;
    drop();
  }
  /** 보려는 달 — 어떤 까닭으로 다시 받든 이 달을 받는다 */
  const want = useRef<string | undefined>(start ?? lastMonth);
  const [data, setData] = useState<PerfData | null>(() => (want.current ? cache.get(want.current) ?? null : null));
  const [error, setError] = useState<PerfError | null>(null);
  const [moving, setMoving] = useState(false);
  const seq = useRef(0);
  const shown = useRef<PerfData | null>(data);
  shown.current = data;
  const fullAt = useRef(0);
  /** 마지막으로 받지 못했다 — 볼 수 없는 사람이라고 답한 것은 다시 묻지 않는다 */
  const bad = useRef(false);

  const load = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const next = await fetchPerf(want.current);
      if (mine !== seq.current) return;
      cache.set(next.month, next);
      want.current = lastMonth = next.month;
      fullAt.current = Date.now();
      bad.current = false;
      setData(next);
      setError(null);
      beat(true);
    } catch (e) {
      if (mine !== seq.current) return;
      const shut = e instanceof PerfError && e.status === 403;
      bad.current = !shut;
      if (shut) {
        // 볼 수 없는 사람에게는 받아 두었던 것도 보이지 않는다
        drop();
        setData(null);
      } else if (shown.current) want.current = shown.current.month; // 옮기려던 달을 받지 못했으면 보던 달로 돌아간다
      setError(e instanceof PerfError ? e : new PerfError(e instanceof Error ? e.message : "성과를 불러오지 못했습니다.", 0));
    } finally {
      if (mine === seq.current) setMoving(false);
    }
  }, []);
  useEffect(() => void load(), [load]);

  const setMonth = useCallback((m: string) => {
    want.current = m;
    const kept = cache.get(m);
    if (kept) setData(kept);
    setMoving(!kept);
    void load();
  }, [load]);

  // 번호 묻기 — 보고 있을 때만, 심사가 돌면 더 자주, 오래 만지지 않으면 뜸하게
  useEffect(() => {
    let timer = 0;
    let gone = false;
    // 창으로 돌아와 새로 묻기 시작하면 앞의 고리는 끝낸다 — 두 고리가 나란히 돌지 않게
    let turn = 0;
    let touched = Date.now();
    const touch = () => (touched = Date.now());
    const wait = () => {
      const d = shown.current;
      // 줄에 서 있기만 하면(부를 PC 가 꺼져 있으면) 자주 물을 것이 없다
      if (d?.items.some((i) => isActive(i.job) && i.job!.step !== "queued")) return 2000;
      return Date.now() - touched > IDLE_MS ? 30_000 : 5000;
    };
    const tick = async (mine: number) => {
      if (gone || mine !== turn) return;
      const d = shown.current;
      if (d && !document.hidden) {
        try {
          const { rev, jobs, pcs } = await fetchRev();
          if (gone) return;
          const old = Date.now() - touched < IDLE_MS && Date.now() - fullAt.current > FULL_MS;
          if (rev !== shown.current?.head.rev || bad.current || old) await load();
          else {
            setData((cur) => (cur ? withLive(cur, jobs, pcs) : cur));
            beat(true);
          }
        } catch (e) {
          // 볼 수 없게 됐으면 전체를 다시 물어 화면에서 치운다. 잠깐 끊긴 것은 다음 번에 다시 묻는다
          if (e instanceof PerfError && e.status === 403) await load();
          else beat(false);
        }
      } else if (!d && bad.current && !document.hidden) await load(); // 처음부터 받지 못했으면 누르지 않아도 다시 받아 본다
      if (!gone && mine === turn) timer = window.setTimeout(() => void tick(mine), wait());
    };
    timer = window.setTimeout(() => void tick(turn), wait());
    const back = () => {
      if (document.hidden) return;
      touch();
      if (Date.now() - fullAt.current > BACK_MS) fullAt.current = 0;
      window.clearTimeout(timer);
      void tick(++turn);
    };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("pointerdown", touch);
    window.addEventListener("keydown", touch);
    return () => {
      gone = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("pointerdown", touch);
      window.removeEventListener("keydown", touch);
    };
  }, [load]);

  return { data, error, moving, setMonth, reload: load };
}

/** 받은 자료로 화면이 쓰는 도우미 한 벌을 만든다 */
export function usePerfCtx(live: Live, open: { item: PerfCtx["openItem"]; add: PerfCtx["openAdd"]; pc: PerfCtx["openPc"] }): PerfCtx | null {
  const toast = useToast();
  const { data, reload, setMonth } = live;

  const run = useCallback<PerfCtx["run"]>(async (fn, done) => {
    try {
      const r = await fn();
      await reload();
      if (done) toast.success(typeof done === "string" ? done : done(r));
      return r;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "처리하지 못했습니다.");
      if (e instanceof PerfError && e.status === 409) void reload();
      return undefined;
    }
  }, [reload, toast]);

  return useMemo<PerfCtx | null>(() => {
    if (!data) return null;
    const execs = new Map(data.execs.map((e) => [e.id, e]));
    const items = new Map(data.items.map((i) => [i.id, i]));
    const live_ = data.items.filter((i) => !i.void);
    const nameOf = (id: string) => execs.get(id)?.name ?? "알 수 없음";
    return {
      data,
      me: execs.get(data.me)!,
      closed: data.doc.status === "closed",
      active: live_.filter((i) => isActive(i.job)),
      waiting: live_.filter((i) => i.dirty && !isActive(i.job) && !restsUntil(i)),
      resting: live_.filter((i) => !!restsUntil(i)),
      short: live_.filter((i) => isShort(i.job)),
      stop: stopOf(data.pcs, JUDGES, nameOf),
      auditStop: stopOf(data.pcs, AUDITORS, nameOf),
      audit: async () => void (await run(() => queueAudit(data.month))),
      execOf: (id) => execs.get(id),
      itemOf: (id) => items.get(id),
      openItem: open.item,
      openAdd: open.add,
      openPc: open.pc,
      goMonth: setMonth,
      isOpen: (m) => (m === data.month ? data.doc.status !== "closed" : !!data.openBefore && data.openBefore <= m),
      reload,
      run,
      judge: async (ids) => void (await run(() => queueJudge(data.month, ids), (r) => `${r.queued}건을 심사 줄에 세웠습니다.`)),
    };
  }, [data, open, setMonth, reload, run]);
}
