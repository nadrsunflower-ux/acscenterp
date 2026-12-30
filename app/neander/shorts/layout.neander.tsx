import type { ReactNode } from "react";

// AI STUDIO 영역(/neander/shorts/*) 공통 레이아웃 (2026-12-26 개편).
// 탐색은 셸 사이드바가 AI STUDIO 워크스페이스 메뉴로 바뀌어 맡는다 (nav-config 의 SHORTS_NAV).
// 화면이 두 갈래라 자료도 따로 받는다 —
//   (home)   홈 · 류다혜 업무 관리 : 두 업무 사이트의 일정 (WorkProvider · api/neander/shorts/hub)
//   (studio) 연결 · AI 사용료   : AI STUDIO 자료 (ShortsProvider · ShortsGate — AI STUDIO 사용자만)
// data-nd-text="comfortable" — 공용 부품의 12px 꼬리 글씨를 13px 로 (neander.css). 상자는 만들지 않는다(contents).
export default function ShortsLayout({ children }: { children: ReactNode }) {
  return (
    <div data-nd-text="comfortable" className="contents">
      {children}
    </div>
  );
}
