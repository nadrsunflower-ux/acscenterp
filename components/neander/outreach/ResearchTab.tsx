"use client";

// 조사 자료 — 연도 · 조사일마다 따로 쌓인다. 검색 지수의 null 은 0 이 아니라 「자료 없음」
import { useEffect, useMemo, useState } from "react";
import { ExternalLink, Plus } from "lucide-react";
import { Badge, Button, Card, Dialog, EmptyState, Field, Icon, InlineNotice, Input, KpiItem, KpiStrip, Money, SegmentedControl, Select, Table, TableScroll, Td, Textarea, Th, Tr, cn, oneOf, rampColor, useConfirm, useStickyState } from "@/components/neander/ui";
import { useAppData } from "@/components/neander/app-data";
import { RESEARCH_KINDS, RESEARCH_LABEL, TABLE_HELP, type BidData, type DateRow, type DatesData, type FestivalData, type LawData, type OwnData, type ResearchDoc, type ResearchKind, type RulesData, type SeasonData } from "@/lib/neander/outreach/research";
import { urlIn } from "@/lib/neander/outreach/model";
import { addResearch, confirmDate } from "@/lib/neander/outreach/client";
import { HATCH } from "./CampaignSheet";
import { personOf, useOutreach } from "./parts";

const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);
const Source = ({ text, url }: { text?: string; url?: string }) => {
  const u = urlIn(url);
  return (text || u) ? <p className="text-[13px] text-nd-fg-3">출처: {u ? <a href={u} target="_blank" rel="noreferrer" className="text-nd-accent-strong hover:underline">{text ?? u} <Icon icon={ExternalLink} size={12} className="inline" /></a> : text}</p> : null;
};

export function ResearchTab() {
  const { data, year } = useOutreach();
  const [kind, setKind] = useStickyState<ResearchKind>("outreach.research.kind", "season", oneOf(RESEARCH_KINDS));
  const [adding, setAdding] = useState(false);
  const [pickedId, setPickedId] = useState("");
  const docs = data.research.filter((d) => d.kind === kind).sort((a, b) => b.year - a.year || b.surveyedAt.localeCompare(a.surveyedAt));
  const doc = docs.find((d) => d.id === pickedId) ?? docs.find((d) => d.year === year) ?? docs[0];
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="max-w-full overflow-x-auto"><SegmentedControl ariaLabel="자료 종류" value={kind} onChange={setKind} options={RESEARCH_KINDS.map((k) => ({ value: k, label: RESEARCH_LABEL[k] }))} /></div>
        {docs.length > 0 && <Select size="sm" className="w-[15rem]" aria-label="연도와 조사일" value={doc?.id} onChange={(e) => setPickedId(e.target.value)}>{docs.map((d) => <option key={d.id} value={d.id}>{d.year}년 자료 · {d.surveyedAt} 조사</option>)}</Select>}
        <Button size="sm" icon={Plus} className="ml-auto" onClick={() => setAdding(true)}>자료 넣기</Button>
      </div>
      {!doc ? <EmptyState title={`${RESEARCH_LABEL[kind]} 자료가 없습니다`} description="「자료 넣기」에서 JSON이나 표를 붙여 넣습니다." /> : (
        <>
          {doc.year !== year && <InlineNotice tone="warning">{year}년 자료가 없어 {doc.year}년 자료를 보여 줍니다.</InlineNotice>}
          <View doc={doc} />
        </>
      )}
      <AddDialog open={adding} kind={kind} onClose={() => setAdding(false)} onAdded={(id, k) => { setKind(k); setPickedId(id); }} />
    </div>
  );
}

function View({ doc }: { doc: ResearchDoc }) {
  switch (doc.kind) {
    case "season": return <Season d={doc.data} />;
    case "festivals": return <Festivals d={doc.data} />;
    case "bids": return <Bids d={doc.data} />;
    case "own": return <Own d={doc.data} />;
    case "dates": return <Dates id={doc.id} d={doc.data} />;
    case "law": return <Law d={doc.data} />;
    case "rules": return <Rules d={doc.data} />;
  }
}

