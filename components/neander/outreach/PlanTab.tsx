"use client";

// 연간 계획 — 캠페인이 줄, 달이 칸. 보내는 달은 진하게(날짜), 행사 달은 연하게. 다음 해 6월까지 옆으로 이어진다
import { useState } from "react";
import { ChevronDown, CopyPlus, Plus } from "lucide-react";
import { Button, Card, EmptyState, FilterBar, FilterField, Icon, SegmentedControl, Select, TableScroll, cn, oneOf, useConfirm, useStickyState } from "@/components/neander/ui";
import { CAMPAIGN_STATUSES, CAMPAIGN_STATUS_LABEL, PRIORITIES, planMonths, type Campaign, type CampaignStatus, type Priority } from "@/lib/neander/outreach/model";
import { copyCampaigns } from "@/lib/neander/outreach/client";
import { AddCampaignDialog } from "./dialogs";
import { CampaignStatusBadge, useOutreach } from "./parts";

const NAMES: Record<Priority, string> = { A: "먼저 보낼 것", B: "여력이 되면", C: "골라서" };

export function PlanTab() {
  const o = useOutreach();
  const confirm = useConfirm();
  const { data, year } = o;
  const [priority, setPriority] = useStickyState<Priority | "all">("outreach.plan.priority", "all", oneOf(["all", ...PRIORITIES]));
  const [status, setStatus] = useStickyState<CampaignStatus | "all">("outreach.plan.status", "all", oneOf(["all", ...CAMPAIGN_STATUSES]));
  const [folded, setFolded] = useStickyState<Priority[]>("outreach.plan.folded", ["B", "C"], (v) => Array.isArray(v) && v.every((x) => PRIORITIES.includes(x)));
  const [adding, setAdding] = useState(false);
  const ofYear = data.campaigns.filter((c) => c.year === year);
  const list = ofYear.filter((c) => (priority === "all" || c.priority === priority) && (status === "all" || c.status === status));
  const months = planMonths(year, ofYear);
  const thisMonth = data.today.slice(0, 7);
  const years = [...new Set(months.map((m) => m.slice(0, 4)))].map((y) => ({ y, n: months.filter((m) => m.startsWith(y)).length }));

  return (
    <>
      <FilterBar className="mb-4" actions={
        <>
          <Button variant="secondary" size="sm" icon={CopyPlus} disabled={!ofYear.length} onClick={async () => {
            if (!(await confirm({ title: `${year}년 캠페인 ${ofYear.length}개를 ${year + 1}년으로 복사할까요?`, message: "보내는 날은 52주 뒤(같은 요일), 행사 달은 1년 뒤로 옮깁니다. 보낸 기록은 복사하지 않고, 이미 있는 캠페인은 건드리지 않습니다.", confirmLabel: "복사" }))) return;
            await o.run(() => copyCampaigns(ofYear.map((c) => c.id)), (r) => `${r.made.length}개를 복사했습니다.${r.skipped.length ? ` 이미 있는 ${r.skipped.length}개는 그대로 두었습니다.` : ""}`);
          }}>다음 해로 복사</Button>
          <Button size="sm" icon={Plus} onClick={() => setAdding(true)}>캠페인 추가</Button>
        </>
      }>
        <FilterField label="우선순위" as="div"><SegmentedControl ariaLabel="우선순위" value={priority} onChange={setPriority} options={[{ value: "all", label: "전체" }, ...PRIORITIES.map((p) => ({ value: p, label: p }))]} /></FilterField>
        <FilterField label="상태"><Select size="sm" className="w-[8rem]" value={status} onChange={(e) => setStatus(e.target.value as CampaignStatus | "all")}><option value="all">전체</option>{CAMPAIGN_STATUSES.map((s) => <option key={s} value={s}>{CAMPAIGN_STATUS_LABEL[s]}</option>)}</Select></FilterField>
      </FilterBar>
      <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[13px] text-nd-fg-2">
        <span className="flex items-center gap-1.5"><span className="h-4 w-7 rounded bg-[#256abf]" aria-hidden /> 보내는 달 (숫자는 날짜)</span>
        <span className="flex items-center gap-1.5"><span className="h-4 w-7 rounded bg-[#cde2fb]" aria-hidden /> 행사 달</span>
        <span>옆으로 밀면 {year + 1}년 6월까지 보입니다. 이름을 누르면 상세가 열립니다.</span>
      </div>
      {list.length === 0 ? <EmptyState title={ofYear.length ? "조건에 맞는 캠페인이 없습니다" : `${year}년 캠페인이 없습니다`} /> : (
        <Card padding="none" className="min-w-0 overflow-hidden">
          <TableScroll>
            <table className="w-full table-fixed border-collapse text-[14px]" style={{ minWidth: 176 + months.length * 58 }} aria-label={`${year}년 연간 계획`}>
              <thead>
                <tr className="bg-nd-sunken text-[13px] text-nd-fg-2">
                  <th rowSpan={2} scope="col" className="sticky left-0 z-10 w-[11rem] border-b border-r border-nd-line bg-nd-sunken px-3 text-left font-medium sm:w-[19rem] sm:pl-5">캠페인</th>
                  {years.map(({ y, n }) => <th key={y} colSpan={n} scope="colgroup" className="border-l border-nd-line px-2 pt-2 text-left font-semibold">{y}년</th>)}
                </tr>
                <tr className="bg-nd-sunken text-[13px] text-nd-fg-2">
                  {months.map((m) => <th key={m} scope="col" className={cn("border-b border-nd-line py-1.5 font-medium", m.endsWith("-01") && "border-l", m === thisMonth && "text-nd-accent-strong underline")}>{Number(m.slice(5))}월</th>)}
                </tr>
              </thead>
              {PRIORITIES.map((p) => {
                const rows = list.filter((c) => c.priority === p).sort((a, b) => (a.send1 ?? "9").localeCompare(b.send1 ?? "9"));
                if (!rows.length) return null;
                const open = priority !== "all" || !folded.includes(p);
                return (
                  <tbody key={p}>
                    <tr>
                      <th scope="rowgroup" className="sticky left-0 z-10 border-b border-r border-nd-line bg-nd-content p-0 text-left">
                        <button type="button" aria-expanded={open} disabled={priority !== "all"} onClick={() => setFolded((f) => (f.includes(p) ? f.filter((x) => x !== p) : [...f, p]))} className="flex w-full items-center gap-2 px-3 py-3 text-[14px] font-semibold sm:pl-5">
                          <Icon icon={ChevronDown} size={15} className={cn("shrink-0 text-nd-fg-3 transition-transform", !open && "-rotate-90")} />
                          {p} · {rows.length}개 <span className="hidden font-normal text-nd-fg-3 sm:inline">{NAMES[p]}</span>
                        </button>
                      </th>
                      <td colSpan={months.length} className="border-b border-nd-line" />
                    </tr>
                    {open && rows.map((c) => <Row key={c.id} c={c} months={months} />)}
                  </tbody>
                );
              })}
            </table>
          </TableScroll>
        </Card>
      )}
      <AddCampaignDialog open={adding} year={year} onClose={() => setAdding(false)} />
    </>
  );
}

