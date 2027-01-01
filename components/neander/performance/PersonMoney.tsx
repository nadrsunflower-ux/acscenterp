"use client";

// ============================================================
//  한 사람의 금액 — 어느 사업, 어떤 유형, 어느 성과에서 왔나
// ------------------------------------------------------------
//  정산 화면에서 사람 금액을 누르면 뜬다. 네 사람 것을 네 사람이 모두 볼 수 있다.
// ============================================================
import { useMemo, type ReactNode } from "react";
import { Check, CircleDashed } from "lucide-react";
import { Dialog, EmptyState, Icon, cn } from "@/components/neander/ui";
import { verdictAt, wonOf } from "@/lib/neander/performance/engine";
import { BIZ, TYPES, TYPE_RULE, type Biz, type PerfType } from "@/lib/neander/performance/rules";
import { usePerf, writtenIn } from "./ctx";
import { BizName, KEEP, Who, monthName, pct, won } from "./parts";
import { useWindow } from "./place";

export function PersonMoney({ id, onClose }: { id: string; onClose: () => void }) {
  const { data, execOf, itemOf, openItem } = usePerf();
  useWindow(onClose);
  const s = data.settlement;
  const { rows, byType } = useMemo(() => {
    const at = new Map<string, number>();
    s.lines.filter((l) => l.who === id && l.points > 0).forEach((l) => at.set(l.item, (at.get(l.item) ?? 0) + wonOf(s.biz[l.biz], l.points)));
    const list = [...at].flatMap(([key, value]) => {
      const item = itemOf(key);
      const type = s.items[key]?.type ?? (item && verdictAt(item, data.month)?.type);
      return item && type ? [{ item, value, type, share: s.items[key]?.shares[id] }] : [];
    }).sort((a, b) => b.value - a.value || a.item.no - b.item.no);
    const types = new Map<PerfType, number>();
    list.forEach((r) => types.set(r.type, (types.get(r.type) ?? 0) + r.value));
    return { rows: list, byType: types };
  }, [s, id, itemOf, data.month]);
  const total = s.people[id]?.won ?? 0;
  const byBiz = s.people[id]?.byBiz ?? ({} as Record<Biz, number>);
  const left = rows.filter((r) => writtenIn(r.item) === data.month && !r.item.confirms[id]).length;
  return (
    <Dialog open size="lg" className={KEEP} onClose={onClose}
      title={<span className="flex flex-wrap items-baseline gap-x-3"><Who exec={execOf(id)} /><span className="nd-num">{won(total)}</span></span>}
      description={`${monthName(data.month)}에 ${rows.length}건에서 왔습니다.${left ? ` 그 가운데 본인이 아직 확인하지 않은 것이 ${left}건입니다.` : ""}`}>
      {!rows.length ? <EmptyState compact title="아직 점수가 난 성과가 없습니다" /> : (
        <div className="flex flex-col gap-6" data-nd-text="comfortable">
          <div className="grid gap-x-10 gap-y-6 sm:grid-cols-2">
            <Group title="사업마다">{BIZ.map((b) => <Line key={b} name={<BizName biz={b} />} value={byBiz[b] ?? 0} of={total} />)}</Group>
            <Group title="유형마다">{TYPES.filter((t) => byType.has(t)).sort((a, b) => byType.get(b)! - byType.get(a)!).map((t) => <Line key={t} name={TYPE_RULE[t].label} value={byType.get(t)!} of={total} />)}</Group>
          </div>
          <div>
            <h3 className="text-[15px] font-semibold text-nd-fg">성과마다</h3>
            <ul className="mt-2 divide-y divide-nd-line">
              {rows.map(({ item, value, share }) => {
                const ok = !!item.confirms[id];
                return (
                  <li key={item.id}>
                    <button type="button" onClick={() => { onClose(); openItem(item.id); }} className="-mx-2 flex w-[calc(100%+1rem)] items-start justify-between gap-4 rounded-nd-sm px-2 py-2.5 text-left hover:bg-nd-sunken">
                      <span className="min-w-0">
                        <span className="block text-[14px] leading-snug text-nd-fg">{item.title}</span>
                        <span className="mt-0.5 flex flex-wrap items-center gap-x-3 text-[13px] text-nd-fg-3">
                          {share !== undefined ? <span>몫 {pct(share, 0)}</span> : <span>이어진 일로 받음</span>}
                          <span className={cn("inline-flex items-center gap-1", ok && "text-nd-success-text")}><Icon icon={ok ? Check : CircleDashed} size={12} />{ok ? "본인 확인함" : "본인 확인 전"}</span>
                          {item.people.length === 1 && <span>혼자 적힌 성과</span>}
                        </span>
                      </span>
                      <span className="nd-num shrink-0 text-[14px] font-medium text-nd-fg">{won(value)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <p className="mt-3 text-[13px] leading-relaxed text-nd-fg-3">나누는 돈을 100원 단위로 맞추므로, 성과마다의 금액을 더한 것은 합계와 몇십 원 다를 수 있습니다.</p>
          </div>
        </div>
      )}
    </Dialog>
  );
}

const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <div><h3 className="text-[15px] font-semibold text-nd-fg">{title}</h3><ul className="mt-2.5 flex flex-col gap-2.5">{children}</ul></div>
);
const Line = ({ name, value, of }: { name: ReactNode; value: number; of: number }) => (
  <li className="text-[14px]">
    <span className="flex items-baseline justify-between gap-3"><span className={value > 0 ? "text-nd-fg" : "text-nd-fg-3"}>{name}</span><span className={cn("nd-num", value > 0 ? "text-nd-fg" : "text-nd-fg-3")}>{won(value)}</span></span>
    <span aria-hidden className="mt-1 block h-1 rounded-full bg-nd-fg/[.07]"><span className="block h-full rounded-full bg-nd-fg-2" style={{ width: `${of > 0 ? Math.min(100, (value / of) * 100) : 0}%` }} /></span>
  </li>
);
