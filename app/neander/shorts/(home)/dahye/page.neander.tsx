"use client";

// ============================================================
//  류다혜 업무 캘린더 — 한 달 달력 · 기한별 할 일 · 확인할 것 (components/neander/shorts/hub/Planner)
// ============================================================

import { Suspense } from "react";
import { PageShell } from "@/components/neander/ui";
import { Planner } from "@/components/neander/shorts/hub/Planner";

export default function DahyeCalendarPage() {
  // useSearchParams(?m=) 를 쓰는 화면은 Suspense 경계가 있어야 정적 빌드가 된다
  return (
    <PageShell width="wide">
      <Suspense>
        <Planner />
      </Suspense>
    </PageShell>
  );
}
