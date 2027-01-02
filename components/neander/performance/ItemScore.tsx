"use client";

// ============================================================
//  점수가 나온 계산 — 크기에서 시작해 한 칸씩 줄어드는 모양 그대로 (말과 차례는 lib/neander/performance/steps.ts)
// ============================================================
import { cn } from "@/components/neander/ui";
import type { ItemScore as Score } from "@/lib/neander/performance/engine";
import type { ItemView } from "@/lib/neander/performance/server/service";
import { monthName, num, stepsOf } from "@/lib/neander/performance/steps";
import { usePerf } from "./ctx";

export function ScoreSteps({ item, score }: { item: ItemView; score: Score }) {
  const { data, execOf, itemOf } = usePerf();
  const v = item.months[data.month].verdict;
  const steps = stepsOf(v, score, { m: monthName(data.month), nameOf: (id) => itemOf(id)?.title ?? "다른 성과", whoOf: (id) => execOf(id)?.name ?? "", booked: !!item.money?.projectId, counted: (id) => !!data.carry[id]?.root });
  const max = Math.max(...steps.map((s) => s.after), 0.01);
  return (
    <ol className="flex flex-col">
      {steps.map((s, i) => {
        const prev = i ? steps[i - 1].after : s.after;
        const lost = Math.max(0, prev - s.after);
        return (
          <li key={s.label} className={cn("grid grid-cols-[104px_minmax(0,1fr)_64px] items-center gap-x-3 py-2.5 sm:grid-cols-[128px_minmax(0,1fr)_72px]", s.strong && "my-1 rounded-nd-sm bg-nd-sunken px-2 max-sm:-mx-2 sm:-mx-2")}>
            <span className="text-[16px]">
              <span className={cn("block text-nd-fg", s.strong ? "font-extrabold" : "font-semibold")}>{s.label}</span>
              {s.op && <span className="nd-num block text-[15px] text-nd-fg-2">{s.op}</span>}
            </span>
            <span className="min-w-0">
              <span aria-hidden className="flex h-2 gap-[2px]">
                <span className={cn("h-full rounded-[3px]", s.strong ? "bg-nd-accent" : "bg-nd-fg-2")} style={{ width: `${(s.after / max) * 100}%` }} />
                {lost > 0 && <span className="h-full rounded-[3px] bg-nd-fg/[.1]" style={{ width: `calc(${(lost / max) * 100}% - 2px)` }} />}
              </span>
              {s.note && <span className="mt-1.5 block text-[15px] leading-snug text-nd-fg-2">{s.note}</span>}
            </span>
            <span className={cn("nd-num text-right text-[17px] text-nd-fg", s.strong ? "font-extrabold" : "font-semibold")}>{num(s.after)}</span>
          </li>
        );
      })}
    </ol>
  );
}
