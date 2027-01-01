"use client";

// ============================================================
//  돈의 흐름 그림 — 왼쪽(사업 · 성과)에서 오른쪽(사람)으로
// ------------------------------------------------------------
//  띠의 굵기가 곧 원이다. 왼쪽을 누르면 사업 안으로 들어가거나 성과를 연다.
//  자리 계산은 lib/neander/performance/flow.ts. 좁은 화면은 부르는 쪽이 막대 목록으로 바꾼다.
// ============================================================
import { useLayoutEffect, useMemo, useState, type KeyboardEvent } from "react";
import { ChevronRight } from "lucide-react";
import { ChartTooltip, Icon, cn } from "@/components/neander/ui";
import { layoutFlow, ribbonPath, type FlowData, type FlowNode } from "@/lib/neander/performance/flow";
import { BIZ_ICON, Dot, pct, won } from "./parts";

const BAR = 12;
const LEFT_W = 236;
const RIGHT_W = 168;

/** 상자 너비를 따라간다 — 화면을 열어 둔 채 첫 점수가 들어와 상자가 나중에 생겨도 그때부터 잰다 */
export function useWidth<T extends HTMLElement>() {
  const [el, ref] = useState<T | null>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    ro.observe(el);
    setWidth(Math.round(el.clientWidth));
    return () => ro.disconnect();
  }, [el]);
  return [ref, width] as const;
}

type Focus = { kind: "node"; id: string } | { kind: "link"; from: string; to: string } | null;

