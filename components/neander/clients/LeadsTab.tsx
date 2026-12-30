"use client";

// ============================================================
//  영업할 곳 — 아직 거래하지 않은 회사 (발주처 목록과 따로 둔다)
// ------------------------------------------------------------
//  LeadsTab      발주처 화면의 탭 — 전화할 순서대로 · 등급 · 달 · 연락했는지로 거른다
//  LeadSummary   회사 화면 맨 위 — 전화번호 · 제안할 행사 · 「발주처로 옮기기」
//  LeadFields    회사 화면 › 제안 자료 탭 — 등급 · 전화할 달 · 제안할 행사 고치기
//  모양 · 규칙은 lib/neander/clients/model.ts 의 ClientLead.
// ============================================================
import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Building2, ChevronRight, Phone, SearchX, TriangleAlert } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  FilterBar,
  FilterField,
  FormRow,
  Icon,
  Input,
  SearchInput,
  SectionHeader,
  SegmentedControl,
  Select,
  Table,
  TableScroll,
  Td,
  Th,
  Tr,
  buttonClass,
  useConfirm,
  useToast,
  type Tone,
} from "@/components/neander/ui";
import { forgetClientOptions, shortDate } from "@/components/neander/clients/parts";
import { LEAD_GRADES, LEAD_GRADE_LABEL, normName, type ClientDoc, type ClientLead, type LeadGrade } from "@/lib/neander/clients/model";
import { promoteLead } from "@/lib/neander/clients/client";
import type { LeadRow } from "@/lib/neander/clients/server/service";

const GRADE_TONE: Record<LeadGrade, Tone> = { A: "success", B: "info", C: "neutral" };

function GradeBadge({ grade }: { grade: LeadGrade }) {
  return (
    <Badge tone={GRADE_TONE[grade]} size="lg">
      {grade} · {LEAD_GRADE_LABEL[grade]}
    </Badge>
  );
}

/** 「2027-02」 → 「2월」 (올해 · 내년이 아니면 연도까지) */
function monthText(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return y - new Date().getFullYear() > 1 ? `${y}년 ${m}월` : `${m}월`;
}

function PhoneLink({ phone }: { phone: string }) {
  return (
    <a href={`tel:${phone.replace(/[^\d+]/g, "")}`} onClick={(e) => e.stopPropagation()} className="whitespace-nowrap font-medium text-nd-fg hover:underline">
      {phone}
    </a>
  );
}

// ---- 탭 -----------------------------------------------------------------

type Done = "all" | "todo" | "done";