function Row({ c, months }: { c: Campaign; months: string[] }) {
  const { openCampaign } = useOutreach();
  const closed = c.status === "done" || c.status === "skipped";
  return (
    <tr className="group cursor-pointer" onClick={() => openCampaign(c.id)}>
      <th scope="row" className="sticky left-0 z-10 border-b border-r border-nd-line bg-nd-content px-3 py-2.5 text-left font-normal group-hover:bg-nd-sunken sm:pl-5">
        <button type="button" className={cn("block text-left font-medium leading-snug hover:underline", closed && "text-nd-fg-3")} onClick={(e) => { e.stopPropagation(); openCampaign(c.id); }}>{c.season}</button>
        <span className="mt-1 flex flex-wrap items-center gap-1.5 text-[13px] text-nd-fg-3">{c.code}<CampaignStatusBadge value={c.status} />{!c.eventMonths.length && <span>행사 달 미정{c.eventWhen ? ` (${c.eventWhen})` : ""}</span>}</span>
      </th>
      {months.map((m) => {
        const days = [c.send1, c.send2].filter((d): d is string => !!d?.startsWith(m)).map((d) => Number(d.slice(8)));
        const event = c.eventMonths.includes(m);
        const label = [days.length && `${days.join("일, ")}일 보냄`, event && "행사 달"].filter(Boolean).join(" · ");
        return (
          <td key={m} title={label || undefined} className={cn("h-14 border-b border-nd-line p-1 text-center align-middle", m.endsWith("-01") && "border-l")}>
            {(days.length > 0 || event) && (
              <span className={cn("flex h-full min-h-[2.4rem] items-center justify-center rounded", event && "bg-[#cde2fb]", days.length > 0 && !event && "bg-[#256abf]", closed && "opacity-50")}>
                {days.length > 0 ? <span className="nd-num whitespace-nowrap rounded bg-[#256abf] px-0.5 py-0.5 text-[13px] font-semibold text-white">{days.join("·")}</span> : <span className="sr-only">행사</span>}
              </span>
            )}
          </td>
        );
      })}
    </tr>
  );
}