/** 이 값부터 가장 진한 색 — 한두 달의 큰 값이 나머지를 모두 옅게 만들지 않게 */
const SEASON_MAX = 250;

function Season({ d }: { d: SeasonData }) {
  return (
    <>
      <InlineNotice>
        <b>주제끼리 비교하면 안 됩니다.</b> 주제마다 1년 평균을 100으로 맞춘 값이라, 옆으로(어느 달이 많은지)만 견줄 수 있고 위아래로(어느 주제가 큰지)는 견줄 수 없습니다. 빗금은 0이 아니라 <b>자료 없음</b>입니다.
      </InlineNotice>
      <Card padding="none" className="min-w-0 overflow-hidden">
        <TableScroll>
          <table className="w-full min-w-[960px] table-fixed border-collapse text-[14px]" aria-label="주제별 월 검색 지수">
            <thead><tr className="bg-nd-sunken text-[13px] text-nd-fg-2"><th scope="col" className="sticky left-0 z-10 w-[9.5rem] bg-nd-sunken px-3 py-2 text-left font-medium sm:w-[16rem] sm:pl-5">주제</th>{MONTHS.map((m) => <th key={m} scope="col" className="px-1 font-medium">{m}월</th>)}<th scope="col" className="w-[7rem] whitespace-nowrap px-3 text-right font-medium sm:pr-5">1년 전보다</th></tr></thead>
            <tbody>
              {d.rows.map((r) => (
                <tr key={r.topic}>
                  <th scope="row" title={r.keywords?.join(", ")} className="sticky left-0 z-10 border-t border-nd-line bg-nd-content px-3 py-1.5 text-left font-medium sm:pl-5">{r.topic}{r.index.includes(null) && <span className="block text-[13px] font-normal text-nd-fg-3">{r.index.filter((v) => v !== null).length}달만 있음</span>}</th>
                  {r.index.map((v, i) => v === null
                    ? <td key={i} className="border border-nd-content text-center text-[13px] text-nd-fg-3" style={{ background: HATCH }} title="자료 없음"><span className="sr-only">자료 없음</span></td>
                    : <td key={i} className={cn("nd-num border border-nd-content py-2 text-center text-[13px]", v / SEASON_MAX >= 0.58 ? "text-white" : v > 0 ? "text-nd-fg" : "text-nd-fg-2")} style={{ background: rampColor(v, SEASON_MAX) }}>{Math.round(v)}</td>)}
                  <td className="nd-num whitespace-nowrap border-t border-nd-line px-3 text-right text-nd-fg-2 sm:pr-5">{r.yoyPct === null || r.yoyPct === undefined ? "—" : `${r.yoyPct > 0 ? "+" : ""}${Math.round(r.yoyPct)}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </Card>
      <div className="flex flex-col gap-1 text-[13px] text-nd-fg-3">{d.window && <p>기간: {d.window}</p>}{d.how && <p>{d.how}</p>}<Source text={d.source} url={d.url} /></div>
    </>
  );
}

function Festivals({ d }: { d: FestivalData }) {
  const max = Math.max(...d.byMonth, 1);
  const total = d.byMonth.reduce((a, b) => a + b, 0);
  return (
    <Card>
      <p className="mb-4 text-[14px] text-nd-fg-2">{d.total !== undefined && `전체 ${d.total.toLocaleString("ko-KR")}건 · `}달마다 여는 축제 수 (합 {total.toLocaleString("ko-KR")}건)</p>
      <ul className="flex flex-col gap-2" aria-label="지역축제 월별 분포">
        {d.byMonth.map((n, i) => (
          <li key={i} className="flex items-center gap-3 text-[14px]"><span className="w-9 shrink-0 text-right text-nd-fg-2">{i + 1}월</span><span className="h-6 min-w-0 flex-1"><span className="block h-full rounded-r bg-[#3987e5]" style={{ width: `${(n / max) * 100}%` }} /></span><span className="nd-num w-14 shrink-0 text-right">{n.toLocaleString("ko-KR")}</span></li>
        ))}
      </ul>
      <div className="mt-4 flex flex-col gap-1">{d.how && <p className="text-[13px] text-nd-fg-3">{d.how}</p>}<Source text={d.source} url={d.url} /></div>
    </Card>
  );
}

function Bids({ d }: { d: BidData }) {
  return (
    <>
      <KpiStrip columns={3}>
        <KpiItem label="입찰 결과" value={d.count.toLocaleString("ko-KR")} unit="건" hint={d.period} />
        {d.failed !== undefined && <KpiItem label="유찰" value={d.failed.toLocaleString("ko-KR")} unit="건" hint={d.count ? `${Math.round((d.failed / d.count) * 100)}%` : undefined} />}
        {d.amountWon !== undefined && <KpiItem label="추정 금액 합" value={<Money value={d.amountWon} />} />}
      </KpiStrip>
      <Card>
        {d.note && <p className="mb-2 text-[14px] text-nd-fg-2">{d.note}</p>}
        <Source text={d.source} />
        {!!d.urls?.length && <ul className="mt-2 flex flex-col gap-1 text-[14px]">{d.urls.map((u) => { const x = urlIn(u); return <li key={u} className="break-all">{x ? <a href={x} target="_blank" rel="noreferrer" className="text-nd-accent-strong hover:underline">{u}</a> : u}</li>; })}</ul>}
      </Card>
    </>
  );
}

function Own({ d }: { d: OwnData }) {
  const part = (p: NonNullable<OwnData["under2w"]>) => [p.cancelled !== undefined && `취소 ${p.cancelled}`, p.done !== undefined && `진행함 ${p.done}`, p.planning !== undefined && `아직 진행 전 ${p.planning}`].filter(Boolean).join(" · ");
  return (
    <>
      <KpiStrip columns={4}>
        {d.leadWeeksMedian !== undefined && <KpiItem label="문의부터 행사까지 (가운데 값)" value={d.leadWeeksMedian} unit="주" hint={d.leadSample ? `${d.leadSample}건` : undefined} />}
        {d.under2w && <KpiItem label="2주 안에 하는 문의" value={d.under2w.n} unit="건" hint={part(d.under2w)} />}
        {d.over4w && <KpiItem label="4주 넘게 남은 문의" value={d.over4w.n} unit="건" hint={part(d.over4w)} />}
        {d.december && <KpiItem label="12월 문의" value={d.december.inquiries} unit="건" hint={`수주 ${d.december.won}건`} />}
      </KpiStrip>
      <Card>{d.note && <p className="mb-2 text-[14px] leading-relaxed text-nd-fg-2">{d.note}</p>}<Source text={d.source} /></Card>
    </>
  );
}

function Dates({ id, d }: { id: string; d: DatesData }) {
  const o = useOutreach();
  const { members } = useAppData();
  const confirm = useConfirm();
  const [row, setRow] = useState<DateRow | null>(null);
  const rows = [...d.rows].sort((a, b) => a.start.localeCompare(b.start));
  const left = rows.filter((r) => !r.confirmed).length;
  return (
    <>
      {left > 0 && <InlineNotice tone="warning">{rows.length}개 가운데 {left}개는 아직 확인하지 않은 날짜입니다. 보내는 날을 정하기 전에 공식 자료로 확인해 주세요.</InlineNotice>}
      <Card padding="none" className="min-w-0">
        <TableScroll>
          <Table stack size="md" minWidth={820} aria-label="일정">
            <thead><tr><Th className="pl-5">일정</Th><Th>날짜</Th><Th>확인</Th><Th className="pr-5"><span className="sr-only">동작</span></Th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const u = urlIn(r.confirmedUrl) ?? urlIn(r.url);
                return (
                  <Tr key={r.id}>
                    <Td className="pl-5 font-medium">{r.name}{u && <a href={u} target="_blank" rel="noreferrer" className="ml-2 whitespace-nowrap text-[13px] font-normal text-nd-accent-strong hover:underline">주소 열기</a>}</Td>
                    <Td className="nd-num whitespace-nowrap">{r.start}{r.end !== r.start && ` ~ ${r.end}`}</Td>
                    <Td><Badge size="lg" dot tone={r.confirmed ? "success" : "warning"}>{r.confirmed ? "확인함" : "확인 필요"}</Badge>{r.confirmedDate && <span className="ml-2 text-[13px] text-nd-fg-3">{r.confirmedDate} {personOf(r.confirmedBy, members)}</span>}</Td>
                    <Td className="pr-5 text-right">
                      {r.confirmed
                        ? <Button size="sm" variant="ghost" onClick={async () => { if (await confirm({ title: "「확인 필요」로 되돌릴까요?", message: "남겨 둔 확인한 날과 주소를 비웁니다.", confirmLabel: "되돌리기" })) await o.run(() => confirmDate({ id, rowId: r.id, confirmed: false })); }}>되돌리기</Button>
                        : <Button size="sm" variant="soft" onClick={() => setRow(r)}>확인하기</Button>}
                    </Td>
                  </Tr>
                );
              })}
            </tbody>
          </Table>
        </TableScroll>
      </Card>
      {d.note && <p className="text-[13px] text-nd-fg-3">{d.note}</p>}
      <ConfirmDate id={id} row={row} onClose={() => setRow(null)} />
    </>
  );
}

function ConfirmDate({ id, row, onClose }: { id: string; row: DateRow | null; onClose: () => void }) {
  const o = useOutreach();
  const [v, setV] = useState({ start: "", end: "", url: "", date: "" });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (row) setV({ start: row.start, end: row.end, url: urlIn(row.url) ?? "", date: o.data.today });
    // 창을 열 때만
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [row]);
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }));
  const ok = /^https?:\/\/\S+$/.test(v.url.trim()) && v.start && v.end && v.start <= v.end && v.date;
  return (
    <Dialog open={!!row} onClose={onClose} title={`일정 확인 — ${row?.name ?? ""}`} footer={<><Button variant="secondary" onClick={onClose}>취소</Button><Button disabled={!ok || busy} onClick={async () => {
      setBusy(true);
      if (await o.run(() => confirmDate({ id, rowId: row!.id, confirmed: true, ...v }), "확인한 날과 주소를 남겼습니다.")) onClose();
      setBusy(false);
    }}>확인함</Button></>}>
      <div data-nd-text="comfortable" className="grid gap-3 sm:grid-cols-2">
        <Field label="시작일"><Input type="date" value={v.start} onChange={set("start")} /></Field>
        <Field label="끝나는 날"><Input type="date" value={v.end} onChange={set("end")} /></Field>
        <Field label="확인한 주소" className="sm:col-span-2" hint="공식 자료의 주소"><Input value={v.url} onChange={set("url")} placeholder="https://" /></Field>
        <Field label="확인한 날"><Input type="date" max={o.data.today} value={v.date} onChange={set("date")} /></Field>
      </div>
    </Dialog>
  );
}

function Law({ d }: { d: LawData }) {
  return (
    <Card>
      <ul className="flex list-disc flex-col gap-2 pl-5 text-[14px] leading-relaxed">{d.facts.map((f, i) => <li key={i}>{f}</li>)}</ul>
      {d.caution && <InlineNotice tone="warning" className="mt-4">{d.caution}</InlineNotice>}
      <div className="mt-3"><Source text={[d.source, d.published].filter(Boolean).join(" · ")} url={d.url} /></div>
    </Card>
  );
}

function Rules({ d }: { d: RulesData }) {
  return (
    <Card padding="none" className="min-w-0">
      <TableScroll>
        <Table stack size="md" minWidth={900} aria-label="발송 규칙">
          <thead><tr><Th className="pl-5">방법</Th><Th>판단</Th><Th>조건</Th><Th className="pr-5">근거</Th></tr></thead>
          <tbody>{d.rows.map((r, i) => <Tr key={i}><Td className="pl-5 align-top font-medium">{r.method}</Td><Td className="align-top"><Badge size="lg" tone={/금지|안 함|않|막|불가/.test(r.use) ? "danger" : /조건|확인/.test(r.use) ? "warning" : "success"}>{r.use}</Badge></Td><Td className="align-top leading-relaxed">{r.condition}</Td><Td className="pr-5 align-top leading-relaxed text-nd-fg-2">{r.basis}</Td></Tr>)}</tbody>
        </Table>
      </TableScroll>
    </Card>
  );
}

/** 통째 JSON(research 아래에 종류가 있는 모양)도, 그 종류만 떼어 낸 JSON 도 받는다 */
function pickJson(kind: ResearchKind, raw: string): unknown {
  const j = JSON.parse(raw);
  if (Array.isArray(j)) return { rows: j };
  const box = j.research ?? j;
  const v = kind === "rules" ? j.rules ?? j : box[kind] ?? box;
  if (Array.isArray(v)) return { rows: v, note: kind === "dates" ? box.datesNote : undefined };
  return v;
}

function AddDialog({ open, kind: initial, onClose, onAdded }: { open: boolean; kind: ResearchKind; onClose: () => void; onAdded: (id: string, kind: ResearchKind) => void }) {
  const o = useOutreach();
  const [kind, setKind] = useState<ResearchKind>(initial);
  const [year, setYear] = useState("");
  const [day, setDay] = useState("");
  const [mode, setMode] = useState<"table" | "json">("table");
  const [raw, setRaw] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    setKind(initial);
    setYear(String(o.year));
    setDay(o.data.today);
    setRaw("");
    setError(null);
    // 창을 열 때만
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const table = !!TABLE_HELP[kind];
  const use = table ? mode : "json";
  const same = useMemo(() => o.data.research.some((d) => d.kind === kind && d.year === Number(year) && d.surveyedAt === day), [o.data.research, kind, year, day]);
  return (
    <Dialog open={open} onClose={onClose} size="lg" title="조사 자료 넣기" description="새 자료로 쌓이고, 지난 자료는 그대로 남습니다."
      footer={<><Button variant="secondary" onClick={onClose}>취소</Button><Button disabled={!raw.trim() || same || busy} onClick={async () => {
        setBusy(true);
        setError(null);
        try {
          let data: unknown;
          if (use === "json") {
            try { data = pickJson(kind, raw); } catch { throw new Error("JSON 모양이 아닙니다. 처음과 끝의 괄호까지 모두 붙여 넣었는지 확인해 주세요."); }
          }
          const r = await addResearch({ kind, year: Number(year), surveyedAt: day, ...(use === "json" ? { data } : { table: raw }) });
          await o.reload();
          onAdded(r.id, kind);
          onClose();
        } catch (e) {
          setError(e instanceof Error ? e.message : "넣지 못했습니다.");
        } finally {
          setBusy(false);
        }
      }}>넣기</Button></>}>
      <div data-nd-text="comfortable" className="flex flex-col gap-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="종류"><Select value={kind} onChange={(e) => setKind(e.target.value as ResearchKind)}>{RESEARCH_KINDS.map((k) => <option key={k} value={k}>{RESEARCH_LABEL[k]}</option>)}</Select></Field>
          <Field label="어느 해 계획에 쓰나"><Input type="number" min={2020} max={2100} value={year} onChange={(e) => setYear(e.target.value)} /></Field>
          <Field label="조사일" error={same ? "같은 날의 자료가 이미 있습니다" : undefined}><Input type="date" max={o.data.today} value={day} onChange={(e) => setDay(e.target.value)} /></Field>
        </div>
        {table && <SegmentedControl ariaLabel="넣는 방법" value={mode} onChange={setMode} options={[{ value: "table", label: "표 붙여넣기" }, { value: "json", label: "JSON" }]} />}
        <p className="text-[13px] text-nd-fg-2">{use === "table" ? `칸 차례: ${TABLE_HELP[kind]}` : "시드 파일과 같은 모양의 JSON을 붙여 넣으세요. 파일 전체를 붙여 넣으면 고른 종류만 꺼냅니다."}</p>
        <Textarea className="w-full font-mono" rows={10} aria-label="붙여 넣을 자료" value={raw} onChange={(e) => setRaw(e.target.value)} />
        {error && <p role="alert" className="text-[14px] text-nd-danger-text">{error}</p>}
      </div>
    </Dialog>
  );
}
