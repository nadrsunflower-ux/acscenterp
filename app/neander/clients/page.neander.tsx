"use client";

// ============================================================
//  발주처 — 목록 (팀원 모두)
// ------------------------------------------------------------
//  탭 여섯 개 (주소 끝 해시로 남는다)
//    발주처       회사(개인 기획자 포함) 한 곳 = 한 줄 — 프로젝트 수 · 수주율 · 마지막 연락 · 다음 연락
//    영업할 곳    아직 거래하지 않은 회사 — 전화할 때 · 제안할 행사 (components/neander/clients/LeadsTab.tsx)
//    연락할 곳    정기 연락 · 작년 이맘때 행사 · 견적 답 기다림 (lib/neander/clients/model.ts contactDue)
//    연결 대기    발주처가 정해지지 않은 프로젝트 — 이름 · 메일 도메인으로 추천
//    새 후보      홈페이지로 연락했는데 아직 어느 발주처와도 안 맞는 주소
//    보고         발주처별 수주 · 금액 (금액은 재무 권한자만)
//  데이터 · 권한은 app/api/neander/clients 머리말.
// ============================================================
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Building2, ChevronRight, Link2, MailPlus, Plus, RefreshCw, SearchX, UserPlus, X } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  FilterBar,
  FilterField,
  Icon,
  InlineNotice,
  Input,
  KpiItem,
  KpiStrip,
  LoadingState,
  Money,
  PageHeader,
  PageShell,
  SearchInput,
  SegmentedControl,
  Select,
  Table,
  TableScroll,
  Tabs,
  Td,
  Th,
  Tr,
  TotalRow,
  buttonClass,
  useToast,
} from "@/components/neander/ui";
import { ClientPickerDialog, DueBadge, KindBadge, forgetClientOptions, shortDate, useHashTab } from "@/components/neander/clients/parts";
import { LeadsTab } from "@/components/neander/clients/LeadsTab";
import { CLIENT_KINDS, CLIENT_KIND_LABEL, NO_CLIENT, kstDate, normName, type ClientKind } from "@/lib/neander/clients/model";
import {
  createClient,
  createFromCandidate,
  dismissCandidate,
  fetchClientList,
  linkProjects,
  refreshClientMail,
  type ClientList,
} from "@/lib/neander/clients/client";
import { PROJECT_STATUS_LABEL, type ProjectStatus } from "@/lib/neander/finance/project";

const TABS = ["list", "leads", "due", "unlinked", "candidates", "report"] as const;
type TabKey = (typeof TABS)[number];

let cache: ClientList | null = null;