export function LeadsTab({ leads }: { leads: LeadRow[] }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [grade, setGrade] = useState<LeadGrade | "all">("all");
  /** all · first(먼저 걸 곳) · YYYY-MM */
  const [when, setWhen] = useState("all");
  const [done, setDone] = useState<Done>("all");

  const months = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of leads) if (l.month) m.set(l.month, (m.get(l.month) ?? 0) + 1);
    return [...m].sort(([a], [b]) => a.localeCompare(b));
  }, [leads]);
  const first = leads.filter((l) => l.order).length;

  const rows = useMemo(() => {
    const n = normName(q);
    return leads
      .filter((l) => grade === "all" || l.grade === grade)
      .filter((l) => when === "all" || (when === "first" ? !!l.order : l.month === when))
      .filter((l) => done === "all" || (done === "done") === !!l.lastContact)
      .filter((l) => !n || [l.name, l.event, l.phone, l.email].some((s) => normName(s).includes(n)));
  }, [leads, q, grade, when, done]);

  if (!leads.length)
    return <EmptyState icon={Building2} title="아직 영업할 곳이 없습니다" description="거래하기 전인 회사를 여기에 모아 둡니다. 발주처 목록에는 나오지 않습니다." />;

  return (
    <>
      <p className="mb-3 text-[14px] text-nd-fg-2">아직 거래하지 않은 회사입니다. 거래가 시작되면 회사를 열어 「발주처로 옮기기」를 누릅니다.</p>
      <FilterBar className="mb-4">
        <FilterField label="검색" htmlFor="leads-q" className="w-full max-w-full basis-full sm:w-auto sm:basis-auto">
          <SearchInput id="leads-q" className="w-full sm:w-64" value={q} onValueChange={setQ} placeholder="사명 · 행사 · 전화번호" ariaLabel="영업할 곳 검색" />
        </FilterField>
        <FilterField label="전화할 때" htmlFor="leads-when">
          <Select id="leads-when" size="sm" value={when} onChange={(e) => setWhen(e.target.value)}>
            <option value="all">전체</option>
            {first > 0 && <option value="first">먼저 걸 곳 ({first})</option>}
            {months.map(([m, n]) => (
              <option key={m} value={m}>
                {monthText(m)} ({n})
              </option>
            ))}
          </Select>
        </FilterField>
        <FilterField label="등급" as="div">
          <SegmentedControl size="sm" ariaLabel="등급" value={grade} onChange={setGrade} options={[{ value: "all", label: "전체" }, ...LEAD_GRADES.map((g) => ({ value: g, label: g }))]} />
        </FilterField>
        <FilterField label="연락" as="div">
          <SegmentedControl
            size="sm"
            ariaLabel="연락했는지"
            value={done}
            onChange={setDone}
            options={[
              { value: "all", label: "전체" },
              { value: "todo", label: "아직" },
              { value: "done", label: "연락함" },
            ]}
          />
        </FilterField>
        <span className="text-[13px] text-nd-fg-3">{rows.length}곳</span>
      </FilterBar>
      <Card padding="none" className="min-w-0">
        {rows.length === 0 ? (
          <EmptyState icon={SearchX} title="조건에 맞는 곳이 없습니다" className="m-4" />
        ) : (
          <TableScroll>
            <Table stack minWidth={1040} aria-label="영업할 곳 목록">
              <thead>
                <tr>
                  <Th sticky="left" className="pl-5">회사</Th>
                  <Th>전화할 때</Th>
                  <Th>전화</Th>
                  <Th>제안할 행사</Th>
                  <Th>등급</Th>
                  <Th>마지막 연락</Th>
                  <Th className="pr-5"><span className="sr-only">상세</span></Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((l) => {
                  const href = `/neander/clients/${l.id}#info`;
                  return (
                    <Tr key={l.id} className="cursor-pointer" onClick={() => router.push(href)} tabIndex={0} role="link" onKeyDown={(e) => e.key === "Enter" && router.push(href)}>
                      <Td sticky="left" className="py-3 pl-5">
                        <Link href={href} onClick={(e) => e.stopPropagation()} className="block max-w-[16rem] truncate font-medium text-nd-fg hover:underline">
                          {l.name}
                        </Link>
                        {l.clientId && <span className="block text-[13px] text-nd-accent-strong">이미 거래한 발주처</span>}
                      </Td>
                      <Td className="whitespace-nowrap py-3 text-nd-fg-2">
                        {l.month ? monthText(l.month) : "—"}
                        {l.order && <span className="ml-1.5 text-[13px] font-medium text-nd-accent-strong">먼저 {l.order}</span>}
                      </Td>
                      <Td className="py-3">{l.phone ? <PhoneLink phone={l.phone} /> : <span className="text-[13px] text-nd-fg-3">{l.email ? "메일만 있음" : "번호 없음"}</span>}</Td>
                      <Td className="max-w-[24rem] py-3">
                        <span className="block truncate" title={l.event}>{l.event ?? "—"}</span>
                        {l.warn && <span className="block truncate text-[13px] text-nd-warning-text" title={l.warn}>{l.warn}</span>}
                      </Td>
                      <Td className="py-3"><GradeBadge grade={l.grade} /></Td>
                      <Td className="max-w-[12rem] py-3">
                        {l.lastContact ? (
                          <>
                            <span className="text-nd-fg-2">{shortDate(l.lastContact.date)}</span>
                            <span className="block truncate text-[13px] text-nd-fg-3">{l.lastContact.what}</span>
                          </>
                        ) : (
                          <span className="text-nd-fg-4">아직</span>
                        )}
                      </Td>
                      <Td className="pr-5"><Icon icon={ChevronRight} size={16} className="text-nd-fg-3" /></Td>
                    </Tr>
                  );
                })}
              </tbody>
            </Table>
          </TableScroll>
        )}
      </Card>
    </>
  );
}

