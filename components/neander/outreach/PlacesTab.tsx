"use client";

// 보낼 곳 — 거래가 없는 후보 · 발주처 화면의 「영업할 곳」 · 기존 발주처를 한 명단으로. 후보를 발주처 목록에 미리 넣지 않는다
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ClipboardPaste, FileSpreadsheet, Plus } from "lucide-react";
import { Badge, Button, Card, Checkbox, Dialog, EmptyState, Field, FilterBar, FilterField, InlineNotice, Input, Money, SearchInput, SegmentedControl, Select, Table, TableScroll, Td, Th, Tr, oneOf, useStickyState, useToast } from "@/components/neander/ui";
import { KindBadge } from "@/components/neander/clients/parts";
import { normName } from "@/lib/neander/clients/model";
import { placeKey } from "@/lib/neander/outreach/model";
import { saveTarget } from "@/lib/neander/outreach/client";
import { AddToCampaignDialog, PasteDialog } from "./dialogs";
import { downloadPostList } from "./post";
import { Legal, VerdictBadge, dayText, placeVerdict, useOutreach, whoText } from "./parts";

const WHO = ["all", "target", "lead", "client"] as const;
const MAIL = ["all", "allow", "check", "block", "none"] as const;

export function PlacesTab() {
  const o = useOutreach();
  const toast = useToast();
  const { data } = o;
  const [q, setQ] = useState("");
  const [who, setWho] = useStickyState<(typeof WHO)[number]>("outreach.places.who", "all", oneOf(WHO));
  const [mail, setMail] = useStickyState<(typeof MAIL)[number]>("outreach.places.mail", "all", oneOf(MAIL));
  const [cid, setCid] = useStickyState<string>("outreach.places.campaign", "", (v) => typeof v === "string");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [dialog, setDialog] = useState<"add" | "paste" | "new" | null>(null);

  const codes = useMemo(() => {
    const m = new Map<string, Set<string>>();
    for (const s of data.sends) m.set(placeKey(s), (m.get(placeKey(s)) ?? new Set()).add(s.campaignId));
    return m;
  }, [data.sends]);
  // 지워진 캠페인이 필터에 남아 있으면 없는 셈 친다
  const camp = o.campaignOf(cid);
  const rows = useMemo(() => {
    const n = normName(q);
    return data.places.filter((p) => {
      if (who === "target" ? p.clientId : who === "lead" ? !p.lead : who === "client" ? !p.clientId || p.lead : false) return false;
      if (camp && !codes.get(p.key)?.has(camp.id)) return false;
      if (mail !== "all" && (placeVerdict(p, camp?.id)?.level ?? "none") !== mail) return false;
      return !n || [p.name, p.contact ?? "", ...(p.aliases ?? []), ...p.jobs.map((j) => j.event), ...p.emails.map((e) => e.address)].some((s) => normName(s).includes(n));
    });
  }, [data.places, q, who, mail, camp, codes]);
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [q, who, mail, cid]);
  const SIZE = 50;
  const shown = rows.slice((page - 1) * SIZE, page * SIZE);
  const chosen = data.places.filter((p) => picked.has(p.key));
  const allOn = rows.length > 0 && rows.every((p) => picked.has(p.key));
  const flip = (keys: string[], on: boolean) => setPicked((s) => { const x = new Set(s); keys.forEach((k) => (on ? x.add(k) : x.delete(k))); return x; });

  const excel = () => o.run(async () => {
    const empty = await downloadPostList(chosen, data.today, camp, data.settings.postBase);
    if (empty.length) toast.toast({ tone: "warning", duration: 12_000, message: `주소가 빈 곳 ${empty.length}곳은 「주소 없음」 시트에 따로 담았습니다 — ${empty.slice(0, 6).map((p) => p.name).join(", ")}${empty.length > 6 ? " 외" : ""}` });
    else toast.success(`${chosen.length}곳의 우편 명단을 내려받았습니다.`);
  });

  return (
    <>
      {data.unlinkedTrades.length > 0 && (
        <InlineNotice tone="warning" className="mb-3">
          발주처가 정해지지 않은 거래 {data.unlinkedTrades.length}건은 판정에 쓰지 못합니다 — {data.unlinkedTrades.slice(0, 6).map((t) => t.code).join(", ")}{data.unlinkedTrades.length > 6 && " 외"}.{" "}
          <Link href="/neander/clients#unlinked" className="font-medium underline">발주처 연결하기</Link>
        </InlineNotice>
      )}
      <FilterBar className="mb-4" actions={<><Button size="sm" variant="secondary" icon={ClipboardPaste} onClick={() => setDialog("paste")}>표 붙여넣기</Button><Button size="sm" icon={Plus} onClick={() => setDialog("new")}>후보 추가</Button></>}>
        <FilterField label="검색" htmlFor="outreach-q" className="w-full sm:w-auto"><SearchInput id="outreach-q" className="w-full sm:w-60" value={q} onValueChange={setQ} placeholder="이름 · 맡은 행사 · 메일" ariaLabel="받는 곳 검색" /></FilterField>
        <FilterField label="구분" as="div"><SegmentedControl ariaLabel="구분" value={who} onChange={setWho} options={[{ value: "all", label: "전체" }, { value: "target", label: "후보" }, { value: "lead", label: "영업할 곳" }, { value: "client", label: "발주처" }]} /></FilterField>
        <FilterField label="메일"><Select size="sm" className="w-[9rem]" value={mail} onChange={(e) => setMail(e.target.value as (typeof MAIL)[number])}><option value="all">전체</option><option value="allow">메일 가능</option><option value="check">확인 필요</option><option value="block">메일 막음</option><option value="none">주소 없음</option></Select></FilterField>
        <FilterField label="캠페인" className="w-full sm:w-auto"><Select size="sm" className="w-full sm:w-[15rem]" value={camp?.id ?? ""} onChange={(e) => setCid(e.target.value)}><option value="">전체</option>{data.campaigns.map((c) => <option key={c.id} value={c.id}>{c.code} {c.season}</option>)}</Select></FilterField>
      </FilterBar>

      <div className="mb-3 flex min-h-[2.25rem] flex-wrap items-center gap-2 text-[14px] text-nd-fg-2">
        <Checkbox label={`보이는 ${rows.length}곳 모두 고르기`} checked={allOn} disabled={!rows.length} onChange={(e) => flip(rows.map((p) => p.key), e.target.checked)} />
        {chosen.length > 0 && (
          <span className="ml-2 flex flex-wrap items-center gap-2">
            <b className="font-semibold text-nd-fg">{chosen.length}곳 고름</b>
            <Button size="sm" icon={Plus} onClick={() => setDialog("add")}>캠페인에 넣기</Button>
            <Button size="sm" variant="secondary" icon={FileSpreadsheet} onClick={excel}>우편 명단 엑셀</Button>
            <Button size="sm" variant="ghost" onClick={() => setPicked(new Set())}>고르기 풀기</Button>
          </span>
        )}
      </div>

      <Card padding="none" className="min-w-0">
        {rows.length === 0 ? <EmptyState className="m-4" title={data.places.length ? "조건에 맞는 곳이 없습니다" : "아직 보낼 곳이 없습니다"} /> : (
          <TableScroll>
            <Table stack size="md" minWidth={1080} aria-label="보낼 곳">
              <thead><tr><Th className="pl-5"><span className="sr-only">고르기</span></Th><Th>받는 곳</Th><Th>구분</Th><Th>맡은 행사 · 최근 거래</Th>{data.financeAccess && <Th align="right">추정 금액</Th>}<Th>메일 판정</Th><Th>우편 주소</Th><Th className="pr-5">넣은 캠페인</Th></tr></thead>
              <tbody>
                {shown.map((p) => {
                  const v = placeVerdict(p, camp?.id);
                  const money = p.jobs.reduce((a, j) => a + (j.budgetWon ?? 0), 0);
                  return (
                    <Tr key={p.key} className="cursor-pointer" onClick={() => o.openPlace(p.key)}>
                      <Td className="pl-5" onClick={(e) => e.stopPropagation()}><Checkbox aria-label={`${p.name} 고르기`} checked={picked.has(p.key)} onChange={(e) => flip([p.key], e.target.checked)} /></Td>
                      <Td className="max-w-[18rem]">
                        <button type="button" className="block max-w-full truncate text-left font-medium hover:underline" onClick={(e) => { e.stopPropagation(); o.openPlace(p.key); }}>{p.name}</button>
                        {p.fit && <span className="block truncate text-[13px] text-nd-fg-3" title={p.fit}>{p.fit}</span>}
                      </Td>
                      <Td><span className="flex gap-1.5"><Badge size="lg" tone={p.clientId && !p.lead ? "neutral" : "info"}>{whoText(p)}</Badge><KindBadge kind={p.kind} /></span></Td>
                      <Td className="max-w-[20rem] text-nd-fg-2">
                        {p.jobs[0] && <span className="block truncate" title={p.jobs.map((j) => j.event).join("\n")}>{p.jobs[0].event}{p.jobs[0].when && ` · ${p.jobs[0].when}`}{p.jobs.length > 1 && ` 외 ${p.jobs.length - 1}`}</span>}
                        {p.trade && p.trade.kind !== "none" && <span className="block truncate text-[13px]">{p.trade.code} {p.trade.name}{p.trade.kind === "running" ? " · 진행 중" : p.trade.end ? ` · ${dayText(p.trade.end, data.today)} 끝남` : ""}</span>}
                        {!p.jobs.length && (!p.trade || p.trade.kind === "none") && "—"}
                      </Td>
                      {data.financeAccess && <Td num className="whitespace-nowrap">{money ? <Money value={money} /> : "—"}</Td>}
                      <Td className="max-w-[20rem]">{v ? <><VerdictBadge value={v} /><span className="mt-1 block truncate text-[13px] text-nd-fg-3" title={v.reason}>{v.reason}</span></> : <span className="text-nd-fg-3">메일 주소 없음</span>}</Td>
                      <Td className="max-w-[14rem] truncate text-nd-fg-2">{p.address || <span className="text-nd-warning-text">비어 있음</span>}</Td>
                      <Td className="pr-5 text-nd-fg-2">{[...(codes.get(p.key) ?? [])].sort().join(", ") || "—"}</Td>
                    </Tr>
                  );
                })}
              </tbody>
            </Table>
          </TableScroll>
        )}
      </Card>
      {rows.length > SIZE && <div className="mt-3 flex items-center justify-center gap-3 text-[14px]"><Button size="sm" variant="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>이전</Button>{page} / {Math.ceil(rows.length / SIZE)}<Button size="sm" variant="secondary" disabled={page * SIZE >= rows.length} onClick={() => setPage(page + 1)}>다음</Button></div>}
      <Legal className="mt-3" />

      <AddToCampaignDialog open={dialog === "add"} places={[...picked]} onClose={() => setDialog(null)} onDone={() => setPicked(new Set())} />
      <PasteDialog open={dialog === "paste"} onClose={() => setDialog(null)} />
      <NewTarget open={dialog === "new"} onClose={() => setDialog(null)} />
    </>
  );
}

function NewTarget({ open, onClose }: { open: boolean; onClose: () => void }) {
  const o = useOutreach();
  const [name, setName] = useState("");
  const [event, setEvent] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setName(""); setEvent(""); } }, [open]);
  return (
    <Dialog open={open} onClose={onClose} title="후보 추가" description="거래가 생기기 전까지 발주처 목록에는 넣지 않습니다." footer={<><Button variant="secondary" onClick={onClose}>취소</Button><Button disabled={!name.trim() || busy} onClick={async () => {
      setBusy(true);
      const r = await o.run(() => saveTarget(null, { name, kind: "agency", jobs: event.trim() ? [{ event }] : [] }), "후보를 만들었습니다.");
      setBusy(false);
      if (r?.id) { onClose(); o.openPlace(`t:${r.id}`); }
    }}>만들기</Button></>}>
      <div data-nd-text="comfortable" className="flex flex-col gap-3">
        <Field label="회사명"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 가상기획" /></Field>
        <Field label="맡은 행사"><Input value={event} onChange={(e) => setEvent(e.target.value)} placeholder="예: 가상 봄꽃축제" /></Field>
      </div>
    </Dialog>
  );
}
