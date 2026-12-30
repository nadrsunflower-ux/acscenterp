import type { ReactNode } from "react";
import { WorkProvider } from "@/components/neander/shorts/hub/WorkProvider";
import "@/components/neander/shorts/hub/hub.css";

// 홈 · 류다혜 업무 관리 — 두 화면이 일정 한 벌(WorkProvider)을 나눠 쓴다. 화면을 옮겨도 다시 받지 않는다.
export default function HubLayout({ children }: { children: ReactNode }) {
  return <WorkProvider>{children}</WorkProvider>;
}
