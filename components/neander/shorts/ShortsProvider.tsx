"use client";

// ============================================================
//  AI STUDIO 자료 — 연결 · AI 사용료 화면이 나눠 쓰는 한 벌 (api/neander/shorts/data)
// ------------------------------------------------------------
//  처음 들어올 때 한 번, 창에 돌아올 때 다시 받는다. 받는 동안에도 앞서 받은 사본을
//  그대로 보여 준다 (화면이 깜빡이지 않게).
//
//  2026-12-26 — 영상 · 소재 · 업체 · 게시 화면을 걷어 내면서 자료도 줄였다:
//  나(me) · 관리자인가 · 내 키 상태(profiles) · 내 게시 계정(accounts — 쿠팡 채널 아이디가 붙은 곳) · 서버 연결 상태.
//  프로젝트(space) · 「보기」 고르기도 함께 없앴다 — 남은 자료는 모두 기본 프로젝트(원래 컬렉션)에 있다.
// ============================================================

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useAppData } from "@/components/neander/app-data";
import { shortsGet } from "@/lib/neander/shorts/client";
import type { AccountView, IntegrationStatus, ProfileView } from "@/lib/neander/shorts/types";

export interface ShortsData {
  me: string;
  admin: boolean;
  profiles: ProfileView[];
  accounts: AccountView[];
  status: IntegrationStatus;
}

interface Ctx {
  data: ShortsData | null;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  /** 이메일 → ERP 팀원 이름 (없으면 이메일 앞부분) */
  nameOf: (email: string) => string;
}

const ShortsContext = createContext<Ctx | null>(null);
let cache: ShortsData | null = null;

export function ShortsProvider({ children }: { children: ReactNode }) {
  const { members } = useAppData();
  const [data, setData] = useState<ShortsData | null>(cache);
  const [loading, setLoading] = useState(cache === null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const d = await shortsGet<ShortsData>("data");
      cache = d;
      setData(d);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "AI STUDIO 자료를 불러오지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refresh]);

  const nameOf = useCallback(
    (email: string) => members.find((m) => (m.email ?? "").toLowerCase() === email.toLowerCase())?.name ?? (email === "company" ? "회사 공용" : email.split("@")[0]),
    [members],
  );

  const value = useMemo(() => ({ data, loading, error, refresh, nameOf }), [data, loading, error, refresh, nameOf]);
  return <ShortsContext.Provider value={value}>{children}</ShortsContext.Provider>;
}

export function useShorts(): Ctx {
  const c = useContext(ShortsContext);
  if (!c) throw new Error("useShorts 는 ShortsProvider 안에서만 씁니다.");
  return c;
}
