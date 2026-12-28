"use client";

// ============================================================
//  AI STUDIO 홈 — 업무 폴더(생일이벤트 · GL 업체 관리 · 뷰클린 · 바비온)와 류다혜의 2주 일정
//  (예전 독립 사이트 neander-ai-studio 를 ERP 로 옮긴 것 · components/neander/shorts/hub)
// ============================================================

import { PageShell } from "@/components/neander/ui";
import { HubHome } from "@/components/neander/shorts/hub/HubHome";

export default function ShortsHomePage() {
  return (
    <PageShell width="wide">
      <HubHome />
    </PageShell>
  );
}
