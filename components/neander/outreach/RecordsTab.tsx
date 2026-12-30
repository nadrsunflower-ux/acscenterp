"use client";

// 기록과 성과 — 표본이 10곳 미만이면 비율 대신 건수만
import { useMemo } from "react";
import { Card, EmptyState, FilterBar, FilterField, Money, SectionHeader, Select, Table, TableScroll, Td, Th, TotalRow, Tr, oneOf, useStickyState } from "@/components/neander/ui";
import { METHODS, METHOD_LABEL, RATE_MIN_SAMPLE, SEND_STATUSES, SEND_STATUS_LABEL, campaignStats, sendDay, type CampaignStats, type Method, type SendStatus } from "@/lib/neander/outreach/model";
import { SendLine } from "./SendLine";
import { MemberSelect, PriorityBadge, useOutreach } from "./parts";

const cell = (n: number, s: CampaignStats) => (
  <>{n}{s.showRate && <span className="ml-1.5 text-[13px] text-nd-fg-3">{Math.round((n / s.sent) * 100)}%</span>}</>
);

export function RecordsTab() {
  const o = useOutreach();
  const { data, year } = o;
  const [cid, setCid] = useStickyState<string>("outreach.records.campaign", "", (v) => typeof v === "string");
  const [status, setStatus] = useStickyState<SendStatus | "">("outreach.records.status", "", oneOf(["", ...SEND_STATUSES]));
  const [method, setMethod] = useStickyState<Method | "">("outreach.records.method", "", oneOf(["", ...METHODS]));
  const [who, setWho] = useStickyState<string>("outreach.records.who", "", (v) => typeof v === "string");
  const campaigns = data.campaigns.filter((c) => c.year === year);
  const rows = campaigns.map((c) => ({ c, s: campaignStats(data.sends.filter((x) => x.campaignId === c.id)), won: data.won[c.id] })).filter((r) => r.s.planned + r.s.sent > 0 || r.won).sort((a, b) => a.c.priority.localeCompare(b.c.priority) || a.c.code.localeCompare(b.c.code));
  const ids = new Set(campaigns.map((c) => c.id));
  // 합계는 캠페인마다 센 것을 더한다 — 한 곳에 두 캠페인을 보냈으면 두 번
  const sum = (f: (s: CampaignStats) => number) => rows.reduce((a, r) => a + f(r.s), 0);
  const total: CampaignStats = { planned: sum((s) => s.planned), sent: sum((s) => s.sent), reply: sum((s) => s.reply), quote: sum((s) => s.quote), won: sum((s) => s.won), rejected: sum((s) => s.rejected), refused: sum((s) => s.refused), showRate: sum((s) => s.sent) >= RATE_MIN_SAMPLE };
  const pick = ids.has(cid) ? cid : "";
  const list = useMemo(() => {
    const byId = new Map(data.campaigns.map((c) => [c.id, c]));
    return data.sends
      .filter((s) => byId.get(s.campaignId)?.year === year && (!pick || s.campaignId === pick) && (!status || s.status === status) && (!method || s.method === method) && (!who || s.assigneeId === who))
      .sort((a, b) => Number(a.status === "planned") - Number(b.status === "planned") || (a.status === "planned" ? 1 : -1) * (sendDay(a, byId.get(a.campaignId)) ?? "9").localeCompare(sendDay(b, byId.get(b.campaignId)) ?? "9"));
  }, [data, year, pick, status, method, who]);

  return (
    <div className="flex flex-col gap-5">
      <Card padding="none" as="section" aria-label="캠페인별 성과" className="min-w-0">
        <div className="px-5 pt-4"><SectionHeader size="lg" title="캠페인별 성과" hint={`곳 단위 · 보낸 곳이 ${RATE_MIN_SAMPLE}곳 미만이면 비율 없이 건수만`} /></div>
        {rows.length === 0 ? <EmptyState compact className="m-4 mt-0" title="아직 기록이 없습니다" /> : (
          <TableScroll>
            <Table stack size="md" minWidth={900} aria-label="캠페인별 성과">
              <thead><tr><Th className="pl-5">캠페인</Th><Th align="right">보낼 예정</Th><Th align="right">보낸 곳</Th><Th align="right">답장</Th><Th align="right">견적</Th><Th align="right">수주</Th><Th align="right">거절</Th><Th align="right">수신거부</Th><Th align="right" className={data.financeAccess ? "" : "pr-5"} title="프로젝트에 이 캠페인을 연결한 것">연결된 수주</Th>{data.financeAccess && <Th align="right" className="pr-5">수주 금액 (공급가액)</Th>}</tr></thead>
              <tbody>
                {rows.map(({ c, s, won }) => (
                  <Tr key={c.id} className="cursor-pointer" onClick={() => o.openCampaign(c.id)}>
                    <Td className="pl-5"><span className="flex items-center gap-2"><PriorityBadge value={c.priority} /><button type="button" className="text-left font-medium hover:underline" onClick={(e) => { e.stopPropagation(); o.openCampaign(c.id); }}>{c.code} {c.season}</button></span></Td>
                    <Td num>{s.planned}</Td><Td num>{s.sent}</Td><Td num>{cell(s.reply, s)}</Td><Td num>{cell(s.quote, s)}</Td><Td num>{cell(s.won, s)}</Td><Td num>{s.rejected}</Td><Td num>{s.refused}</Td>
                    <Td num className={data.financeAccess ? "" : "pr-5"}>{won ? `${won.projects}건` : "—"}</Td>
                    {data.financeAccess && <Td num className="pr-5">{won?.amount ? <Money value={won.amount} /> : "—"}</Td>}
                  </Tr>
                ))}
              </tbody>
              <tfoot><TotalRow>
                <Td className="pl-5 font-medium">합계</Td><Td num>{total.planned}</Td><Td num>{total.sent}</Td><Td num>{cell(total.reply, total)}</Td><Td num>{cell(total.quote, total)}</Td><Td num>{cell(total.won, total)}</Td><Td num>{total.rejected}</Td><Td num>{total.refused}</Td>
                <Td num className={data.financeAccess ? "" : "pr-5"}>{rows.reduce((a, r) => a + (r.won?.projects ?? 0), 0)}건</Td>
                {data.financeAccess && <Td num className="pr-5"><Money value={rows.reduce((a, r) => a + (r.won?.amount ?? 0), 0)} /></Td>}
              </TotalRow></tfoot>
            </Table>
          </TableScroll>
        )}
      </Card>

      <section aria-label="보낸 기록">
        <FilterBar className="mb-3">
          <FilterField label="캠페인" className="w-full sm:w-auto"><Select size="sm" className="w-full sm:w-[16rem]" value={pick} onChange={(e) => setCid(e.target.value)}><option value="">전체</option>{campaigns.map((c) => <option key={c.id} value={c.id}>{c.code} {c.season}</option>)}</Select></FilterField>
          <FilterField label="상태"><Select size="sm" className="w-[8rem]" value={status} onChange={(e) => setStatus(e.target.value as SendStatus | "")}><option value="">전체</option>{SEND_STATUSES.map((s) => <option key={s} value={s}>{SEND_STATUS_LABEL[s]}</option>)}</Select></FilterField>
          <FilterField label="방법"><Select size="sm" className="w-[7.5rem]" value={method} onChange={(e) => setMethod(e.target.value as Method | "")}><option value="">전체</option>{METHODS.map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}</Select></FilterField>
          <FilterField label="담당자"><MemberSelect emptyLabel="전체" className="w-[8.5rem]" value={who} onChange={(id) => setWho(id ?? "")} /></FilterField>
        </FilterBar>
        <Card padding="none">
          {list.length ? <ul className="divide-y divide-nd-line">{list.map((s) => <SendLine key={s.id} send={s} />)}</ul> : <EmptyState className="m-4" title="조건에 맞는 기록이 없습니다" />}
        </Card>
      </section>
    </div>
  );
}
