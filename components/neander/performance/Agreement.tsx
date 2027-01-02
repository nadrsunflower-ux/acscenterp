"use client";

// ============================================================
//  심사 셋은 얼마나 달랐나 — 결론 한 문장, 심사마다 짜게 · 같게 · 후하게 본 수, 가장 크게 갈린 성과
// ============================================================
import { useMemo } from "react";
import { Card, EmptyState, SectionHeader, cn } from "@/components/neander/ui";
import { agreement } from "@/lib/neander/performance/agree";
import { JUDGES } from "@/lib/neander/performance/panel";
import { usePerf } from "./ctx";
import { num } from "./parts";

const SHOW = 5;

export function Agreement() {
  const { data, itemOf, openItem } = usePerf();
  const a = useMemo(() => agreement(data.items, data.settlement, JUDGES.map((j) => j.key)), [data.items, data.settlement]);
  const top = a.apart.filter((r) => r.gap > 0.05).slice(0, SHOW);
  return (
    <Card className="sm:px-7">
      <SectionHeader title="심사 셋은 얼마나 달랐나" />
      {!a.count ? <EmptyState compact title="아직 심사가 없습니다" /> : (
        <>
          <p className="text-[17px] font-bold leading-relaxed text-nd-fg">성과 {a.count}건 가운데 {a.close}건은 가장 짠 심사와 가장 후한 심사의 차이가 두 배를 넘지 않았습니다.</p>
          <p className="mt-1 text-[16px] leading-relaxed text-nd-fg-2">점수는 셋의 가운데 값으로 정해, 한 곳이 혼자 높이거나 낮출 수 없습니다.{a.again > 0 && ` 크게 갈린 ${a.again}건은 서로의 이유를 읽고 다시 매겼습니다.`}</p>
          <table className="mt-5 w-full table-fixed">
            <thead>
              <tr className="text-[15px] text-nd-fg-2 [&>th:first-child]:pl-0 [&>th]:pb-2 [&>th]:font-normal">
                <th className="w-[30%] text-left">가운데 값보다</th>{["더 짜게", "같게", "더 후하게"].map((t) => <th key={t} className="pl-4 text-left sm:pl-6">{t}</th>)}
              </tr>
            </thead>
            <tbody>
              {a.judges.map((j) => {
                const who = JUDGES.find((x) => x.key === j.key)!;
                const most = Math.max(j.hard, j.same, j.kind);
                return (
                  <tr key={j.key} className="border-t border-nd-line align-top [&>td:first-child]:pl-0 [&>td:last-child]:pr-0 [&>td]:py-3">
                    <td><span className="block text-[16px] font-bold text-nd-fg">{who.label}</span><span className="block text-[15px] text-nd-fg-2">{who.maker}</span></td>
                    {([["hard", j.hard], ["same", j.same], ["kind", j.kind]] as const).map(([k, n]) => (
                      <td key={k} className="pl-4 sm:pl-6">
                        <span className={cn("nd-num text-[17px] text-nd-fg", n === most ? "font-extrabold" : "font-medium")}>{n}건</span>
                        <span aria-hidden className="mt-1.5 block h-2 overflow-hidden rounded-[4px] bg-nd-fg/[.06]"><span className="block h-full rounded-[4px] bg-nd-fg-3" style={{ width: `${(n / a.count) * 100}%` }} /></span>
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {top.length > 0 && (
            <>
              <h3 className="mb-1 mt-7 text-[18px] font-extrabold leading-snug text-nd-fg">점수 차이가 가장 컸던 성과</h3>
              <div className="grid grid-cols-[repeat(4,minmax(0,1fr))] gap-x-3 text-right text-[15px] text-nd-fg-2 sm:grid-cols-[minmax(0,1fr)_repeat(4,64px)]">
                <span className="max-sm:hidden" />{JUDGES.map((j) => <span key={j.key}>{j.label}</span>)}<span className="font-bold text-nd-fg">정한 점수</span>
              </div>
              <ul className="mt-2 divide-y divide-nd-line border-t border-nd-line">
                {top.map((r) => (
                  <li key={r.id}>
                    <button type="button" onClick={() => openItem(r.id, top.map((x) => x.id))} className="group grid w-full grid-cols-[repeat(4,minmax(0,1fr))] items-center gap-x-3 gap-y-1 py-3 text-right sm:grid-cols-[minmax(0,1fr)_repeat(4,64px)]">
                      <span className="col-span-4 text-left text-[16px] leading-snug text-nd-fg group-hover:underline sm:col-span-1">{itemOf(r.id)?.title}</span>
                      {JUDGES.map((j) => <span key={j.key} className="nd-num text-[16px] text-nd-fg-2">{r.solo[j.key] === undefined ? "–" : num(r.solo[j.key])}</span>)}
                      <span className="nd-num text-[17px] font-extrabold text-nd-fg">{num(data.settlement.items[r.id]?.points ?? 0)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </Card>
  );
}
