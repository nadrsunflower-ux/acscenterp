"use client";

// ============================================================
//  주소와 뒤로 가기 · 적던 글 지키기
// ------------------------------------------------------------
//  보고 있는 달과 열어 둔 성과가 주소에 남고, 뒤로 가기는 맨 위에 뜬 창부터 닫는다.
//  무엇이 떠 있는지는 화면이 정하고 방문 기록은 그것을 따라간다. 하나라도 떠 있으면 방문 기록에
//  한 칸을 얹어 두고 모두 닫히면 걷는다. 몇 겹을 열어도 한 칸뿐이라, 뒤로 가기 한 번에 한 겹씩 닫힌다.
// ============================================================
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useConfirm } from "@/components/neander/ui";
import { isMonth } from "@/lib/neander/performance/model";

// ---- 떠 있는 창 --------------------------------------------------
/** 창마다 「닫아 달라」 는 부탁을 받는 함수. 적던 글이 있으면 창이 먼저 묻는다 */
let windows: (() => void)[] = [];
const hears = new Set<() => void>();
const listen = (f: () => void) => {
  hears.add(f);
  return () => void hears.delete(f);
};
const put = (next: (() => void)[]) => {
  windows = next;
  hears.forEach((f) => f());
};
/** 떠 있는 동안 뒤로 가기가 이 창부터 닫게 한다 */
export function useWindow(close: () => void) {
  const now = useRef(close);
  now.current = close;
  useEffect(() => {
    const ask = () => now.current();
    put([...windows, ask]);
    return () => put(windows.filter((w) => w !== ask));
  }, []);
}

/** 글을 적는 창의 닫기 — 바뀐 것이 있으면 한 번 묻고, 저장하는 동안에는 닫히지 않는다 */
export function useGuard(dirty: boolean, onClose: () => void, busy = false): () => void {
  const confirm = useConfirm();
  const now = useRef({ dirty, onClose, busy });
  now.current = { dirty, onClose, busy };
  const asking = useRef(false);
  const close = useCallback(async () => {
    if (now.current.busy || asking.current) return;
    if (now.current.dirty) {
      asking.current = true;
      const ok = await confirm({ title: "적던 글을 버릴까요?", message: "저장하지 않은 내용은 사라집니다.", confirmLabel: "버리고 닫기", cancelLabel: "계속 적기", tone: "danger" });
      // 되묻는 창을 닫은 Esc 를 이 창도 함께 듣는다 — 같은 키에 또 묻지 않게 한 박자 뒤에 푼다
      window.setTimeout(() => (asking.current = false), 0);
      if (!ok) return;
    }
    now.current.onClose();
  }, [confirm]);
  useWindow(close);
  useEffect(() => {
    if (!dirty && !busy) return;
    const stop = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", stop);
    return () => window.removeEventListener("beforeunload", stop);
  }, [dirty, busy]);
  return close;
}

// ---- 주소 -------------------------------------------------------
const param = (k: string) => (typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get(k));
/** 주소에 적힌 달 — 아직 오지 않은 달이나 잘못 적힌 것은 없는 것으로 본다 */
export function monthInUrl(): string | undefined {
  const m = param("month");
  return isMonth(m) && m <= new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 7) ? m : undefined;
}
/** 방문 기록에 얹은 칸인가 */
const onMark = () => window.history.state?.perf === true;

