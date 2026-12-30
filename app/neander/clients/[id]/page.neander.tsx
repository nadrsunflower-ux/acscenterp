"use client";

// ============================================================
//  발주처 — 상세 (팀원 모두)
// ------------------------------------------------------------
//  탭 (주소 끝 해시)
//    소통 기록   메일 · 홈페이지 문의 · 손 기록(전화 · 미팅 · 카톡) · 견적 · 프로젝트 · 행사를 날짜순으로
//    프로젝트    이 발주처의 프로젝트 · 견적 — 연결 · 풀기
//    보낸 자료   우리가 보낸 메일의 첨부 · 보낸 견적
//    정보        사명 · 구분 · 도메인 · 담당자 · 정기 연락 · 메모 — 저장 버튼 없이 바로 저장
//  「연락하기」 는 서식으로 ERP 메일 초안을 만들어 메일 화면에서 연다. 보낸 메일은 소통 기록에 저절로 붙는다.
//  금액은 재무 권한자에게만 온다(서버가 싣지 않는다).
// ============================================================
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  CalendarDays,
  Check,
  FileText,
  FolderOpen,
  Globe,
  Link2,
  Lock,
  Mail,
  MailPlus,
  Paperclip,
  PenLine,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import {
  Badge,
  Button,
  Card,
  Checkbox,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  FormRow,
  Icon,
  IconButton,
  InlineNotice,
  Input,
  KpiItem,
  KpiStrip,
  LoadingState,
  Money,
  PageHeader,
  PageShell,
  SectionHeader,
  SegmentedControl,
  Select,
  Table,
  TableScroll,
  Tabs,
  Td,
  Textarea,
  Th,
  Tr,
  buttonClass,
  cn,
  useConfirm,
  useToast,
  type Tone,
} from "@/components/neander/ui";
import { useCrumbTail } from "@/components/neander/shell/context";
import { RichNoteEditor } from "@/components/neander/finance/RichNoteEditor";
import { LeadFields, LeadSummary } from "@/components/neander/clients/LeadsTab";
import { DueBadge, KindBadge, forgetClientOptions, shortDate, useHashTab } from "@/components/neander/clients/parts";
import {
  CLIENT_KINDS,
  CLIENT_KIND_LABEL,
  LOG_KINDS,
  LOG_KIND_LABEL,
  kstDate,
  kstToday,
  normName,
  shortId,
  type ClientContact,
  type ClientDoc,
  type ClientInput,
  type ClientKind,
  type LogKind,
  type TimelineItem,
} from "@/lib/neander/clients/model";
import {
  addClientLog,
  createClientDraft,
  deleteClient,
  draftHref,
  fetchClient,
  linkProjects,
  removeClientLog,
  saveClient,
  type ClientDetailView,
} from "@/lib/neander/clients/client";
import { PROJECT_STATUS_LABEL, type ProjectStatus } from "@/lib/neander/finance/project";
import { useProjects } from "@/lib/neander/projects/useProjects";

const TABS = ["timeline", "projects", "files", "info"] as const;
const AUTOSAVE_MS = 800;
const STATUS_TONE: Record<string, Tone> = { planning: "neutral", hold: "neutral", active: "accent", ongoing: "info", done: "success", cancelled: "danger" };

export default function ClientPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id ?? "";
  return <ClientDetail key={id} id={id} />;
}

