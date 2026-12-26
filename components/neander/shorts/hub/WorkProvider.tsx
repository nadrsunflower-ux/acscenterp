"use client";

// ============================================================
//  AI STUDIO 홈 · 류다혜 업무 관리 — 일정 한 벌 (api/neander/shorts/hub/work)
// ------------------------------------------------------------
//  두 업무 사이트(생일이벤트 · GL AI STUDIO 업체 관리)의 일정을 서버가 읽어 한 벌로 준다.
//  ERP 로그인에 더해 업체 관리 사이트 로그인이 있어야 보인다 (그쪽 계정을 그대로).
//  항목을 누르면 자세히 보기 창이 뜬다 — 창은 여기서 하나만 그린다.
// ============================================================

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUpRight, X } from "lucide-react";
import { getNeanderAuth } from "@/lib/neander/firebase";
import { fmtDday, fmtMDW } from "@/lib/neander/shorts/hub/gl/dates";
import type { ISODate } from "@/lib/neander/shorts/hub/gl/types";
import type { Item, Work } from "@/lib/neander/shorts/hub/work";

type Status = "loading" | "login" | "error" | "ready";

interface Ctx {
  status: Status;
  work?: Work;
  error?: string;
  reload: () => Promise<void>;
  open: (item: Item) => void;
}

const WorkContext = createContext<Ctx | null>(null);

export function useWork(): Ctx {
  const c = useContext(WorkContext);
  if (!c) throw new Error("WorkProvider 밖에서 불렀습니다.");
  return c;
}

/** 홈 API 부르기 — ERP 로그인 머리글을 붙인다 (업체 관리 로그인 쿠키는 브라우저가 붙인다) */
export async function hubFetch(path: "work" | "login" | "logout", init: RequestInit = {}): Promise<Response> {
  const user = getNeanderAuth().currentUser;
  const token = user ? await user.getIdToken() : "";
  return fetch(`/api/neander/shorts/hub/${path}`, {
    ...init,
    cache: "no-store",
    headers: { ...(init.headers as Record<string, string> | undefined), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
}

/** 다시 돌아왔을 때 이만큼 지났으면 새로 읽는다. 업체 관리 사이트의 월 읽기 한도를 아끼려고 더 자주 하지는 않는다. */
const STALE = 120_000;

export function WorkProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>("loading");
  const [work, setWork] = useState<Work>();
  const [error, setError] = useState<string>();
  const [item, setItem] = useState<Item>();
  const readAt = useRef(0);
  const has = useRef(false);

  const reload = useCallback(async () => {
    readAt.current = Date.now();
    try {
      const res = await hubFetch("work");
      const body = await res.json().catch(() => null);
      if (res.status === 401 && body?.code === "gl-login") {
        has.current = false;
        setWork(undefined);
        setItem(undefined);
        return setStatus("login");
      }
      if (!res.ok || !body) throw new Error(body?.error);
      has.current = true;
      setWork(body as Work);
      setStatus("ready");
    } catch (e) {
      if (has.current) return; // 보던 일정은 그대로 두고 다음에 다시 읽는다
      setError((e instanceof TypeError ? "" : (e as Error).message) || "일정을 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.");
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    void reload();
    const back = () => {
      if (document.visibilityState === "visible" && has.current && Date.now() - readAt.current > STALE) void reload();
    };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("focus", back);
    return () => {
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("focus", back);
    };
  }, [reload]);

  return (
    <WorkContext.Provider value={{ status, work, error, reload, open: setItem }}>
      {children}
      {item && work && <Detail item={item} today={work.today} onClose={() => setItem(undefined)} />}
    </WorkContext.Provider>
  );
}

function Detail({ item, today, onClose }: { item: Item; today: ISODate; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  const open = item.state === "todo" || item.state === "late";
  return (
    <dialog
      ref={ref}
      className={`nas detail s-${item.source}`}
      aria-labelledby="nas-detail-title"
      onClose={() => !ref.current?.open && onClose()}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="detail-in">
        <header>
          <p>
            <span className="tag">{item.label}</span>
            {open ? <span className={item.state === "late" ? "dday late" : "dday"}>{fmtDday(today, item.date)}</span> : item.state === "done" && <span className="dday">끝남</span>}
          </p>
          <button onClick={onClose} aria-label="닫기">
            <X size={22} />
          </button>
        </header>
        <h2 id="nas-detail-title">{item.title}</h2>
        {!item.end && <p className="when">{fmtMDW(item.date)}</p>}
        <dl>
          {item.facts.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        {item.note && <p className="note">{item.note}</p>}
        <a className="btn source" href={item.href} target="_blank" rel="noopener">
          {item.source === "birthday" ? "생일이벤트 사이트에서 열기" : "업체 관리에서 열기"}
          <ArrowUpRight size={17} aria-hidden="true" />
        </a>
      </div>
    </dialog>
  );
}