export interface Place {
  /** 지금 펼쳐 보는 성과 */
  item: string | null;
  /** among 은 목록에서 열었을 때 그 목록의 차례 — 창을 닫지 않고 앞뒤로 넘겨 본다 */
  open: (id: string, among?: string[]) => void;
  close: () => void;
  /** 이어진 일을 눌러 옮겨 왔으면, 앞서 보던 성과로 */
  back?: () => void;
  turn?: Turn;
}
/** 목록에서 몇 번째이고 앞뒤에 무엇이 있나 */
export interface Turn {
  at: number;
  of: number;
  prev?: () => void;
  next?: () => void;
}
/** month 는 화면에 보이는 달(자료를 받기 전에는 비어 있다), latest 는 이번 달 */
export function usePlace(month: string | undefined, latest: string | undefined, goMonth: (m: string) => void): Place {
  const [{ stack, among }, setAt] = useState<{ stack: string[]; among: string[] }>(() => ({ stack: [param("item")].filter((x): x is string => !!x), among: [] }));
  const count = useSyncExternalStore(listen, () => windows.length, () => 0);
  const item = stack[stack.length - 1] ?? null;
  const now = useRef({ item, any: false, month, latest });
  now.current = { item, any: !!item || count > 0, month, latest };
  /** 얹은 칸을 걷는 중 — 끝났다는 소식(popstate)이 올 때까지 손대지 않는다 */
  const leaving = useRef(false);
  const home = useRef("");

  const follow = useCallback(() => {
    const { any, month: m } = now.current;
    if (leaving.current || !m || window.location.pathname !== home.current) return;
    const address = (id: string | null) => {
      const u = new URL(window.location.href);
      if (id) u.searchParams.set("item", id);
      else u.searchParams.delete("item");
      if (id || m !== now.current.latest) u.searchParams.set("month", m);
      else u.searchParams.delete("month");
      return u;
    };
    const rename = (u: URL) => u.href !== window.location.href && window.history.replaceState({ perf: window.history.state?.perf }, "", u);
    if (any && !onMark()) {
      // 아래 칸에는 성과를 남기지 않는다 — 뒤로 갔는데 또 열리지 않게
      rename(address(null));
      window.history.pushState({ perf: true }, "", address(now.current.item));
    } else if (!any && onMark()) {
      leaving.current = true;
      window.history.back();
    } else rename(address(now.current.item));
  }, []);

  useEffect(() => {
    home.current = window.location.pathname;
    const moved = () => {
      if (window.location.pathname !== home.current) return;
      if (leaving.current) {
        leaving.current = false;
        follow();
        return;
      }
      const top = windows[windows.length - 1];
      if (top) {
        follow();
        top();
      } else if (now.current.item) setAt((s) => ({ ...s, stack: s.stack.slice(0, -1) }));
      else {
        // 앞으로 가기로 돌아왔다
        const id = param("item");
        const m = monthInUrl();
        if (id) {
          if (m && m !== now.current.month) goMonth(m);
          setAt({ stack: [id], among: [] });
        } else follow();
      }
    };
    window.addEventListener("popstate", moved);
    return () => window.removeEventListener("popstate", moved);
  }, [follow, goMonth]);
  useEffect(follow, [follow, item, count, month, latest]);
  // 상세를 연 채 다른 달로 옮기면 목록의 차례와 거쳐 온 길은 그 달에 맞지 않는다
  const was = useRef(month);
  useEffect(() => {
    if (was.current && month && was.current !== month) setAt((s) => ({ stack: s.stack.slice(-1), among: [] }));
    was.current = month ?? was.current;
  }, [month]);

  // 상세 안에서 이어진 일로 옮겨 가는 동안에도 목록의 차례는 남겨 두었다가, 돌아오면 이어서 넘긴다
  const open = useCallback((id: string, list?: string[]) => setAt((s) => ({ stack: list ? [id] : [...s.stack.filter((x) => x !== id), id], among: list ?? (s.stack.length ? s.among : []) })), []);
  const close = useCallback(() => setAt({ stack: [], among: [] }), []);
  const back = useCallback(() => setAt((s) => ({ ...s, stack: s.stack.slice(0, -1) })), []);
  const step = (by: number) => {
    const to = among[among.indexOf(item!) + by];
    return to ? () => setAt((s) => ({ ...s, stack: [to] })) : undefined;
  };
  const turn = stack.length === 1 && among.length > 1 && among.includes(item!) ? { at: among.indexOf(item!) + 1, of: among.length, prev: step(-1), next: step(1) } : undefined;
  return { item, open, close, turn, ...(stack.length > 1 ? { back } : {}) };
}