function ClientDetail({ id }: { id: string }) {
  const router = useRouter();
  const [data, setData] = useState<ClientDetailView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, goTab] = useHashTab(TABS, "timeline");
  const [contacting, setContacting] = useState(false);
  useCrumbTail(data?.client.name);

  const load = useCallback(async () => {
    try {
      setError(null);
      setData(await fetchClient(id));
    } catch (e) {
      setError(e instanceof Error ? e.message : "발주처를 불러오지 못했습니다.");
    }
  }, [id]);
  useEffect(() => {
    void load();
  }, [load]);

  if (error && !data)
    return (
      <PageShell className="py-6">
        <ErrorState
          description={error}
          action={
            <Link href="/neander/clients" className={buttonClass("secondary", "md")}>
              <Icon icon={ArrowLeft} size={15} /> 발주처 목록
            </Link>
          }
        />
      </PageShell>
    );
  if (!data) return <LoadingState label="소통 기록을 모으는 중…" />;

  const c = data.client;
  const fin = data.financeAccess;
  const activeCount = data.projects.filter((p) => ["planning", "active", "ongoing"].includes(p.status)).length;

  return (
    <PageShell width="wide">
      <PageHeader
        title={c.name}
        titleSuffix={<KindBadge kind={c.kind} size="lg" />}
        description={[...(c.aliases ?? []), ...(c.domains ?? []), c.website].filter(Boolean).join(" · ") || undefined}
        className="mb-4"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link href={c.lead ? "/neander/clients#leads" : "/neander/clients"} className={buttonClass("secondary", "md")}>
              <Icon icon={ArrowLeft} size={15} /> {c.lead ? "영업할 곳" : "목록"}
            </Link>
            <Button icon={MailPlus} onClick={() => setContacting(true)}>
              연락하기
            </Button>
          </div>
        }
      />

      {data.due.length > 0 && (
        <Card padding="sm" className="mb-4 border-nd-warning/40">
          <ul className="flex flex-col gap-2" aria-label="연락할 때">
            {data.due.map((d, i) => (
              <li key={i} className="flex flex-wrap items-center gap-3 text-[14px]">
                <DueBadge item={d} />
                <span className="text-nd-fg-2">{d.label}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {c.lead ? <LeadSummary client={c} lead={c.lead} lastContact={data.stats.lastContact} onMoved={load} /> : <KpiStrip className="mb-4" columns={fin ? 6 : 4}>
        <KpiItem label="프로젝트" value={data.stats.projects} unit="건" hint={activeCount ? `진행 중 ${activeCount}` : undefined} />
        <KpiItem label="수주율" value={data.stats.rate === null ? "—" : `${Math.round(data.stats.rate * 100)}%`} hint={`수주 ${data.stats.won} · 취소 ${data.stats.lost} · 심사 중 · 보류 ${data.stats.open}`} />
        <KpiItem label="마지막 연락" value={data.stats.lastContact ? shortDate(data.stats.lastContact) : "—"} />
        <KpiItem
          label="다음 연락"
          value={c.cadence?.nextDate || c.cadence?.everyMonths ? (data.due[0] ? shortDate(data.due[0].date) : c.cadence?.nextDate ? shortDate(c.cadence.nextDate) : `${c.cadence?.everyMonths}개월마다`) : "—"}
          hint={c.cadence?.memo}
        />
        {fin && <KpiItem label="계약 합계 (공급가액)" value={data.stats.contractSum ? <Money value={data.stats.contractSum} /> : "—"} hint="수주한 프로젝트" />}
        {fin && <KpiItem label="보낸 견적 (공급가액)" value={data.stats.quotedSum ? <Money value={data.stats.quotedSum} /> : "—"} />}
      </KpiStrip>}

      <Tabs
        className="mb-4"
        ariaLabel="발주처 보기"
        value={tab}
        onChange={goTab}
        items={[
          { key: "timeline", label: "소통 기록", badge: data.timeline.length },
          { key: "projects", label: "프로젝트", badge: data.projects.length },
          { key: "files", label: "보낸 자료", badge: data.files.length },
          { key: "info", label: c.lead ? "제안 자료 · 담당자" : "정보 · 담당자" },
        ]}
      />

      {tab === "timeline" && <TimelineTab data={data} reload={load} />}
      {tab === "projects" && <ProjectsTab data={data} reload={load} />}
      {tab === "files" && <FilesTab data={data} />}
      {tab === "info" && (
        <InfoTab
          data={data}
          onSaved={(patch) => setData((d) => (d ? { ...d, client: { ...d.client, ...patch } as ClientDetailView["client"] } : d))}
          onDeleted={() => {
            forgetClientOptions();
            router.push(c.lead ? "/neander/clients#leads" : "/neander/clients");
          }}
        />
      )}

      <ContactDialog open={contacting} onClose={() => setContacting(false)} data={data} />
    </PageShell>
  );
}

// ---- 소통 기록 ----------------------------------------------------------------

const KIND_ICON: Record<TimelineItem["kind"], typeof Mail> = {
  mail: Mail,
  inquiry: Globe,
  log: PenLine,
  quote: FileText,
  project: FolderOpen,
  event: CalendarDays,
};

type Filter = "all" | "mail" | "log" | "work";
const FILTER_OF: Record<TimelineItem["kind"], Filter> = { mail: "mail", inquiry: "mail", log: "log", quote: "work", project: "work", event: "work" };

function TimelineTab({ data, reload }: { data: ClientDetailView; reload: () => Promise<void> }) {
  const toast = useToast();
  const ask = useConfirm();
  const [filter, setFilter] = useState<Filter>("all");
  const shown = data.timeline.filter((t) => filter === "all" || FILTER_OF[t.kind] === filter);
  const groups = useMemo(() => {
    const m = new Map<string, TimelineItem[]>();
    for (const t of shown) {
      const k = kstDate(t.at).slice(0, 7);
      m.set(k, [...(m.get(k) ?? []), t]);
    }
    return [...m];
  }, [shown]);

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
      <Card padding="none" className="min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-nd-line px-5 py-3">
          <SegmentedControl
            size="sm"
            ariaLabel="기록 거르기"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all", label: "전체" },
              { value: "mail", label: "메일 · 홈페이지" },
              { value: "log", label: "손 기록" },
              { value: "work", label: "견적 · 프로젝트" },
            ]}
          />
          <span className="text-[13px] text-nd-fg-3">{shown.length}건</span>
        </div>
        {shown.length === 0 ? (
          <EmptyState
            className="m-4"
            icon={Mail}
            title="아직 기록이 없습니다"
            description={
              data.keys.length
                ? `${data.keys.join(" · ")} 로 메일을 찾습니다. 오른쪽에서 통화 · 미팅을 적을 수 있습니다.`
                : "정보 탭에 담당자 메일 주소나 회사 도메인을 넣으면 주고받은 메일이 저절로 붙습니다."
            }
          />
        ) : (
          <div className="px-5 pb-4">
            {groups.map(([month, items]) => (
              <section key={month} aria-label={month}>
                <h3 className="sticky top-0 z-[1] -mx-5 bg-nd-content/95 px-5 pb-1.5 pt-4 text-[13px] font-semibold text-nd-fg-3 backdrop-blur">
                  {Number(month.slice(0, 4))}년 {Number(month.slice(5))}월
                </h3>
                <ol className="flex flex-col">
                  {items.map((t) => (
                    <TimelineRow
                      key={t.key}
                      t={t}
                      onRemove={
                        t.logId
                          ? async () => {
                              if (!(await ask({ title: "이 기록을 지울까요?", tone: "danger", confirmLabel: "지우기" }))) return;
                              try {
                                await removeClientLog(data.client.id, t.logId!);
                                await reload();
                              } catch (e) {
                                toast.error(e instanceof Error ? e.message : "지우지 못했습니다.");
                              }
                            }
                          : undefined
                      }
                    />
                  ))}
                </ol>
              </section>
            ))}
          </div>
        )}
      </Card>
      <LogForm clientId={data.client.id} onAdded={reload} />
    </div>
  );
}