// ---- 회사 화면 -------------------------------------------------------------

export function LeadSummary({ client, lead, lastContact, onMoved }: { client: ClientDoc; lead: ClientLead; lastContact?: string; onMoved: () => Promise<void> }) {
  const toast = useToast();
  const ask = useConfirm();
  const [busy, setBusy] = useState(false);
  const phone = client.contacts?.find((p) => p.phone)?.phone;
  const move = async () => {
    if (!(await ask({ title: `「${client.name}」 발주처로 옮길까요?`, message: "영업할 곳 목록에서 빠지고 발주처 목록에 나옵니다. 메모 · 통화 기록은 그대로 남습니다.", confirmLabel: "옮기기" }))) return;
    setBusy(true);
    try {
      await promoteLead(client.id);
      forgetClientOptions();
      await onMoved();
      toast.success("발주처로 옮겼습니다.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "옮기지 못했습니다.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card as="section" aria-label="영업" padding="sm" className="mb-4">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[17px]">
            <Icon icon={Phone} size={16} className="text-nd-fg-3" />
            {phone ? <PhoneLink phone={phone} /> : <span className="text-nd-fg-3">전화번호 없음</span>}
            <GradeBadge grade={lead.grade} />
          </p>
          <p className="mt-1.5 text-[14px] text-nd-fg-2">
            {[lead.month && `${monthText(lead.month)}에 전화${lead.order ? ` · 먼저 걸 곳 ${lead.order}번` : ""}`, lead.event, lastContact ? `마지막 연락 ${shortDate(lastContact)}` : "아직 연락하지 않음"].filter(Boolean).join(" · ")}
          </p>
          {lead.warn && (
            <p className="mt-1.5 flex items-start gap-1.5 text-[14px] text-nd-warning-text">
              <Icon icon={TriangleAlert} size={15} className="mt-0.5 shrink-0" /> {lead.warn}
            </p>
          )}
        </div>
        {lead.clientId ? (
          <Link href={`/neander/clients/${lead.clientId}`} className={buttonClass("secondary", "md")}>
            <Icon icon={Building2} size={15} /> 거래한 기록 보기
          </Link>
        ) : (
          <Button variant="secondary" icon={Building2} disabled={busy} onClick={move}>
            발주처로 옮기기
          </Button>
        )}
      </div>
    </Card>
  );
}

export function LeadFields({ lead, onChange }: { lead: ClientLead; onChange: (lead: ClientLead) => void }) {
  const set = (patch: Partial<ClientLead>) => onChange({ ...lead, ...patch });
  return (
    <Card as="section" aria-label="영업 정보" padding="sm" className="xl:col-span-2">
      <SectionHeader title="영업" hint="영업할 곳 목록에 보이는 칸" />
      <FormRow className="sm:grid-cols-2 xl:grid-cols-[180px_170px_1fr_1fr]">
        <Field label="등급">
          <Select value={lead.grade} onChange={(e) => set({ grade: e.target.value as LeadGrade })}>
            {LEAD_GRADES.map((g) => (
              <option key={g} value={g}>{g} · {LEAD_GRADE_LABEL[g]}</option>
            ))}
          </Select>
        </Field>
        <Field label="전화할 달">
          <Input type="month" value={lead.month ?? ""} onChange={(e) => set({ month: e.target.value || undefined, order: undefined })} />
        </Field>
        <Field label="제안할 행사">
          <Input value={lead.event ?? ""} onChange={(e) => set({ event: e.target.value || undefined })} />
        </Field>
        <Field label="전화 전에 정할 것">
          <Input value={lead.warn ?? ""} onChange={(e) => set({ warn: e.target.value || undefined })} />
        </Field>
      </FormRow>
    </Card>
  );
}
