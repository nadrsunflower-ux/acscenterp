"use client";

// ============================================================
//  프로젝트 워크스페이스 — 목록 (팀원 모두)
// ------------------------------------------------------------
//  행사 · 납품 건을 한곳에서 본다 — 상태 탭 · 검색 · 보기(일정 · 보드 · 달력 · 표), 큰 글씨 (2026-12-05 개편).
//  화면은 components/neander/projects/ProjectBoard.tsx.
//  재무 권한이 없으면 금액 · 손익 · 수금은 싣지 않는다 — 「표」 는 운영 표(일정 · 장비 · 남은 일).
//  재무 권한이 있으면 금액 칸을 채우고, 「표」 는 재무 › 프로젝트 손익과 같은 표, 보드에서 끌어 상태를 바꾼다.
//  데이터와 권한은 lib/neander/projects/view.ts 머리말.
// ============================================================
import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, Plus, SearchX } from "lucide-react";
import { Badge, Button, Card, EmptyState, ErrorState, Icon, LoadingState, Table, TableScroll, Td, Th, type Tone, Tr, cn } from "@/components/neander/ui";
import { DeliveryDate } from "@/components/neander/finance/DeliveryDate";
import { mdRange } from "@/components/neander/finance/EquipmentFields";
import { PROJECT_STATUS_LABEL, inStatusTab, isDimmedProjectStatus, projectSummary, sortProjects, type ProjectStatus, type ProjectStatusTab } from "@/lib/neander/finance/project";
import { equipmentText, hasEquipment } from "@/lib/neander/finance/equipment";
import { setFinProjectStatus } from "@/lib/neander/finance/client";
import { useProjects } from "@/lib/neander/projects/useProjects";
import type { ProjectView } from "@/lib/neander/projects/view";
import type { BoardItem } from "@/lib/neander/projects/board";
import { useFinance } from "@/components/neander/finance/FinanceProvider";
import { FinanceProjectsList, NewProjectDialog } from "@/components/neander/finance/FinanceProjectsList";
import { FinanceView, PROJECTS_BASE } from "@/components/neander/projects/FinanceView";
import { ProjectBoard } from "@/components/neander/projects/ProjectBoard";

/** 상태 → 의미 색 (재무 › 프로젝트 손익과 같음) */
const PROJECT_STATUS_TONE: Record<ProjectStatus, Tone> = {
  planning: "neutral",
  hold: "neutral",
  active: "accent",
  ongoing: "info",
  done: "success",
  cancelled: "danger",
};

export default function ProjectsPage() {
  const { financeAccess, loading } = useProjects();
  if (loading) return <LoadingState />;
  if (financeAccess) {
    return (
      <FinanceView>
        <ProjectsFinance />
      </FinanceView>
    );
  }
  return <ProjectsOps />;
}

const detailHref = (id: string) => `${PROJECTS_BASE}/${id}`;
const todosLeft = (p: { todos?: { done?: boolean }[] }) => (p.todos ?? []).filter((t) => !t.done).length;

/** 재무 권한자 — 금액 칸 · 보드 끌어 놓기 · 새 프로젝트 · 재무와 같은 표 */
function ProjectsFinance() {
  const router = useRouter();
  const { projects, transactions, loading, refresh } = useFinance();
  const [creating, setCreating] = useState(false);
  const items = useMemo<BoardItem[]>(
    () =>
      sortProjects(projects).map((p) => {
        const s = projectSummary(p, transactions);
        return {
          id: p.id,
          code: p.code,
          name: p.name,
          client: p.client,
          clientId: p.clientId,
          status: p.status,
          startDate: p.startDate,
          endDate: p.endDate,
          deliveryDate: p.deliveryDate,
          equipment: p.equipment,
          todosLeft: todosLeft(p),
          createdAt: p.createdAt,
          money: { revenue: s.revenue, received: s.received, unpaid: s.unpaid, profit: s.profitActual, margin: s.marginActual },
        };
      }),
    [projects, transactions],
  );
  if (loading) return <LoadingState />;
  return (
    <>
      <ProjectBoard
        items={items}
        money
        detailHref={detailHref}
        description="행사 · 납품 건의 일정 · 장비 · 금액을 한눈에 봅니다. 금액은 재무 권한이 있는 사람에게만 보입니다."
        onStatusChange={async (id, status) => {
          await setFinProjectStatus(id, status);
          await refresh();
        }}
        actions={
          <Button icon={Plus} size="lg" onClick={() => setCreating(true)} disabled={creating}>
            새 프로젝트
          </Button>
        }
        renderTable={(status, q) => <FinanceProjectsList base={PROJECTS_BASE} embedded={{ status, q }} />}
      />
      {creating && (
        <NewProjectDialog
          onCancel={() => setCreating(false)}
          onCreated={async (id) => {
            setCreating(false);
            await refresh();
            router.push(detailHref(id));
          }}
        />
      )}
    </>
  );
}