export default function ClientsPage() {
  const router = useRouter();
  const toast = useToast();
  const [data, setData] = useState<ClientList | null>(cache);
  const [error, setError] = useState<string | null>(null);
  const [tab, goTab] = useHashTab(TABS, "list");
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<ClientKind | "all">("all");
  const [adding, setAdding] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      setError(null);
      const next = await fetchClientList();
      cache = next;
      setData(next);
      return next;
    } catch (e) {
      setError(e instanceof Error ? e.message : "발주처를 불러오지 못했습니다.");
      return null;
    }
  }, []);

  useEffect(() => {
    void load().then((d) => {
      // 메일 색인을 처음 만드는 중이면 한 번 더 받아 마저 채운다
      if (d?.indexing.more) void load();
    });
  }, [load]);

  const refreshMail = async () => {
    setRefreshing(true);
    try {
      const r = await refreshClientMail();
      await load();
      toast.success(r.indexing.added ? `새 메일 ${r.indexing.added}통을 소통 기록에 붙였습니다.` : "새로 붙일 메일이 없습니다.");
      if (r.errors.length) toast.error(`메일 확인 실패 — ${r.errors.join(" · ")}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "메일을 확인하지 못했습니다.");
    } finally {
      setRefreshing(false);
    }
  };

  const rows = useMemo(() => {
    const n = normName(q);
    return (data?.clients ?? [])
      .filter((c) => kind === "all" || c.kind === kind)
      .filter((c) => !n || [c.name, ...(c.aliases ?? []), c.contact ?? "", ...(c.domains ?? [])].some((s) => normName(s).includes(n)));
  }, [data, q, kind]);

  if (!data && error) return <ErrorState description={error} />;
  if (!data) return <LoadingState label="발주처 · 메일을 모으는 중…" />;

  const tabs = [
    { key: "list", label: "발주처", badge: data.clients.length },
    { key: "leads", label: "영업할 곳", badge: data.leads.length },
    { key: "due", label: "연락할 곳", badge: data.due.length },
    { key: "unlinked", label: "연결 대기", badge: data.unlinked.length },
    { key: "candidates", label: "새 후보", badge: data.candidates.length },
    { key: "report", label: "보고" },
  ];

  return (
    <PageShell width="wide">
      <PageHeader
        title="발주처"
        description="회사(개인 기획자 포함) 한 곳에 프로젝트 · 견적 · 주고받은 메일 · 통화 기록이 모입니다. 금액은 재무 권한이 있는 사람에게만 보입니다."
        className="mb-4"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" icon={RefreshCw} onClick={refreshMail} disabled={refreshing}>
              {refreshing ? "메일 확인 중…" : "메일 새로 확인"}
            </Button>
            <Link href="/neander/client-templates" className={buttonClass("secondary", "md")}>
              <Icon icon={MailPlus} size={15} /> 연락 서식
            </Link>
            <Button icon={Plus} onClick={() => setAdding(true)}>
              {tab === "leads" ? "영업할 곳 추가" : "발주처 추가"}
            </Button>
          </div>
        }
      />
      {error && <InlineNotice className="mb-3">{error}</InlineNotice>}
      {data.indexing.more && <InlineNotice className="mb-3">메일 기록을 모으는 중입니다 — 잠시 뒤 다시 열면 마저 보입니다.</InlineNotice>}

      <Tabs className="mb-4" ariaLabel="발주처 보기" value={tab} onChange={goTab} items={tabs} />

      {tab === "list" && (
        <>
          <FilterBar className="mb-4">
            <FilterField label="검색" htmlFor="clients-q" className="w-full max-w-full basis-full sm:w-auto sm:basis-auto">
              <SearchInput id="clients-q" className="w-full sm:w-64" value={q} onValueChange={setQ} placeholder="사명 · 담당자 · 도메인" ariaLabel="발주처 검색" />
            </FilterField>
            <FilterField label="구분">
              <SegmentedControl
                size="sm"
                ariaLabel="구분"
                value={kind}
                onChange={setKind}
                options={[{ value: "all", label: "전체" }, ...CLIENT_KINDS.map((k) => ({ value: k, label: CLIENT_KIND_LABEL[k] }))]}
              />
            </FilterField>
          </FilterBar>
          <Card padding="none" className="min-w-0">
            {rows.length === 0 ? (
              <EmptyState icon={SearchX} title={data.clients.length ? "조건에 맞는 발주처가 없습니다" : "아직 발주처가 없습니다"} className="m-4" />
            ) : (
              <TableScroll>
                <Table stack minWidth={1040} aria-label="발주처 목록">
                  <thead>
                    <tr>
                      <Th sticky="left" className="pl-5">발주처</Th>
                      <Th>구분</Th>
                      <Th>담당자</Th>
                      <Th align="right">프로젝트</Th>
                      <Th align="right" title="수주 / (수주 + 취소) — 심사 중 · 보류는 빼고 셉니다">수주율</Th>
                      <Th>마지막 연락</Th>
                      <Th>다음 연락</Th>
                      {data.financeAccess && <Th align="right" title="수주한 프로젝트의 계약금액(공급가액) 합">계약 합계</Th>}
                      <Th className="pr-5"><span className="sr-only">상세</span></Th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((c) => (
                      <Tr key={c.id} className="cursor-pointer" onClick={() => router.push(`/neander/clients/${c.id}`)} tabIndex={0} role="link" onKeyDown={(e) => e.key === "Enter" && router.push(`/neander/clients/${c.id}`)}>
                        <Td sticky="left" className="py-3 pl-5">
                          <Link href={`/neander/clients/${c.id}`} className="block max-w-[22rem] truncate font-medium text-nd-fg hover:underline">
                            {c.name}
                          </Link>
                          {(c.aliases?.length || c.domains?.length) ? (
                            <span className="block max-w-[22rem] truncate text-[13px] text-nd-fg-3">{[...(c.aliases ?? []), ...(c.domains ?? [])].join(" · ")}</span>
                          ) : null}
                        </Td>
                        <Td className="py-3"><KindBadge kind={c.kind} /></Td>
                        <Td className="py-3 text-nd-fg-2">{c.contact ? `${c.contact}${c.contacts > 1 ? ` 외 ${c.contacts - 1}` : ""}` : "—"}</Td>
                        <Td num className="py-3">
                          {c.projects}건
                          {c.active.length > 0 && <span className="block text-[13px] text-nd-accent-strong" title={c.active.join("\n")}>진행 {c.active.length}</span>}
                        </Td>
                        <Td num className="py-3">{c.rate === null ? <span className="text-nd-fg-4">—</span> : `${Math.round(c.rate * 100)}%`}</Td>
                        <Td className="max-w-[16rem] py-3">
                          {c.lastContact ? (
                            <>
                              <span className="text-nd-fg-2">{shortDate(c.lastContact.date)}</span>
                              {c.lastContact.dir && <span className="ml-1 text-[13px] text-nd-fg-3">{c.lastContact.dir === "out" ? "보냄" : "받음"}</span>}
                              <span className="block truncate text-[13px] text-nd-fg-3">{c.lastContact.what}</span>
                            </>
                          ) : (
                            <span className="text-nd-fg-4">—</span>
                          )}
                        </Td>
                        <Td className="py-3">{c.due ? <DueBadge item={c.due} /> : <span className="text-nd-fg-4">—</span>}</Td>
                        {data.financeAccess && <Td num className="py-3">{c.contractSum ? <Money value={c.contractSum} /> : <span className="text-nd-fg-4">—</span>}</Td>}
                        <Td className="pr-5"><Icon icon={ChevronRight} size={16} className="text-nd-fg-3" /></Td>
                      </Tr>
                    ))}
                  </tbody>
                </Table>
              </TableScroll>
            )}
          </Card>
        </>
      )}

      {tab === "leads" && <LeadsTab leads={data.leads} />}
      {tab === "due" && <DueTab data={data} />}
      {tab === "unlinked" && <UnlinkedTab data={data} reload={load} />}
      {tab === "candidates" && <CandidatesTab data={data} reload={load} />}
      {tab === "report" && <ReportTab data={data} />}

      <AddClientDialog
        open={adding}
        lead={tab === "leads"}
        onClose={() => setAdding(false)}
        onCreated={(id) => {
          forgetClientOptions();
          router.push(`/neander/clients/${id}#info`);
        }}
      />
    </PageShell>
  );
}

