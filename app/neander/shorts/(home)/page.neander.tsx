"use client";

// ============================================================
//  AI STUDIO 홈 — 생일이벤트 업무 관리 · GL AI STUDIO 업체 관리 바로가기와 류다혜의 2주 일정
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