export function FlowChart({ data, width, onPick, label }: { data: FlowData; width: number; onPick: (n: FlowNode) => void; label: string }) {
  const lay = useMemo(() => layoutFlow(data, { thick: 300, gapLeft: 12, gapRight: 22, minLeft: 40, minRight: 52 }), [data]);
  const [held, setFocus] = useState<Focus>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const x0 = LEFT_W + BAR;
  const x1 = width - RIGHT_W - BAR;
  const name = new Map([...data.left, ...data.right].map((n) => [n.id, n.label]));
  // 짚고 있던 성과가 심사 뒤 다른 사업으로 옮겨 가거나 빠졌으면 놓는다
  const focus = held && (held.kind === "node" ? [held.id] : [held.from, held.to]).every((id) => name.has(id)) ? held : null;
  const colorOf = new Map(data.right.map((n) => [n.id, n.color ?? "#475569"]));
  const lit = (from: string, to: string) => !focus || (focus.kind === "node" ? focus.id === from || focus.id === to : focus.from === from && focus.to === to);
  const show = (f: Focus, e: { clientX: number; clientY: number }) => {
    setFocus(f);
    setAt({ x: e.clientX, y: e.clientY });
  };
  const hide = () => {
    setFocus(null);
    setAt(null);
  };

  const tip = useMemo(() => {
    if (!focus) return null;
    if (focus.kind === "link") {
      const l = data.links.find((x) => x.from === focus.from && x.to === focus.to);
      const all = data.links.filter((x) => x.from === focus.from).reduce((n, x) => n + x.value, 0);
      return l ? { title: name.get(focus.from) ?? "", rows: [{ key: "v", label: name.get(focus.to) ?? "", color: colorOf.get(focus.to), value: `${won(l.value)} · ${pct(l.value / all)}` }] } : null;
    }
    const left = data.left.some((n) => n.id === focus.id);
    const rows = data.links.filter((l) => (left ? l.from : l.to) === focus.id);
    return {
      title: `${name.get(focus.id)} ${won(rows.reduce((n, r) => n + r.value, 0))}`,
      rows: (left ? rows : [...rows].sort((a, b) => b.value - a.value).slice(0, 6)).map((r) => ({ key: r.from + r.to, label: name.get(left ? r.to : r.from) ?? "", color: left ? colorOf.get(r.to) : undefined, value: won(r.value) })),
    };
    // 이름 · 색 표는 data 에서만 나온다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, data]);

  if (width < LEFT_W + RIGHT_W + 160) return null;
  return (
    <div className="relative" style={{ height: lay.height }} onMouseLeave={hide}>
      <svg width={width} height={lay.height} className="absolute inset-0" role="group" aria-label={label}>
        {lay.ribbons.map((r) => (
          <path
            key={`${r.from}>${r.to}`}
            d={ribbonPath(r, x0, x1)}
            fill={colorOf.get(r.to)}
            className="transition-[opacity,d] duration-500 ease-nd motion-reduce:transition-none"
            style={{ opacity: lit(r.from, r.to) ? (focus ? 0.5 : 0.26) : 0.07 }}
            onMouseMove={(e) => show({ kind: "link", from: r.from, to: r.to }, e)}
          />
        ))}
        {lay.left.map((n) => <rect key={n.id} x={LEFT_W} y={n.y} width={BAR} height={Math.max(n.value > 0 ? 1.5 : 0, n.h)} rx={2} className="fill-nd-fg-2 transition-all duration-500 ease-nd motion-reduce:transition-none" />)}
        {lay.right.map((n) => <rect key={n.id} x={width - RIGHT_W - BAR} y={n.y} width={BAR} height={Math.max(n.value > 0 ? 1.5 : 0, n.h)} rx={2} fill={n.color} className="transition-all duration-500 ease-nd motion-reduce:transition-none" />)}
      </svg>

      {lay.left.map((n) => {
        const can = !!(n.item || n.biz) && n.value > 0;
        const key = (e: KeyboardEvent) => {
          if (can && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            onPick(n);
          }
        };
        return (
          <div
            key={n.id}
            role={can ? "button" : undefined}
            tabIndex={can ? 0 : undefined}
            aria-label={can ? `${n.label} ${won(n.value)} — 열기` : undefined}
            onClick={() => can && onPick(n)}
            onKeyDown={key}
            onMouseMove={(e) => show({ kind: "node", id: n.id }, e)}
            onFocus={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              show({ kind: "node", id: n.id }, { clientX: r.left + r.width / 2, clientY: r.top });
            }}
            onBlur={hide}
            className={cn("group absolute left-0 flex items-center gap-2 rounded-nd-sm pr-3 text-left", can && "cursor-pointer hover:bg-nd-fg/[.04]")}
            style={{ top: n.top, height: n.slot, width: LEFT_W }}
          >
            {n.biz && !n.item && <Icon icon={BIZ_ICON[n.biz]} size={17} className="shrink-0 text-nd-fg-3" />}
            <span className="min-w-0 flex-1">
              <span className={cn("block text-nd-fg", n.item ? "line-clamp-1 text-[13px] leading-snug" : "truncate text-[14px] font-medium")}>{n.label}</span>
              <span className="nd-num block text-[13px] text-nd-fg-3">{n.value > 0 ? won(n.value) : "아직 심사한 성과가 없습니다"}</span>
            </span>
            {can && <Icon icon={ChevronRight} size={14} className="shrink-0 text-nd-fg-4 group-hover:text-nd-fg-2" />}
          </div>
        );
      })}
      {lay.right.map((n) => (
        <div
          key={n.id}
          tabIndex={0}
          aria-label={`${n.label} ${won(n.value)}`}
          onMouseMove={(e) => show({ kind: "node", id: n.id }, e)}
          onFocus={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            show({ kind: "node", id: n.id }, { clientX: r.left + r.width / 2, clientY: r.top });
          }}
          onBlur={hide}
          className="absolute right-0 flex flex-col justify-center rounded-nd-sm pl-3"
          style={{ top: n.top, height: n.slot, width: RIGHT_W }}
        >
          <span className="flex items-center gap-1.5 text-[14px] text-nd-fg"><Dot color={n.color ?? "#475569"} />{n.label}</span>
          <span className="nd-num text-[15px] font-semibold text-nd-fg">{won(n.value)}</span>
        </div>
      ))}
      <ChartTooltip at={tip ? at : null} title={tip?.title ?? ""} rows={tip?.rows ?? []} unit="" className="!max-w-[24rem]" />
    </div>
  );
}
