"use client";

// ============================================================
//  프로젝트 워크스페이스 — 재무 권한자 화면 (2026-12-05)
// ------------------------------------------------------------
//  재무 권한이 있으면 프로젝트 워크스페이스에서도 재무 › 프로젝트 손익과 같은 화면을 쓴다
//  — 계약금액 · 견적 · 계약 · 자료 · 입금 · 지출 · 인건비 · 이익 · 원장대조까지 보고 고친다.
//  재무 데이터는 여기 처음 들어올 때 받기 시작한다(재무 레이아웃과 같은 FinanceActivate).
//  재무 권한이 없는 팀원은 지금처럼 운영 화면(일정 · 장비 · 남은 일 · 메모)만 본다.
// ============================================================
import type { ReactNode } from "react";
import { FinanceActivate } from "@/components/neander/finance/FinanceProvider";
import { ErrorBanner } from "@/components/neander/finance/ErrorBanner";

export const PROJECTS_BASE = "/neander/projects";

export function FinanceView({ children }: { children: ReactNode }) {
  return (
    <>
      <FinanceActivate />
      <ErrorBanner />
      {children}
    </>
  );
}