// ---- 연락할 곳 ----------------------------------------------------------

function DueTab({ data }: { data: ClientList }) {
  if (!data.due.length)
    return <EmptyState icon={Building2} title="지금 연락할 곳이 없습니다" description="발주처 상세 › 정보에서 정기 연락(몇 달마다 · 다음 연락일)을 정하면 여기에 올라옵니다. 작년 행사 60일 전 · 견적 보낸 지 7일이 지나도 올라옵니다." />;
  return (
    <Card padding="none">
      <ul className="divide-y divide-nd-line" aria-label="연락할 곳">
        {data.due.map((d, i) => (
          <li key={`${d.clientId}-${i}`} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-5 py-3.5">
            <DueBadge item={d.item} />
            <Link href={`/neander/clients/${d.clientId}`} className="font-medium text-nd-fg hover:underline">
              {d.clientName}
            </Link>
            {d.contact && <span className="text-[14px] text-nd-fg-2">{d.contact}</span>}
            <span className="min-w-0 flex-1 truncate text-[14px] text-nd-fg-2">{d.item.label}</span>
            <Link href={`/neander/clients/${d.clientId}#timeline`} className={buttonClass("secondary", "sm")}>
              연락하기 <Icon icon={ChevronRight} size={14} />
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

// ---- 연결 대기 ------------------------------------------------------------

const STATUS_TONE: Record<string, "neutral" | "accent" | "info" | "success" | "danger"> = { planning: "neutral", hold: "neutral", active: "accent", ongoing: "info", done: "success", cancelled: "danger" };

function UnlinkedTab({ data, reload }: { data: ClientList; reload: () => Promise<unknown> }) {
  const toast = useToast();
  const [picking, setPicking] = useState<{ id: string; text?: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const suggested = data.unlinked.filter((p) => p.suggestion);

  const link = async (ids: string[], clientId: string | null, label?: string) => {
    setBusy(ids.join(","));
    try {
      await linkProjects(ids, clientId);
      await reload();
      toast.success(clientId === NO_CLIENT ? "발주처 없음으로 두었습니다." : `${ids.length}건을 ${label ?? "발주처"}에 연결했습니다.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "연결하지 못했습니다.");
    } finally {
      setBusy(null);
    }
  };

  /** 프로젝트의 발주처 글자로 새 발주처를 만들고 바로 연결 */
  const createAndLink = async (pid: string, text: string) => {
    setBusy(pid);
    try {
      const name = text.replace(/\([^)]*\)/g, "").trim() || text;
      const { id } = await createClient({ name, kind: "company" });
      await linkProjects([pid], id);
      forgetClientOptions();
      await reload();
      toast.success(`「${name}」 발주처를 만들고 연결했습니다. 구분 · 담당자는 발주처 화면에서 고쳐 주세요.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "만들지 못했습니다.");
    } finally {
      setBusy(null);
    }
  };

  if (!data.unlinked.length) return <EmptyState icon={Link2} title="모든 프로젝트에 발주처가 정해져 있습니다" />;
  return (
    <>
      {suggested.length > 1 && (
        <InlineNotice className="mb-3">
          <span className="flex flex-wrap items-center gap-2">
            추천이 있는 {suggested.length}건을 한 번에 연결할 수 있습니다.
            <Button
              size="sm"
              variant="secondary"
              disabled={!!busy}
              onClick={async () => {
                const groups = new Map<string, { name: string; ids: string[] }>();
                for (const p of suggested) {
                  const g = groups.get(p.suggestion!.id) ?? { name: p.suggestion!.name, ids: [] };
                  g.ids.push(p.id);
                  groups.set(p.suggestion!.id, g);
                }
                for (const [cid, g] of groups) await linkProjects(g.ids, cid);
                await reload();
                toast.success(`${suggested.length}건을 추천대로 연결했습니다.`);
              }}
            >
              추천대로 모두 연결
            </Button>
          </span>
        </InlineNotice>
      )}
      <Card padding="none">
        <TableScroll>
          <Table stack minWidth={900} aria-label="발주처가 정해지지 않은 프로젝트">
            <thead>
              <tr>
                <Th className="pl-5">프로젝트</Th>
                <Th>상태</Th>
                <Th>적힌 발주처</Th>
                <Th>추천</Th>
                <Th className="pr-5"><span className="sr-only">동작</span></Th>
              </tr>
            </thead>
            <tbody>
              {data.unlinked.map((p) => (
                <Tr key={p.id}>
                  <Td className="py-3 pl-5">
                    <Link href={`/neander/projects/${p.id}`} className="block max-w-[24rem] truncate font-medium hover:underline">{p.name}</Link>
                    <span className="text-[13px] text-nd-fg-3">{p.code}</span>
                  </Td>
                  <Td className="py-3"><Badge tone={STATUS_TONE[p.status] ?? "neutral"} dot size="lg">{PROJECT_STATUS_LABEL[p.status as ProjectStatus] ?? p.status}</Badge></Td>
                  <Td className="max-w-[16rem] truncate py-3 text-nd-fg-2">{p.client || "—"}</Td>
                  <Td className="py-3">
                    {p.suggestion ? (
                      <Button size="sm" variant="soft" icon={Link2} disabled={!!busy} onClick={() => link([p.id], p.suggestion!.id, p.suggestion!.name)}>
                        {p.suggestion.name}에 연결
                      </Button>
                    ) : (
                      <span className="text-nd-fg-4">—</span>
                    )}
                  </Td>
                  <Td className="py-3 pr-5">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => setPicking({ id: p.id, text: p.client })}>
                        고르기
                      </Button>
                      {p.client && !p.suggestion && (
                        <Button size="sm" variant="ghost" icon={Plus} disabled={!!busy} onClick={() => createAndLink(p.id, p.client!)}>
                          새 발주처로
                        </Button>
                      )}
                    </div>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </TableScroll>
      </Card>
      <ClientPickerDialog
        open={!!picking}
        onClose={() => setPicking(null)}
        suggestText={picking?.text}
        onPick={async (cid, name) => {
          if (picking) await link([picking.id], cid, name);
        }}
      />
    </>
  );
}

// ---- 새 후보 -------------------------------------------------------------

function CandidatesTab({ data, reload }: { data: ClientList; reload: () => Promise<unknown> }) {
  const toast = useToast();
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  if (!data.candidates.length)
    return <EmptyState icon={UserPlus} title="새 후보가 없습니다" description="홈페이지 문의 · 견적 요청 · 자료 요청을 한 사람 중 아직 발주처와 맞지 않는 주소가 여기에 모입니다." />;
  const run = async (email: string, fn: () => Promise<unknown>, done: string) => {
    setBusy(email);
    try {
      await fn();
      forgetClientOptions();
      await reload();
      toast.success(done);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "처리하지 못했습니다.");
    } finally {
      setBusy(null);
    }
  };
  return (
    <Card padding="none">
      <ul className="divide-y divide-nd-line" aria-label="새 발주처 후보">
        {data.candidates.map((c) => (
          <li key={c.email} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5">
            <div className="min-w-0 flex-1">
              <p className="font-medium text-nd-fg">
                {c.company || c.name || c.email}
                {c.company && c.name && <span className="ml-1.5 font-normal text-nd-fg-2">{c.name}</span>}
              </p>
              <p className="text-[13px] text-nd-fg-3">
                {c.email}
                {c.phone ? ` · ${c.phone}` : ""} · {shortDate(kstDate(c.date))} · {c.kinds.join(" · ")}
                {c.count > 1 ? ` · ${c.count}번` : ""}
              </p>
            </div>
            {c.href && (
              <Link href={c.href} className={buttonClass("ghost", "sm")}>
                메일 보기
              </Link>
            )}
            {c.domainClient ? (
              <Button
                size="sm"
                variant="soft"
                icon={UserPlus}
                disabled={busy === c.email}
                onClick={() => run(c.email, () => createFromCandidate({ ...c, clientId: c.domainClient!.id }), `${c.domainClient!.name} 담당자로 넣었습니다.`)}
              >
                {c.domainClient.name} 담당자로
              </Button>
            ) : (
              <Button
                size="sm"
                variant="soft"
                icon={Plus}
                disabled={busy === c.email}
                onClick={async () => {
                  setBusy(c.email);
                  try {
                    const { id } = await createFromCandidate(c);
                    forgetClientOptions();
                    router.push(`/neander/clients/${id}#info`);
                  } catch (e) {
                    toast.error(e instanceof Error ? e.message : "만들지 못했습니다.");
                    setBusy(null);
                  }
                }}
              >
                발주처로 만들기
              </Button>
            )}
            <Button size="sm" variant="ghost" icon={X} disabled={busy === c.email} onClick={() => run(c.email, () => dismissCandidate(c.email), "후보에서 뺐습니다.")}>
              넘기기
            </Button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

// ---- 보고 ------------------------------------------------------------------

function ReportTab({ data }: { data: ClientList }) {
  const fin = data.financeAccess;
  const rows = [...data.clients]
    .filter((c) => c.projects > 0)
    .sort((a, b) => (fin ? (b.contractSum ?? 0) - (a.contractSum ?? 0) : 0) || b.won - a.won || b.projects - a.projects);
  const sum = (f: (c: (typeof rows)[number]) => number) => rows.reduce((a, c) => a + f(c), 0);
  const won = sum((c) => c.won);
  const lost = sum((c) => c.lost);
  const repeat = rows.filter((c) => c.projects >= 2).length;
  const byKind = CLIENT_KINDS.map((k) => ({ k, list: rows.filter((c) => c.kind === k) })).filter((x) => x.list.length);
  return (
    <>
      <KpiStrip className="mb-4" columns={fin ? 5 : 4}>
        <KpiItem label="일을 맡긴 발주처" value={rows.length} unit="곳" hint={`전체 ${data.clients.length}곳`} />
        <KpiItem label="두 번 넘게 맡긴 곳" value={repeat} unit="곳" hint={rows.length ? `${Math.round((repeat / rows.length) * 100)}%` : undefined} />
        <KpiItem label="수주율" value={won + lost ? `${Math.round((won / (won + lost)) * 100)}%` : "—"} hint={`수주 ${won} · 취소 ${lost} · 심사 중 · 보류 ${sum((c) => c.open)}`} />
        <KpiItem label="프로젝트" value={sum((c) => c.projects)} unit="건" />
        {fin && <KpiItem label="계약 합계 (공급가액)" value={<Money value={sum((c) => c.contractSum ?? 0)} />} />}
      </KpiStrip>
      <div className="mb-4 flex flex-wrap gap-2 text-[14px] text-nd-fg-2">
        {byKind.map(({ k, list }) => {
          const w = list.reduce((a, c) => a + c.won, 0);
          const l = list.reduce((a, c) => a + c.lost, 0);
          return (
            <span key={k} className="rounded-nd-md border border-nd-line px-3 py-1.5">
              {CLIENT_KIND_LABEL[k]} {list.length}곳 · 수주 {w}건{w + l ? ` (${Math.round((w / (w + l)) * 100)}%)` : ""}
              {fin && <> · <Money value={list.reduce((a, c) => a + (c.contractSum ?? 0), 0)} /></>}
            </span>
          );
        })}
      </div>
      <Card padding="none">
        <TableScroll>
          <Table stack minWidth={960} aria-label="발주처별 보고">
            <thead>
              <tr>
                <Th className="pl-5">발주처</Th>
                <Th>구분</Th>
                <Th align="right">프로젝트</Th>
                <Th align="right">수주</Th>
                <Th align="right">취소</Th>
                <Th align="right">심사 중 · 보류</Th>
                <Th align="right">수주율</Th>
                {fin && <Th align="right">계약 합계</Th>}
                {fin && <Th align="right" title="보낸 견적의 공급가액 합 (작성 중 제외)">보낸 견적</Th>}
                <Th className="pr-5">최근 행사</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <Tr key={c.id}>
                  <Td className="py-2.5 pl-5"><Link href={`/neander/clients/${c.id}`} className="font-medium hover:underline">{c.name}</Link></Td>
                  <Td className="py-2.5"><KindBadge kind={c.kind} /></Td>
                  <Td num className="py-2.5">{c.projects}</Td>
                  <Td num className="py-2.5">{c.won}</Td>
                  <Td num className="py-2.5">{c.lost}</Td>
                  <Td num className="py-2.5">{c.open}</Td>
                  <Td num className="py-2.5">{c.rate === null ? "—" : `${Math.round(c.rate * 100)}%`}</Td>
                  {fin && <Td num className="py-2.5">{c.contractSum ? <Money value={c.contractSum} /> : "—"}</Td>}
                  {fin && <Td num className="py-2.5">{c.quotedSum ? <Money value={c.quotedSum} /> : "—"}</Td>}
                  <Td className="py-2.5 pr-5 text-nd-fg-2">{c.lastEvent ? shortDate(c.lastEvent) : "—"}</Td>
                </Tr>
              ))}
            </tbody>
            <tfoot>
              <TotalRow>
                <Td className="py-2.5 pl-5 font-medium" colSpan={2}>합계</Td>
                <Td num className="py-2.5">{sum((c) => c.projects)}</Td>
                <Td num className="py-2.5">{won}</Td>
                <Td num className="py-2.5">{lost}</Td>
                <Td num className="py-2.5">{sum((c) => c.open)}</Td>
                <Td num className="py-2.5">{won + lost ? `${Math.round((won / (won + lost)) * 100)}%` : "—"}</Td>
                {fin && <Td num className="py-2.5"><Money value={sum((c) => c.contractSum ?? 0)} /></Td>}
                {fin && <Td num className="py-2.5"><Money value={sum((c) => c.quotedSum ?? 0)} /></Td>}
                <Td className="pr-5" />
              </TotalRow>
            </tfoot>
          </Table>
        </TableScroll>
      </Card>
      {!fin && <p className="mt-3 text-[13px] text-nd-fg-3">금액 칸은 재무 권한이 있는 사람에게만 보입니다.</p>}
    </>
  );
}

// ---- 발주처 추가 -------------------------------------------------------------

/** lead — 「영업할 곳」 탭에서 열면 발주처가 아니라 영업할 곳으로 만든다 */
function AddClientDialog({ open, lead, onClose, onCreated }: { open: boolean; lead: boolean; onClose: () => void; onCreated: (id: string) => void }) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<ClientKind>("company");
  const [domain, setDomain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (open) {
      setName("");
      setKind(lead ? "agency" : "company");
      setDomain("");
      setError(null);
    }
  }, [open, lead]);
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const { id } = await createClient({ name, kind, domains: domain ? [domain] : [], lead: lead ? { grade: "B" } : undefined });
      onClose();
      onCreated(id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "만들지 못했습니다.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={lead ? "영업할 곳 추가" : "발주처 추가"}
      description={lead ? "발주처 목록에는 나오지 않습니다. 전화번호 · 제안할 행사는 만든 뒤 회사 화면에서 적습니다." : "담당자 · 메모 · 정기 연락은 만든 뒤 발주처 화면에서 적습니다."}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>취소</Button>
          <Button onClick={submit} disabled={busy || !name.trim()}>{busy ? "만드는 중…" : "만들기"}</Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Field label="사명 (개인이면 이름)">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 주식회사 벡터플랜" autoFocus />
        </Field>
        <Field label="구분">
          <Select value={kind} onChange={(e) => setKind(e.target.value as ClientKind)}>
            {CLIENT_KINDS.map((k) => (
              <option key={k} value={k}>{CLIENT_KIND_LABEL[k]}</option>
            ))}
          </Select>
        </Field>
        <Field label="회사 메일 도메인" hint="이 도메인 메일이 소통 기록에 저절로 붙습니다. gmail · naver 같은 개인 메일은 담당자 주소로 넣습니다.">
          <Input value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="예: vectorplan.example" />
        </Field>
        {error && <p className="text-[14px] text-nd-danger-text">{error}</p>}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