function TimelineRow({ t, onRemove }: { t: TimelineItem; onRemove?: () => void }) {
  const d = new Date(t.at + 9 * 3600_000);
  const when = `${d.getUTCMonth() + 1}. ${d.getUTCDate()}.${t.dateOnly ? "" : ` ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`}`;
  const external = t.href?.startsWith("/neander/mail");
  const title = t.href ? (
    <Link href={t.href} className="font-medium text-nd-fg hover:underline">
      {t.title}
    </Link>
  ) : (
    <span className="font-medium text-nd-fg">{t.title}</span>
  );
  return (
    <li className="group flex gap-3 border-b border-nd-line py-3 last:border-b-0">
      <span className={cn("mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full", t.dir === "out" ? "bg-nd-accent-soft text-nd-accent-strong" : "bg-nd-sunken text-nd-fg-2")}>
        <Icon icon={KIND_ICON[t.kind]} size={15} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-[13px] text-nd-fg-3">{when}</span>
          {t.dir && <Badge tone={t.dir === "out" ? "accent" : "neutral"} size="lg">{t.dir === "out" ? "보냄" : "받음"}</Badge>}
          {t.logKind && <Badge size="lg">{LOG_KIND_LABEL[t.logKind]}</Badge>}
          {title}
          {t.amount !== undefined && <Money value={t.amount} className="text-[14px]" />}
        </div>
        {t.detail && <p className={cn("mt-0.5 whitespace-pre-line text-[14px] text-nd-fg-2", t.kind !== "log" && "line-clamp-2")}>{t.detail}</p>}
        {t.files?.length ? (
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {t.files.map((f) => (
              <span key={f} className="inline-flex max-w-[20rem] items-center gap-1 truncate rounded-nd-sm bg-nd-sunken px-2 py-0.5 text-[13px] text-nd-fg-2">
                <Icon icon={Paperclip} size={12} /> {f}
              </span>
            ))}
          </div>
        ) : null}
        {t.by && <p className="mt-0.5 text-[13px] text-nd-fg-3">적은 사람 {t.by.split("@")[0]}</p>}
        {external && <span className="sr-only">메일 화면에서 열립니다</span>}
      </div>
      {onRemove && <IconButton icon={Trash2} label="기록 지우기" size="sm" onClick={onRemove} className="text-nd-fg-3 opacity-0 hover:text-nd-danger-text focus:opacity-100 group-hover:opacity-100" />}
    </li>
  );
}

function LogForm({ clientId, onAdded }: { clientId: string; onAdded: () => Promise<void> }) {
  const toast = useToast();
  const [date, setDate] = useState(kstToday());
  const [kind, setKind] = useState<LogKind>("call");
  const [dir, setDir] = useState<"out" | "in" | "">("out");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!text.trim()) return;
    setBusy(true);
    try {
      await addClientLog(clientId, { date, kind, dir: dir || undefined, text });
      setText("");
      await onAdded();
      toast.success("기록했습니다.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "기록하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card as="section" aria-label="손으로 기록하기" padding="sm" className="h-fit xl:sticky xl:top-4">
      <SectionHeader title="기록하기" hint="전화 · 미팅 · 카톡처럼 메일 밖에서 한 연락" />
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <FormRow className="grid-cols-2">
          <Field label="날짜">
            <Input size="sm" type="date" value={date} onChange={(e) => setDate(e.target.value || kstToday())} />
          </Field>
          <Field label="방법">
            <Select size="sm" value={kind} onChange={(e) => setKind(e.target.value as LogKind)}>
              {LOG_KINDS.map((k) => (
                <option key={k} value={k}>{LOG_KIND_LABEL[k]}</option>
              ))}
            </Select>
          </Field>
        </FormRow>
        <div>
          <span className="mb-1.5 block text-[13px] font-medium text-nd-fg-2">누가 먼저</span>
          <SegmentedControl
            size="sm"
            ariaLabel="보냄 · 받음"
            value={dir}
            onChange={setDir}
            options={[
              { value: "out", label: "우리가 연락" },
              { value: "in", label: "고객이 연락" },
              { value: "", label: "모름" },
            ]}
          />
        </div>
        <Field label="내용">
          <Textarea size="sm" rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder="예: 홍길동 님 통화 — 2/20 장소 확정 · 커스텀 B 안 고민 중 · 다음 주 회신" />
        </Field>
        <Button type="submit" icon={Plus} disabled={busy || !text.trim()}>
          {busy ? "기록하는 중…" : "기록 더하기"}
        </Button>
      </form>
    </Card>
  );
}

