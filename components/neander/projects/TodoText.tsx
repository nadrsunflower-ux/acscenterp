"use client";

// ============================================================
//  남은 일 한 줄 — 글만큼 자라는 칸
// ------------------------------------------------------------
//  한 줄 입력칸(Input)이면 휴대폰에서 「견적 26-303(1,500만 · 부가」 처럼
//  뒤가 잘려 무슨 일인지 못 읽었다 (2026-12-21). 글 칸으로 감되, 남은 일은
//  한 줄짜리라 엔터는 줄바꿈 대신 입력을 마친다(칸에서 나간다).
// ============================================================

import { useEffect, useLayoutEffect, useRef } from "react";
import { Textarea, cn, fitTextarea } from "@/components/neander/ui";

export function TodoText({
  value,
  onChange,
  size = "md",
  className,
  "aria-label": ariaLabel,
}: {
  value: string;
  onChange: (text: string) => void;
  size?: "sm" | "md";
  className?: string;
  "aria-label"?: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    if (ref.current) fitTextarea(ref.current, { border: true });
  }, [value]);
  // 폭이 바뀌면(화면 돌림 · 패널 열기) 줄 수가 달라진다
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => fitTextarea(el, { border: true }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <Textarea
      ref={ref}
      rows={1}
      size={size}
      value={value}
      aria-label={ariaLabel}
      onChange={(e) => onChange(e.target.value.replace(/\n+/g, " "))}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.nativeEvent.isComposing) {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      className={cn("!min-h-0 resize-none overflow-hidden !leading-snug", className)}
    />
  );
}
