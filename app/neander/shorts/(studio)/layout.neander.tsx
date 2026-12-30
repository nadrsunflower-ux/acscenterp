import type { ReactNode } from "react";
import { ShortsProvider } from "@/components/neander/shorts/ShortsProvider";
import { ShortsGate } from "@/components/neander/shorts/ShortsGate";

// 연결 · AI 사용료 — AI STUDIO 자료는 ShortsProvider 가 한 번 받아 두 화면이 나눠 쓴다.
// 권한 없음 · 받는 중 · 실패는 ShortsGate 가 한 곳에서.
export default function StudioLayout({ children }: { children: ReactNode }) {
  return (
    <ShortsProvider>
      <ShortsGate>{children}</ShortsGate>
    </ShortsProvider>
  );
}