// ---- 프로젝트 ------------------------------------------------------------------

function ProjectsTab({ data, reload }: { data: ClientDetailView; reload: () => Promise<void> }) {
  const toast = useToast();
  const [picking, setPicking] = useState(false);
  const fin = data.financeAccess;
  const unlink = async (pid: string) => {
    try {
      await linkProjects([pid], null);
      await reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "풀지 못했습니다.");
    }
  };
  return (
    <>
      <Card padding="none" className="mb-4">
        <div className="flex items-center justify-between gap-2 px-5 pt-4">
          <SectionHeader title="프로젝트" hint="이 발주처가 맡긴 일" className="mb-0" />
          <Button size="sm" variant="secondary" icon={Link2} onClick={() => setPicking(true)}>
            프로젝트 연결
          </Button>
        </div>
        {data.projects.length === 0 ? (
          <EmptyState className="m-4" icon={FolderOpen} title="연결된 프로젝트가 없습니다" description="「프로젝트 연결」 로 이 발주처의 프로젝트를 고릅니다." />
        ) : (
          <TableScroll>
            <Table stack minWidth={760} aria-label="이 발주처의 프로젝트">
              <thead>
                <tr>
                  <Th className="pl-5">프로젝트</Th>
                  <Th>상태</Th>
                  <Th>행사 · 진행</Th>
                  {fin && <Th align="right">계약금액 (공급가액)</Th>}
                  <Th className="pr-5"><span className="sr-only">풀기</span></Th>
                </tr>
              </thead>
              <tbody>
                {data.projects.map((p) => (
                  <Tr key={p.id}>
                    <Td className="py-3 pl-5">
                      <Link href={`/neander/projects/${p.id}`} className="block max-w-[28rem] truncate font-medium hover:underline">{p.name}</Link>
                      <span className="text-[13px] text-nd-fg-3">{p.code}</span>
                    </Td>
                    <Td className="py-3"><Badge tone={STATUS_TONE[p.status] ?? "neutral"} dot size="lg">{PROJECT_STATUS_LABEL[p.status as ProjectStatus] ?? p.status}</Badge></Td>
                    <Td className="py-3 text-nd-fg-2">
                      {p.deliveryDate || p.startDate ? shortDate((p.deliveryDate ?? p.startDate)!) : "—"}
                      {p.endDate && p.endDate !== (p.deliveryDate ?? p.startDate) ? ` ~ ${shortDate(p.endDate)}` : ""}
                    </Td>
                    {fin && <Td num className="py-3">{p.contract ? <Money value={p.contract} /> : "—"}</Td>}
                    <Td className="py-3 pr-5 text-right">
                      <IconButton icon={X} label={`${p.name} 연결 풀기`} size="sm" onClick={() => unlink(p.id)} className="text-nd-fg-3 hover:text-nd-danger-text" />
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </TableScroll>
        )}
      </Card>

      {data.quotes.length > 0 && (
        <Card padding="none">
          <div className="px-5 pt-4">
            <SectionHeader title="견적" hint="연결된 프로젝트의 견적서" />
          </div>
          <TableScroll>
            <Table stack minWidth={720} aria-label="견적">
              <thead>
                <tr>
                  <Th className="pl-5">견적번호</Th>
                  <Th>견적명</Th>
                  <Th>상태</Th>
                  <Th>보낸 날</Th>
                  {fin && <Th align="right" className="pr-5">공급가액</Th>}
                </tr>
              </thead>
              <tbody>
                {data.quotes.map((q) => (
                  <Tr key={q.id}>
                    <Td className="py-2.5 pl-5 font-medium">{q.quoteNo}</Td>
                    <Td className="max-w-[24rem] truncate py-2.5"><Link href={`/neander/projects/${q.projectId}`} className="hover:underline">{q.title}</Link></Td>
                    <Td className="py-2.5"><Badge size="lg" tone={q.status === "accepted" ? "success" : q.status === "rejected" ? "danger" : q.status === "sent" ? "info" : "neutral"}>{({ draft: "작성 중", sent: "보냄", accepted: "수주", rejected: "거절" } as Record<string, string>)[q.status] ?? q.status}</Badge></Td>
                    <Td className="py-2.5 text-nd-fg-2">{q.sentDate ? shortDate(q.sentDate) : "—"}</Td>
                    {fin && <Td num className="py-2.5 pr-5">{q.supply !== undefined ? <Money value={q.supply} /> : "—"}</Td>}
                  </Tr>
                ))}
              </tbody>
            </Table>
          </TableScroll>
        </Card>
      )}

      <ProjectPickerDialog
        open={picking}
        onClose={() => setPicking(false)}
        clientId={data.client.id}
        clientName={data.client.name}
        onLinked={reload}
      />
    </>
  );
}

function ProjectPickerDialog({ open, onClose, clientId, clientName, onLinked }: { open: boolean; onClose: () => void; clientId: string; clientName: string; onLinked: () => Promise<void> }) {
  const { projects, refresh } = useProjects();
  const toast = useToast();
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) {
      setQ("");
      void refresh();
    }
  }, [open, refresh]);
  const shown = useMemo(() => {
    const n = normName(q);
    return projects
      .filter((p) => p.clientId !== clientId)
      .filter((p) => !n || [p.name, p.code, p.client ?? ""].some((s) => normName(s).includes(n)))
      // 아직 발주처가 없는 것 먼저
      .sort((a, b) => Number(!!a.clientId) - Number(!!b.clientId))
      .slice(0, 80);
  }, [projects, q, clientId]);
  const pick = async (pid: string) => {
    setBusy(true);
    try {
      await linkProjects([pid], clientId);
      await Promise.all([onLinked(), refresh()]);
      toast.success(`${clientName}에 연결했습니다.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "연결하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onClose={onClose} title="프로젝트 연결" description={`${clientName}의 프로젝트를 고릅니다. 다른 발주처에 연결된 것을 고르면 이쪽으로 옮겨집니다.`} size="lg">
      <div className="relative mb-3">
        <Icon icon={Search} size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-nd-fg-3" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="프로젝트명 · 코드 · 적힌 발주처" className="pl-9" aria-label="프로젝트 찾기" autoFocus />
      </div>
      <ul className="max-h-[55vh] overflow-y-auto rounded-nd-md border border-nd-line">
        {shown.map((p) => (
          <li key={p.id} className="flex items-center gap-3 border-b border-nd-line px-3 py-2.5 last:border-b-0">
            <div className="min-w-0 flex-1">
              <p className="truncate text-[14px] font-medium">{p.name}</p>
              <p className="truncate text-[13px] text-nd-fg-3">
                {p.code} · {PROJECT_STATUS_LABEL[p.status]} · {p.client || "발주처 글자 없음"}
                {p.clientId ? " · 다른 발주처에 연결됨" : ""}
              </p>
            </div>
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => pick(p.id)}>
              연결
            </Button>
          </li>
        ))}
        {shown.length === 0 && <li className="px-3 py-4 text-[14px] text-nd-fg-3">맞는 프로젝트가 없습니다.</li>}
      </ul>
    </Dialog>
  );
}

// ---- 보낸 자료 ---------------------------------------------------------------

function FilesTab({ data }: { data: ClientDetailView }) {
  const sentQuotes = data.quotes.filter((q) => q.status !== "draft");
  if (!data.files.length && !sentQuotes.length)
    return <EmptyState icon={Paperclip} title="보낸 자료가 아직 없습니다" description="ERP 메일로 보낸 첨부와 「보냄」 으로 바꾼 견적이 여기에 모입니다. 카페24 웹메일에서 바로 보낸 메일은 ERP 에 없어 안 보입니다 — 그때는 소통 기록에 손으로 적어 주세요." />;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card padding="none">
        <div className="px-5 pt-4">
          <SectionHeader title="메일로 보낸 첨부" hint={`${data.files.length}개`} />
        </div>
        {data.files.length === 0 ? (
          <p className="px-5 pb-5 text-[14px] text-nd-fg-3">ERP 메일로 보낸 첨부가 없습니다.</p>
        ) : (
          <ul className="divide-y divide-nd-line">
            {data.files.map((f, i) => (
              <li key={`${f.name}-${i}`} className="flex items-center gap-3 px-5 py-2.5">
                <Icon icon={Paperclip} size={15} className="text-nd-fg-3" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[14px] font-medium">{f.name}</p>
                  <p className="truncate text-[13px] text-nd-fg-3">{shortDate(kstDate(f.date))} · {f.subject}</p>
                </div>
                {f.href && (
                  <Link href={f.href} className={buttonClass("ghost", "sm")}>
                    메일
                  </Link>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card padding="none">
        <div className="px-5 pt-4">
          <SectionHeader title="보낸 견적" hint={`${sentQuotes.length}개`} />
        </div>
        {sentQuotes.length === 0 ? (
          <p className="px-5 pb-5 text-[14px] text-nd-fg-3">보낸 견적이 없습니다.</p>
        ) : (
          <ul className="divide-y divide-nd-line">
            {sentQuotes.map((q) => (
              <li key={q.id} className="flex items-center gap-3 px-5 py-2.5">
                <Icon icon={FileText} size={15} className="text-nd-fg-3" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[14px] font-medium">{q.quoteNo} · {q.title}</p>
                  <p className="text-[13px] text-nd-fg-3">{q.sentDate ? shortDate(q.sentDate) : "—"}{q.supply !== undefined ? <> · <Money value={q.supply} /></> : null}</p>
                </div>
                {data.financeAccess && (
                  <Link href={`/neander/finance/projects/${q.projectId}`} className={buttonClass("ghost", "sm")}>
                    PDF
                  </Link>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

// ---- 정보 · 담당자 (바로 저장) -------------------------------------------------

type InfoForm = Pick<ClientInput, "name" | "aliases" | "kind" | "domains" | "website" | "bizNo" | "address" | "contacts" | "note" | "noteRich" | "cadence" | "lead">;
const INFO_KEYS = ["name", "aliases", "kind", "domains", "website", "bizNo", "address", "contacts", "note", "noteRich", "cadence", "lead"] as const;
const fromClient = (c: ClientDoc): InfoForm => Object.fromEntries(INFO_KEYS.map((k) => [k, c[k]])) as InfoForm;
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

function InfoTab({ data, onSaved, onDeleted }: { data: ClientDetailView; onSaved: (patch: Partial<InfoForm>) => void; onDeleted: () => void }) {
  const toast = useToast();
  const ask = useConfirm();
  const saved = useMemo(() => fromClient(data.client), [data.client]);
  const [draft, setDraft] = useState<InfoForm | null>(null);
  const form = draft ?? saved;
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [errMsg, setErrMsg] = useState("");
  const inflight = useRef(false);
  const failures = useRef(0);
  const edit = (fn: (f: InfoForm) => InfoForm) => setDraft((d) => fn(d ?? saved));

  useEffect(() => {
    if (!draft || inflight.current) return;
    const patch: Partial<InfoForm> = {};
    for (const k of INFO_KEYS) if (!same(draft[k], saved[k])) (patch as Record<string, unknown>)[k] = draft[k];
    if ("note" in patch || "noteRich" in patch) {
      patch.note = draft.note;
      patch.noteRich = draft.noteRich;
    }
    if (!Object.keys(patch).length) {
      setDraft(null);
      return;
    }
    if (!draft.name?.trim()) return;
    const t = window.setTimeout(async () => {
      inflight.current = true;
      setState("saving");
      const snap = draft;
      try {
        await saveClient(data.client.id, patch);
        failures.current = 0;
        onSaved(patch);
        if ("name" in patch || "aliases" in patch || "kind" in patch) forgetClientOptions();
        setState("saved");
        setDraft((d) => (d === snap ? null : d));
      } catch (e) {
        failures.current++;
        setErrMsg(e instanceof Error ? e.message : "저장하지 못했습니다.");
        setState(failures.current >= 2 ? "error" : "idle");
      } finally {
        inflight.current = false;
      }
    }, failures.current ? 3000 : AUTOSAVE_MS);
    return () => window.clearTimeout(t);
  }, [draft, saved, data.client.id, onSaved, state]);

  const contacts = form.contacts ?? [];
  const setContacts = (next: ClientContact[]) => edit((f) => ({ ...f, contacts: next }));

  return (
    <div className="grid gap-4 xl:grid-cols-2">
      {form.lead && <LeadFields lead={form.lead} onChange={(lead) => edit((f) => ({ ...f, lead }))} />}
      <Card as="section" aria-label="기본 정보" padding="sm">
        <SectionHeader
          title="기본 정보"
          action={
            <span className={cn("text-[13px]", state === "error" ? "text-nd-danger-text" : "text-nd-fg-3")}>
              {state === "saving" ? "저장하는 중…" : state === "saved" && !draft ? (
                <span className="inline-flex items-center gap-1"><Icon icon={Check} size={14} /> 저장했습니다</span>
              ) : state === "error" ? `저장하지 못했습니다 — ${errMsg}` : "바로 저장됩니다"}
            </span>
          }
        />
        <div className="flex flex-col gap-3">
          <FormRow className="sm:grid-cols-[1fr_180px]">
            <Field label="사명 (개인이면 이름)" error={!form.name?.trim() ? "비울 수 없습니다" : undefined}>
              <Input value={form.name ?? ""} onChange={(e) => edit((f) => ({ ...f, name: e.target.value }))} />
            </Field>
            <Field label="구분">
              <Select value={form.kind} onChange={(e) => edit((f) => ({ ...f, kind: e.target.value as ClientKind }))}>
                {CLIENT_KINDS.map((k) => (
                  <option key={k} value={k}>{CLIENT_KIND_LABEL[k]}</option>
                ))}
              </Select>
            </Field>
          </FormRow>
          <Field label="다른 이름" hint="영문명 · 줄임말 · 예전 이름 — 쉼표로 나눕니다. 검색과 연결 추천이 함께 봅니다.">
            <ListInput value={form.aliases ?? []} onChange={(v) => edit((f) => ({ ...f, aliases: v }))} placeholder="예: VP, 벡터플랜" />
          </Field>
          <Field label="회사 메일 도메인" hint="이 도메인으로 주고받은 메일이 소통 기록에 붙습니다. gmail · naver 는 넣지 않습니다.">
            <ListInput value={form.domains ?? []} onChange={(v) => edit((f) => ({ ...f, domains: v }))} placeholder="예: vectorplan.example" />
          </Field>
          <FormRow className="sm:grid-cols-2">
            <Field label="홈페이지">
              <Input value={form.website ?? ""} onChange={(e) => edit((f) => ({ ...f, website: e.target.value || undefined }))} placeholder="https://" />
            </Field>
            <Field label="사업자등록번호">
              <Input value={form.bizNo ?? ""} onChange={(e) => edit((f) => ({ ...f, bizNo: e.target.value || undefined }))} />
            </Field>
          </FormRow>
          <Field label="주소">
            <Input value={form.address ?? ""} onChange={(e) => edit((f) => ({ ...f, address: e.target.value || undefined }))} />
          </Field>
        </div>
      </Card>

      <Card as="section" aria-label="정기 연락" padding="sm">
        <SectionHeader title="정기 연락" hint="정하면 「연락할 곳」 · 대시보드에 올라옵니다" />
        <FormRow className="sm:grid-cols-2">
          <Field label="주기" hint="마지막으로 우리가 연락한 날부터 셉니다">
            <Select
              value={String(form.cadence?.everyMonths ?? "")}
              onChange={(e) => edit((f) => ({ ...f, cadence: cleanCadence({ ...f.cadence, everyMonths: Number(e.target.value) || undefined }) }))}
            >
              <option value="">정하지 않음</option>
              {[1, 2, 3, 4, 6, 12].map((n) => (
                <option key={n} value={n}>{n}개월마다</option>
              ))}
            </Select>
          </Field>
          <Field label="다음 연락일" hint="주기보다 늦으면 이 날을 따릅니다 (미루기)">
            <Input type="date" value={form.cadence?.nextDate ?? ""} onChange={(e) => edit((f) => ({ ...f, cadence: cleanCadence({ ...f.cadence, nextDate: e.target.value || undefined }) }))} />
          </Field>
        </FormRow>
        <Field label="무엇을 보낼지" className="mt-3">
          <Input value={form.cadence?.memo ?? ""} onChange={(e) => edit((f) => ({ ...f, cadence: cleanCadence({ ...f.cadence, memo: e.target.value || undefined }) }))} placeholder="예: 시즌 제안서 · 새 체험 소개" />
        </Field>
      </Card>

      <Card as="section" aria-label="담당자" padding="sm" className="xl:col-span-2">
        <SectionHeader
          title="담당자"
          hint="메일 주소를 적으면 그 주소로 주고받은 메일이 붙습니다"
          action={
            <Button size="sm" variant="secondary" icon={Plus} onClick={() => setContacts([...contacts, { id: shortId(), name: "" }])}>
              담당자 추가
            </Button>
          }
        />
        {contacts.length === 0 ? (
          <p className="text-[14px] text-nd-fg-3">아직 담당자가 없습니다.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {contacts.map((p) => (
              <li key={p.id} className="grid items-center gap-2 sm:grid-cols-[1fr_1.4fr_1fr_1fr_auto]">
                <Input size="sm" aria-label="이름" placeholder="이름" value={p.name} onChange={(e) => setContacts(contacts.map((x) => (x.id === p.id ? { ...x, name: e.target.value } : x)))} />
                <Input size="sm" aria-label="메일" placeholder="메일" type="email" value={p.email ?? ""} onChange={(e) => setContacts(contacts.map((x) => (x.id === p.id ? { ...x, email: e.target.value || undefined } : x)))} />
                <Input size="sm" aria-label="전화" placeholder="전화" value={p.phone ?? ""} onChange={(e) => setContacts(contacts.map((x) => (x.id === p.id ? { ...x, phone: e.target.value || undefined } : x)))} />
                <Input size="sm" aria-label="직함 · 부서" placeholder="직함 · 부서" value={p.role ?? ""} onChange={(e) => setContacts(contacts.map((x) => (x.id === p.id ? { ...x, role: e.target.value || undefined } : x)))} />
                <IconButton icon={X} label={`${p.name || "담당자"} 지우기`} size="sm" onClick={() => setContacts(contacts.filter((x) => x.id !== p.id))} className="text-nd-fg-3 hover:text-nd-danger-text" />
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* 영업할 곳은 전화하면서 읽는 자료라 메모를 맨 위로 */}
      <Card as="section" aria-label="메모" padding="sm" className={cn("xl:col-span-2", form.lead && "order-first")}>
        <SectionHeader title="메모" hint="■ 지금 상태 · 고객 · 거래 방식 · 주의할 것 — 프로젝트 메모와 같은 틀" />
        {!!data.client.hiddenSections && (
          <InlineNotice icon={Lock} className="mb-3">
            「■ 원가」 구역은 재무 권한이 있는 사람에게만 보입니다. 메모를 고쳐도 그 구역은 그대로 남습니다.
          </InlineNotice>
        )}
        {/* <label>(Field) 로 감싸지 않는다 — 프로젝트 화면과 같은 이유 */}
        <RichNoteEditor note={form.note} rich={form.noteRich} onChange={(note, noteRich) => edit((f) => ({ ...f, note, noteRich }))} placeholder="■ 지금 상태 …" />
      </Card>

      <div className="xl:col-span-2">
        <Button
          variant="ghost"
          icon={Trash2}
          className="text-nd-danger-text"
          onClick={async () => {
            if (!(await ask({ title: `「${data.client.name}」 ${data.client.lead ? "영업할 곳을" : "발주처를"} 지울까요?`, message: "연결된 프로젝트는 그대로 두고 연결만 풀립니다. 손으로 적은 기록 · 메모는 사라집니다.", tone: "danger", confirmLabel: "지우기" }))) return;
            try {
              await deleteClient(data.client.id);
              onDeleted();
            } catch (e) {
              toast.error(e instanceof Error ? e.message : "지우지 못했습니다.");
            }
          }}
        >
          {data.client.lead ? "영업할 곳에서 지우기" : "발주처 지우기"}
        </Button>
      </div>
    </div>
  );
}

const cleanCadence = (c: ClientInput["cadence"]) => (c && (c.everyMonths || c.nextDate || c.memo) ? c : undefined);

/** 쉼표로 나눈 목록 칸 — 치는 동안의 글자는 그대로 두고 값만 목록으로 */
function ListInput({ value, onChange, placeholder }: { value: string[]; onChange: (v: string[]) => void; placeholder?: string }) {
  const split = (s: string) => s.split(/[,，\n]/).map((x) => x.trim()).filter(Boolean);
  const [text, setText] = useState(value.join(", "));
  useEffect(() => {
    if (!same(split(text), value)) setText(value.join(", "));
    // 바깥 값이 바뀔 때만 맞춘다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <Input
      value={text}
      placeholder={placeholder}
      onChange={(e) => {
        setText(e.target.value);
        onChange(split(e.target.value));
      }}
    />
  );
}

// ---- 연락하기 ------------------------------------------------------------------

function ContactDialog({ open, onClose, data }: { open: boolean; onClose: () => void; data: ClientDetailView }) {
  const router = useRouter();
  const withMail = (data.client.contacts ?? []).filter((c) => c.email);
  const preferred = data.accounts.find((a) => a.address.endsWith("@neander.co.kr") && !a.team) ?? data.accounts[0];
  const [acct, setAcct] = useState(preferred?.key ?? "");
  const [picked, setPicked] = useState<string[]>(withMail.slice(0, 1).map((c) => c.id));
  const [tpl, setTpl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    setAcct(preferred?.key ?? "");
    setPicked(withMail.slice(0, 1).map((c) => c.id));
    setError(null);
    // 열 때마다 처음 값으로
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await createClientDraft({ clientId: data.client.id, contactIds: picked, templateId: tpl || undefined, acct });
      router.push(draftHref(r.acct, r.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : "초안을 만들지 못했습니다.");
      setBusy(false);
    }
  };
  const chosenTpl = data.templates.find((t) => t.id === tpl);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`${data.client.name}에 연락하기`}
      description="서식으로 메일 초안을 만들어 메일 화면에서 엽니다. 받는 사람 · 문구를 확인하고 보내세요. 보낸 메일은 소통 기록에 저절로 붙습니다."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>취소</Button>
          <Button icon={MailPlus} onClick={go} disabled={busy || !acct || !picked.length}>
            {busy ? "초안 만드는 중…" : "메일 초안 열기"}
          </Button>
        </>
      }
    >
      {data.accounts.length === 0 ? (
        <InlineNotice>ERP 에 연결된 메일 계정이 없습니다. 메일 화면에서 계정을 먼저 연결해 주세요.</InlineNotice>
      ) : (
        <div className="flex flex-col gap-4">
          <Field label="보내는 메일">
            <Select value={acct} onChange={(e) => setAcct(e.target.value)}>
              {data.accounts.map((a) => (
                <option key={a.key} value={a.key}>{a.address}{a.label ? ` (${a.label})` : ""}{a.team ? " · 팀 공용" : ""}</option>
              ))}
            </Select>
          </Field>
          <div>
            <span className="mb-1.5 block text-[13px] font-medium text-nd-fg-2">받는 사람</span>
            {withMail.length === 0 ? (
              <p className="text-[14px] text-nd-danger-text">메일 주소가 있는 담당자가 없습니다. 정보 · 담당자 탭에서 넣어 주세요.</p>
            ) : (
              <ul className="flex flex-col gap-1.5">
                {withMail.map((c) => (
                  <li key={c.id}>
                    <Checkbox
                      checked={picked.includes(c.id)}
                      onChange={(e) => setPicked((p) => (e.target.checked ? [...p, c.id] : p.filter((x) => x !== c.id)))}
                      label={`${c.name || "이름 없음"} · ${c.email}${c.role ? ` · ${c.role}` : ""}`}
                    />
                  </li>
                ))}
              </ul>
            )}
          </div>
          <Field label="서식" hint={data.templates.length ? undefined : "연락 서식 화면에서 제안서 · 포트폴리오를 붙인 서식을 만들어 둘 수 있습니다."}>
            <Select value={tpl} onChange={(e) => setTpl(e.target.value)}>
              <option value="">서식 없이 (인사말만)</option>
              {data.templates.map((t) => (
                <option key={t.id} value={t.id}>{t.name}{t.files.length ? ` · 첨부 ${t.files.length}` : ""}</option>
              ))}
            </Select>
          </Field>
          {chosenTpl && (
            <div className="rounded-nd-md bg-nd-sunken p-3 text-[14px]">
              <p className="font-medium">{chosenTpl.subject}</p>
              <p className="mt-1 line-clamp-4 whitespace-pre-line text-nd-fg-2">{chosenTpl.text}</p>
              {chosenTpl.files.length > 0 && <p className="mt-1.5 text-[13px] text-nd-fg-3">첨부: {chosenTpl.files.map((f) => f.name).join(", ")}</p>}
            </div>
          )}
          {error && <p className="text-[14px] text-nd-danger-text">{error}</p>}
        </div>
      )}
    </Dialog>
  );
}