/** 재무 권한이 없는 팀원의 목록 — 일정 · 장비 · 남은 일만 */
function ProjectsOps() {
  const { projects, loading, error } = useProjects();
  const items = useMemo<BoardItem[]>(
    () =>
      projects.map((p) => ({
        id: p.id,
        code: p.code,
        name: p.name,
        client: p.client,
        clientId: p.clientId,
        status: p.status,
        startDate: p.startDate,
        endDate: p.endDate,
        deliveryDate: p.deliveryDate,
        equipment: p.equipment,
        todosLeft: todosLeft(p),
        createdAt: p.createdAt,
      })),
    [projects],
  );
  if (loading) return <LoadingState />;
  if (error) return <ErrorState description={error} />;
  return (
    <ProjectBoard
      items={items}
      money={false}
      detailHref={detailHref}
      description="행사 · 납품 건의 일정 · 장비 · 남은 일을 팀이 함께 봅니다. 금액 · 손익은 재무 권한이 있는 사람에게만 보입니다."
      renderTable={(status, q) => <OpsTable projects={projects} status={status} q={q} />}
    />
  );
}

/** 팀원 「표」 보기 — 예전 목록 표 그대로 */
function OpsTable({ projects, status, q }: { projects: ProjectView[]; status: ProjectStatusTab; q: string }) {
  const router = useRouter();
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return projects
      .filter((p) => inStatusTab(p.status, status))
      .filter((p) => !needle || [p.name, p.code, p.client ?? ""].some((s) => s.toLowerCase().includes(needle)));
  }, [projects, status, q]);
  const open = (id: string) => router.push(detailHref(id));

  return (
          <Card as="section" aria-label="프로젝트 목록" padding="none" className="min-w-0">
            {rows.length === 0 ? (
              <EmptyState icon={SearchX} title="조건에 맞는 프로젝트가 없습니다" className="py-10" />
            ) : (
              <TableScroll>
                <Table stack minWidth={980} aria-label="프로젝트 목록">
                  <thead>
                    <tr>
                      <Th sticky="left" className="pl-5">프로젝트</Th>
                      <Th>발주처</Th>
                      <Th>상태</Th>
                      <Th>진행 기간</Th>
                      <Th>납기</Th>
                      <Th>장비</Th>
                      <Th align="right">남은 일</Th>
                      <Th className="pr-5"><span className="sr-only">상세</span></Th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((p) => {
                      const left = (p.todos ?? []).filter((t) => !t.done).length;
                      return (
                        <Tr
                          key={p.id}
                          onClick={(e) => {
                            if ((e.target as HTMLElement).closest("a")) return;
                            open(p.id);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") open(p.id);
                          }}
                          tabIndex={0}
                          role="link"
                          aria-label={`${p.name} 상세`}
                          className={cn("cursor-pointer focus:bg-nd-accent-soft/60 focus:outline-none", isDimmedProjectStatus(p.status) && "opacity-45 transition-opacity hover:opacity-90 focus:opacity-100")}
                        >
                          <Td sticky="left" className="py-3 pl-5">
                            <Link href={detailHref(p.id)} className="block max-w-[28rem] truncate font-medium text-nd-fg hover:underline">
                              {p.name}
                            </Link>
                            <span className="text-nd-caption text-nd-fg-3">{p.code}</span>
                          </Td>
                          <Td className="max-w-[14rem] truncate py-3 text-nd-fg-2">
                            {p.clientId && p.clientId !== "-" ? (
                              <Link href={`/neander/clients/${p.clientId}`} className="hover:underline" title="발주처 화면으로">
                                {p.client || "발주처"}
                              </Link>
                            ) : (
                              p.client || "—"
                            )}
                          </Td>
                          <Td className="whitespace-nowrap py-3">
                            <Badge tone={PROJECT_STATUS_TONE[p.status]} dot>{PROJECT_STATUS_LABEL[p.status]}</Badge>
                          </Td>
                          <Td className="whitespace-nowrap py-3 text-nd-fg-2">
                            {p.startDate || p.endDate ? mdRange(p.startDate ?? p.endDate!, p.endDate ?? p.startDate!) : "—"}
                          </Td>
                          <Td className="py-3 text-nd-caption text-nd-fg-2">
                            <DeliveryDate project={p} />
                          </Td>
                          <Td className={cn("whitespace-nowrap py-3", hasEquipment(p.equipment) ? "text-nd-fg-2" : "text-nd-fg-4")}>
                            {hasEquipment(p.equipment) ? equipmentText(p.equipment) : "—"}
                          </Td>
                          <Td num className="py-3">{left > 0 ? `${left}건` : <span className="text-nd-fg-4">—</span>}</Td>
                          <Td className="pr-5"><Icon icon={ChevronRight} size={16} className="text-nd-fg-3" /></Td>
                        </Tr>
                      );
                    })}
                  </tbody>
                </Table>
              </TableScroll>
            )}
          </Card>
  );
}
