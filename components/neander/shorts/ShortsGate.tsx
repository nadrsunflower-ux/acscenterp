"use client";

// 자료를 받기 전 · 권한이 없을 때 · 받다 실패했을 때를 한 곳에서 (화면마다 되풀이하지 않게)
// (2026-12-26 — 프로젝트 고르기 · 「보기」 · 프로젝트 띠 · 모바일 하단 메뉴는 그 화면들과 함께 걷어 냈다)
import { useEffect, type ReactNode } from "react";
import { Lock } from "lucide-react";
import { Button, EmptyState, ErrorState, LoadingState } from "@/components/neander/ui";
import { useShorts } from "./ShortsProvider";

/**
 * 창 · 팝업도 13px 이상으로 — 창(Dialog)은 body 로 올라가 레이아웃의 data-nd-text 밖에 그려진다.
 * AI STUDIO 에 있는 동안만 body 에 켜고 떠나면 끈다 (다른 ERP 화면은 그대로).
 */
function useComfortableBody() {
  useEffect(() => {
    const b = document.body;
    const prev = b.dataset.ndText;
    b.dataset.ndText = "comfortable";
    return () => {
      if (prev === undefined) delete b.dataset.ndText;
      else b.dataset.ndText = prev;
    };
  }, []);
}

export function ShortsGate({ children }: { children: ReactNode }) {
  const { data, loading, error, refresh } = useShorts();
  useComfortableBody();
  if (loading && !data) return <LoadingState label="AI STUDIO 자료를 불러오는 중…" />;
  if (!data && error && /권한/.test(error)) {
    return <EmptyState icon={Lock} title="AI STUDIO 사용 권한이 없습니다" description={error} />;
  }
  if (!data) {
    return (
      <ErrorState
        title="AI STUDIO 자료를 불러오지 못했습니다"
        description={error ?? "잠시 뒤 다시 시도해 주세요."}
        action={<Button variant="secondary" onClick={() => void refresh()}>다시 불러오기</Button>}
      />
    );
  }
  return <>{children}</>;
}
