"use client";

// ============================================================
//  프로젝트 워크스페이스 — 목록 (2026-12-05 사용자 승인 목업 A · B · C)
// ------------------------------------------------------------
//  상태 칩(켜고 끄기 · 맨 앞 「전체」 — 2026-12-23) · 검색 · 보기(일정 · 보드 · 달력 · 표)를 한 줄에, 그 밑에 장비가 모자라는 날을 큰 띠로.
//    일정 — 날짜 순 큰 줄(이번 주 · 다음 주 · 이번 달 남은 날 · 달마다 · 지난 일정) + 오른쪽 장비 · 날짜 없는 건
//    보드 — 상태별 기둥에 큰 카드. 옮길 수 있으면(onStatusChange) 카드를 끌어 다른 기둥에 놓아 상태를 바꾼다
//    달력 — 일주일이 한 줄인 보통 달력. 날짜 칸에 그날 쓰는 장비를 글로, 모자라면 칸이 빨갛다
//    주   — 일주일을 시간 칸으로(구글 캘린더처럼) · 팀 일정 · 인력 배지 · 모자라는 시간대 (2026-12-11, WeekView.tsx)
//  장비는 팀 일정에 적은 시간으로 센다 — 일정이 없는 프로젝트만 하루 단위 (equipment.ts)
//    표   — 바깥이 준 표(재무 권한자는 프로젝트 손익 표, 팀원은 운영 표)
//  글씨는 13px 아래로 내리지 않는다 — 이름 19~21px, 숫자 18px 이상 (사용자: 작은 글씨를 읽기 힘들다).
//  계산은 lib/neander/projects/board.ts.
// ============================================================
import { useMemo, useState, type DragEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, CalendarClock, CalendarDays, ChevronLeft, ChevronRight, Columns3, FolderOpen, List, Check, Minus, SearchX, Table2, Truck, Wrench } from "lucide-react";
import { Card, EmptyState, Icon, Input, PageHeader, PageShell, SearchInput, Select, cn, useStickyState, useToast } from "@/components/neander/ui";
import { addDays, todayStrKST } from "@/lib/neander/format";
import { EQUIPMENT_KINDS, EQUIPMENT_LABEL, equipmentByDay, type EquipmentProject } from "@/lib/neander/finance/equipment";
import { useAppData } from "@/components/neander/app-data";
import { useTeamSchedules } from "@/lib/neander/projects/useTeamSchedules";
import { WeekView } from "@/components/neander/projects/WeekView";
import { StatusPicker, StatusPill } from "@/components/neander/projects/StatusPicker";
import { EVENT_ROW_PX, EquipmentByEvent } from "@/components/neander/projects/EquipmentByEvent";
import { calName } from "@/lib/neander/finance/project-calendar";
import { PROJECT_STATUSES, PROJECT_STATUS_LABEL, inStatusTab, type ProjectStatus } from "@/lib/neander/finance/project";
import {
  EMPTY_SCHEDULE_FILTER,
  MONEY_FILTER_LABEL,
  OWNED,
  PERIOD_FILTER_LABEL,
  PROJECT_VIEW_LABEL,
  SCHEDULE_ORDER_LABEL,
  createdYmd,
  registeredGroups,
  type ScheduleOrder,
  filterSchedule,
  isFiltering,
  type EquipFilter,
  type MoneyFilter,
  type PeriodFilter,
  type ScheduleFilter,
  calendarWeeks,
  daysUntil,
  ddayLabel,
  ddayTone,
  inShortage,
  itemRange,
  mdLabel,
  monthTitle,
  peakUse,
  phasedLabel,
  rangeLabel,
  setupRange,
  teardownRange,
  withTeardown,
  barRange,
  barSegments,
  shiftYm,
  shortagesAhead,
  sundayOf,
  upcomingGroups,
  weekBars,
  weekdayKo,
  type BoardItem,
  type ProjectView3,
} from "@/lib/neander/projects/board";

const won = (n: number) => Math.round(n).toLocaleString("ko-KR");
const equipWords = (e: BoardItem["equipment"]) =>
  EQUIPMENT_KINDS.filter((k) => (e?.[k] ?? 0) > 0)
    .map((k) => `${EQUIPMENT_LABEL[k]} ${e![k]}대`)
    .join(" · ");

export { StatusPill } from "@/components/neander/projects/StatusPicker";

const DD_TONE = { hot: "bg-nd-danger-soft text-nd-danger-text", warm: "bg-nd-warning-soft text-nd-warning-text", cool: "bg-slate-100 text-nd-fg-2" } as const;
export function DdayBadge({ n, className }: { n: number; className?: string }) {
  return <span className={cn("inline-flex h-[30px] items-center whitespace-nowrap rounded-lg px-3 text-[16px] font-extrabold", DD_TONE[n < 0 ? "cool" : ddayTone(n)], className)}>{ddayLabel(n)}</span>;
}

/** 날짜 글자 — 세팅 · 철수하는 날이 따로 있으면 진한 파랑 칩 「세팅 12/22(화)」 · 「진행 12/23(수) ~ 1/30(토)」 · 「철수 1/31(일)」 (2026-12-23) */
function PhasedDates({ item, className }: { item: BoardItem; className?: string }) {
  const r = itemRange(item);
  if (!r) return null;
  const su = setupRange(item);
  const td = teardownRange(item);
  if (!su && !td) return <span className={cn("whitespace-nowrap", className)}>{rangeLabel(r)}</span>;
  const chip = "inline-flex h-[28px] items-center gap-1 whitespace-nowrap rounded-lg bg-blue-800 px-2.5 text-[15px] font-extrabold text-white";
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-x-2 gap-y-1", className)}>
      {su && (
        <span className={chip}>
          <Icon icon={Wrench} size={15} />
          세팅 {rangeLabel(su)}
        </span>
      )}
      <span className="whitespace-nowrap">진행 {rangeLabel({ from: su ? addDays(su.to, 1) : r.from, to: r.to })}</span>
      {td && (
        <span className={chip}>
          <Icon icon={Truck} size={15} />
          철수 {rangeLabel(td)}
        </span>
      )}
    </span>
  );
}

/** 상태 거르기 칩 — 켜면 진하게 + 체크, 끄면 흰 바탕 + 빈 네모. 「전체」가 일부만 켜졌으면 가로줄 */
function StatusChip({ label, n, on, partial, onClick }: { label: string; n: number; on: boolean; partial?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={partial ? "mixed" : on}
      onClick={onClick}
      className={cn(
        "flex h-11 items-center gap-2 whitespace-nowrap rounded-xl px-3 text-[16px] font-semibold transition-colors sm:px-3.5 sm:text-[17px]",
        on ? "bg-nd-fg text-white" : "text-nd-fg-2 hover:bg-nd-sunken",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "grid h-5 w-5 flex-none place-items-center rounded-md border-2",
          on ? "border-white bg-white text-nd-fg" : partial ? "border-nd-fg bg-nd-fg text-white" : "border-slate-400 bg-white",
        )}
      >
        {on ? <Icon icon={Check} size={14} strokeWidth={3} /> : partial ? <Icon icon={Minus} size={14} strokeWidth={3} /> : null}
      </span>
      {label}
      <span className={cn("rounded-full px-2.5 py-0.5 text-[15px] font-bold", on ? "bg-white/20 text-white" : "bg-nd-page text-nd-fg-3")}>{n}</span>
    </button>
  );
}

const VIEW_ICON = { upcoming: List, board: Columns3, calendar: CalendarDays, week: CalendarClock, table: Table2 } as const;

export interface ProjectBoardProps {
  items: BoardItem[];
  /** 금액 칸을 그리는가 (재무 권한자) */
  money: boolean;
  detailHref: (id: string) => string;
  /** 있으면 보드에서 카드를 끌어 상태를 바꾼다 */
  onStatusChange?: (id: string, status: ProjectStatus) => Promise<void>;
  /** 「표」 보기 — 바깥이 그린다 */
  renderTable: (status: ProjectStatus[], q: string) => ReactNode;
  /** 제목 줄 오른쪽 (새 프로젝트 등) */
  actions?: ReactNode;
  description: string;
}

export function ProjectBoard({ items, money, detailHref, onStatusChange, renderTable, actions, description }: ProjectBoardProps) {
  const today = todayStrKST();
  // 상태 거르기 — 켠 상태들만 보인다 (2026-12-23 사용자: 체크박스처럼 켜고 끄기 · 맨 앞 「전체」로 한 번에).
  // 처음엔 예전 「심사·진행」 탭과 같게 심사 중 + 진행 중.
  const [status, setStatus] = useStickyState<ProjectStatus[]>(
    "projects.statuses",
    ["planning", "active"],
    (v) => Array.isArray(v) && v.every((x) => (PROJECT_STATUSES as readonly string[]).includes(x as string)),
  );
  const [view, setView] = useStickyState<ProjectView3>("projects.view", "upcoming");
  const [q, setQ] = useState("");
  const [month, setMonth] = useState(today.slice(0, 7));
  const [week, setWeek] = useState(() => sundayOf(today));
  // 휴대폰의 「주」 보기가 펼치는 하루 — 장비 부족 띠에서 넘어오면 그날
  const [day, setDay] = useState(today);
  const { members } = useAppData();
  const toast = useToast();

  // 목록 줄의 상태 알약에서 바로 바꾼다 (2026-12-24) — 켜 두지 않은 상태로 바꾸면 목록에서 빠진다고 알린다
  const pickStatus = onStatusChange
    ? async (p: BoardItem, to: ProjectStatus) => {
        try {
          await onStatusChange(p.id, to);
          const hidden = !status.includes(to);
          toast.success(`「${calName(p.name)}」 을 ${PROJECT_STATUS_LABEL[to]}(으)로 바꿨습니다.${hidden ? ` 「${PROJECT_STATUS_LABEL[to]}」이 꺼져 있어 목록에서 빠집니다.` : ""}`);
        } catch (err) {
          toast.error(err instanceof Error ? err.message : "상태를 바꾸지 못했습니다.");
        }
      }
    : undefined;

  // 팀 일정 — 「주」 보기의 시간 칸, 그리고 장비를 시간으로 세는 근거 (equipment.ts EquipmentBlock)
  const schedules = useTeamSchedules();

  const equipProjects: EquipmentProject[] = items;
  const byDay = useMemo(() => equipmentByDay(equipProjects, schedules), [equipProjects, schedules]);
  const shortages = useMemo(() => shortagesAhead(equipProjects, today, schedules), [equipProjects, today, schedules]);

  const needle = q.trim().toLowerCase();
  // 철수일은 팀 일정의 「철수」에서 — 달력 · 주 막대가 그날까지 이어진다 (2026-12-23)
  const dressed = useMemo(() => withTeardown(items, schedules), [items, schedules]);
  const shown = useMemo(
    () => dressed.filter((p) => inStatusTab(p.status, status)).filter((p) => !needle || [p.name, p.code, p.client ?? ""].some((s) => s.toLowerCase().includes(needle))),
    [dressed, status, needle],
  );

  // 건이 없는 상태는 칩을 그리지 않는다 — 켜 둔 것은 0건이어도 남긴다(끌 수 있게)
  const chips = PROJECT_STATUSES.map((st) => ({ key: st, label: PROJECT_STATUS_LABEL[st], n: items.filter((p) => p.status === st).length })).filter(
    (t) => t.n > 0 || status.includes(t.key),
  );
  const allOn = chips.every((t) => status.includes(t.key));
  const noneOn = status.length === 0;
  const toggle = (st: ProjectStatus) => setStatus((cur) => (cur.includes(st) ? cur.filter((x) => x !== st) : PROJECT_STATUSES.filter((x) => x === st || cur.includes(x))));
  const toggleAll = () => setStatus(allOn ? [] : [...PROJECT_STATUSES]);

  return (
    <PageShell width="wide">
      <PageHeader title="프로젝트" description={description} className="mb-5" actions={actions} />

      {/* ---- 상태 탭 · 검색 · 보기 ---- */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex w-full flex-wrap items-center gap-3 md:w-auto">
          <div role="group" aria-label="프로젝트 상태 — 켠 상태만 보입니다" className="flex flex-wrap items-center gap-1 rounded-2xl bg-nd-content p-1.5 shadow-nd-card">
            <StatusChip label="전체" n={items.length} on={allOn} partial={!allOn && !noneOn} onClick={toggleAll} />
            <span aria-hidden className="mx-1 h-7 w-px bg-nd-line" />
            {chips.map((t) => (
              <StatusChip key={t.key} label={t.label} n={t.n} on={status.includes(t.key)} onClick={() => toggle(t.key)} />
            ))}
          </div>
          <SearchInput size="lg" className="w-full sm:w-80 [&_input]:text-[16px]" value={q} onValueChange={setQ} placeholder="프로젝트 · 발주처 찾기" ariaLabel="프로젝트 찾기" />
        </div>
        <div role="tablist" aria-label="보기" className="flex w-full rounded-2xl sm:w-auto bg-slate-200/70 p-1">
          {(Object.keys(PROJECT_VIEW_LABEL) as ProjectView3[]).map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              onClick={() => setView(v)}
              className={cn("flex h-11 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-1 text-[16px] font-semibold sm:h-10 sm:flex-none sm:gap-2 sm:px-4", view === v ? "bg-nd-content text-nd-fg shadow-sm" : "text-nd-fg-2 hover:text-nd-fg")}
            >
              <Icon icon={VIEW_ICON[v]} size={17} />
              {PROJECT_VIEW_LABEL[v]}
            </button>
          ))}
        </div>
      </div>

      {/* ---- 장비가 모자라는 날 ---- */}
      {shortages.length > 0 && (
        <ShortageBanner
          shortages={shortages}
          onShow={() => {
            setWeek(sundayOf(shortages[0].from));
            setDay(shortages[0].from);
            setView("week");
          }}
        />
      )}

      {items.length === 0 ? (
        <EmptyState icon={FolderOpen} title="아직 프로젝트가 없습니다" />
      ) : noneOn ? (
        <Card className="flex flex-col items-center gap-3 px-6 py-14 text-center">
          <Icon icon={SearchX} size={32} className="text-nd-fg-3" />
          <p className="text-[21px] font-extrabold">켠 상태가 없습니다</p>
          <p className="text-[17px] text-nd-fg-2">위에서 보고 싶은 상태를 눌러 켜거나, 「전체」를 눌러 한 번에 켜세요.</p>
          <button type="button" onClick={toggleAll} className="mt-2 h-12 rounded-xl bg-nd-fg px-6 text-[17px] font-bold text-white hover:brightness-110">
            전체 켜기
          </button>
        </Card>
      ) : view === "table" ? (
        renderTable(status, q)
      ) : view === "week" ? (
        <WeekView items={shown} all={items} schedules={schedules} members={members} byDay={byDay} shortages={shortages} today={today} week={week} setWeek={setWeek} day={day} setDay={setDay} detailHref={detailHref} />
      ) : shown.length === 0 && view !== "calendar" ? (
        <EmptyState icon={SearchX} title="조건에 맞는 프로젝트가 없습니다" className="py-12" />
      ) : view === "upcoming" ? (
        <UpcomingView items={shown} all={items} money={money} today={today} byDay={byDay} shortages={shortages} detailHref={detailHref} onPickStatus={pickStatus} />
      ) : view === "board" ? (
        <BoardView items={shown} status={status} money={money} today={today} shortages={shortages} detailHref={detailHref} onStatusChange={onStatusChange} />
      ) : (
        <CalendarView items={shown.filter((p) => p.status !== "cancelled")} month={month} setMonth={setMonth} today={today} byDay={byDay} shortages={shortages} detailHref={detailHref} />
      )}
    </PageShell>
  );
}

// ---- 장비 부족 띠 ----------------------------------------------------

function ShortageBanner({ shortages, onShow }: { shortages: ReturnType<typeof shortagesAhead>; onShow: () => void }) {
  const c = shortages[0];
  const when = c.from === c.to ? `${Number(c.from.slice(5, 7))}월 ${Number(c.from.slice(8, 10))}일(${weekdayKo(c.from)})` : rangeLabel(c);
  return (
    <div role="alert" className="mb-5 flex flex-wrap items-center gap-3 rounded-2xl border-2 border-red-300 bg-nd-danger-soft px-4 py-4 sm:gap-4 sm:px-6">
      <Icon icon={AlertTriangle} size={30} className="shrink-0 text-nd-danger" />
      <div className="min-w-0 flex-1">
        <div className="break-keep text-[18px] font-extrabold leading-snug text-nd-danger-text sm:text-[20px] sm:leading-normal">
          {when}
          {c.time ? ` ${c.time}` : ""} {EQUIPMENT_LABEL[c.kind]}가 {c.need - c.owned}대 모자랍니다
        </div>
        <div className="mt-1 break-keep text-[16px] text-red-900">
          필요 {c.need}대 · 보유 {c.owned}대 — {c.users.map((u) => `${calName(u.name)} ${u.count}대`).join(" + ")}
          {shortages.length > 1 && <span className="font-semibold"> · 다른 날 {shortages.length - 1}건 더</span>}
        </div>
      </div>
      <button type="button" onClick={onShow} className="h-11 w-full whitespace-nowrap rounded-xl border border-red-300 bg-white px-5 sm:w-auto text-[16px] font-bold text-nd-danger-text hover:bg-red-50">
        그 주 시간표 보기 →
      </button>
    </div>
  );
}

// ---- 일정 ----------------------------------------------------------

/** 받을 돈 · 받은 돈을 세는 상태 — 따낸 일만. 보류 · 정기는 계약 합계가 실제 청구와 어긋난다 */
const BOOKED_STATUSES: ProjectStatus[] = ["active", "done"];

function UpcomingView({
  items,
  all,
  money,
  today,
  byDay,
  shortages,
  detailHref,
  onPickStatus,
}: {
  items: BoardItem[];
  all: BoardItem[];
  money: boolean;
  today: string;
  byDay: ReturnType<typeof equipmentByDay>;
  shortages: ReturnType<typeof shortagesAhead>;
  detailHref: (id: string) => string;
  onPickStatus?: (p: BoardItem, to: ProjectStatus) => Promise<void>;
}) {
  const [filter, setFilter] = useStickyState<ScheduleFilter>("projects.scheduleFilter", EMPTY_SCHEDULE_FILTER, isScheduleFilter);
  // 돈 필터는 재무 권한이 있을 때만 — 없는 사람에게 기억된 값이 남아도 무시한다
  const f = useMemo<ScheduleFilter>(() => (money ? filter : { ...filter, money: "all" }), [filter, money]);
  const filtered = useMemo(() => filterSchedule(items, f, today, shortages), [items, f, today, shortages]);
  const byCreated = f.order === "created";
  const dated = useMemo(() => upcomingGroups(filtered, today), [filtered, today]);
  const undated = dated.undated;
  // 등록순이면 날짜가 없는 건도 목록에 넣어 등록한 달마다 묶는다
  const groups = useMemo(() => (byCreated ? registeredGroups(filtered) : dated.groups), [byCreated, filtered, dated]);
  const ym = today.slice(0, 7);
  const monthEnd = addDays(`${shiftYm(ym, 1)}-01`, -1);
  const peak = useMemo(() => peakUse(byDay, today, monthEnd), [byDay, today, monthEnd]);

  // 머리 숫자 — 탭 · 검색과 상관없이 전체로
  const live = all.filter((p) => p.status !== "cancelled" && p.status !== "hold");
  const thisMonth = live
    .map((p) => ({ p, r: itemRange(p) }))
    .filter((x) => x.r && x.r.to >= today && x.r.from <= monthEnd)
    .sort((a, b) => a.r!.from.localeCompare(b.r!.from));
  const active = all.filter((p) => p.status === "active");
  const planning = all.filter((p) => p.status === "planning");
  const sum = (ps: BoardItem[], f: (m: NonNullable<BoardItem["money"]>) => number) => ps.reduce((s, p) => s + (p.money ? f(p.money) : 0), 0);
  // 받을 돈 · 받은 돈은 따낸 일(진행 중 · 완료)만 센다. 심사 중 견적은 받을 돈이 아니고,
  // 보류 · 정기는 계약 합계가 실제 청구와 어긋나 숫자를 부풀린다.
  const booked = all.filter((p) => BOOKED_STATUSES.includes(p.status));
  const unpaid = sum(booked, (m) => m.unpaid);
  // 끝났는데 못 받은 돈(받으러 가야 하는 돈)과 아직 진행 중이라 받을 돈을 나눠 보인다
  const owing = (st: ProjectStatus) => booked.filter((p) => p.status === st && (p.money?.unpaid ?? 0) > 0);
  const doneOwing = owing("done");
  const activeOwing = owing("active");
  const tiles: { label: string; value: string; sub: string; tone: string; split?: { label: string; value: number; count: number; tone: string }[] }[] = [
    { label: "이번 달 행사", value: `${thisMonth.length}건`, sub: thisMonth[0] ? `다음: ${mdLabel(thisMonth[0].r!.from)} ${calName(thisMonth[0].p.name)}` : "남은 행사가 없습니다", tone: "text-nd-fg" },
    { label: "진행 중", value: `${active.length}건`, sub: money ? `계약 ${won(sum(active, (m) => m.revenue))}원 · 공급가액` : "수주해서 준비 · 운영 중", tone: "text-nd-accent-strong" },
    { label: "심사 중", value: `${planning.length}건`, sub: money ? `견적 ${won(sum(planning, (m) => m.revenue))}원 · 공급가액` : "견적을 보내고 답을 기다리는 건", tone: "text-nd-fg-2" },
    money
      ? {
          label: "미수금",
          value: `${won(unpaid)}원`,
          sub: `입금 완료 ${won(sum(booked, (m) => m.received))}원 · 부가세 포함`,
          tone: "text-nd-income-text",
          split: [
            { label: "완료 · 못 받음", value: sum(doneOwing, (m) => m.unpaid), count: doneOwing.length, tone: "text-nd-danger-text" },
            { label: "진행 중", value: sum(activeOwing, (m) => m.unpaid), count: activeOwing.length, tone: "text-nd-warning-text" },
          ],
        }
      : { label: "장비가 모자라는 날", value: `${shortages.length}건`, sub: shortages[0] ? `가장 가까운 날 ${mdLabel(shortages[0].from)}` : "겹치는 날이 없습니다", tone: shortages.length ? "text-nd-danger-text" : "text-nd-success-text" },
  ];

  return (
    <>
      <div className="mb-5 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        {tiles.map((t, i) => (
          <Card key={t.label} padding="none" className={cn("px-4 py-4 sm:px-6 sm:py-5", (i === 0 || i === 3) && "col-span-2 sm:col-span-1")}>
            <div className="text-[17px] font-bold text-nd-fg-2">{t.label}</div>
            <div className={cn("nd-num mt-1 text-[28px] font-extrabold leading-tight sm:text-[34px]", t.tone)}>{t.value}</div>
            {t.split && (
              <div className="mt-1.5 space-y-0.5">
                {t.split.map((r) => (
                  <div key={r.label} className="flex items-baseline gap-2 text-[16px]">
                    <span className="w-[112px] shrink-0 font-bold text-nd-fg-2">{r.label}</span>
                    <span className={cn("nd-num font-extrabold", r.value > 0 ? r.tone : "text-nd-fg-4")}>{won(r.value)}원</span>
                    {r.count > 0 && <span className="text-[15px] text-nd-fg-3">{r.count}건</span>}
                  </div>
                ))}
              </div>
            )}
            <div className="mt-1 break-keep text-[15px] text-nd-fg-3 sm:truncate">{t.sub}</div>
          </Card>
        ))}
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_400px]">
        <Card as="section" aria-label="다가오는 일정" padding="none" className="nd-wide-box overflow-hidden">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3 px-4 pb-4 pt-5 sm:px-6">
            <h2 className="mr-2 text-[22px] font-extrabold">일정</h2>
            <ScheduleFilterBar filter={f} setFilter={setFilter} money={money} />
          </div>
          {groups.length === 0 && (
            <p className="border-t border-nd-line px-4 py-8 text-[17px] sm:px-6 text-nd-fg-3">
              {isFiltering(f) ? "고른 조건에 맞는 일정이 없습니다." : "날짜가 정해진 프로젝트가 없습니다. 옆이나 아래의 「날짜가 아직 없는 건」 을 보세요."}
            </p>
          )}
          {groups.map((g) => (
            <div key={g.key}>
              <div className={cn("flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-t border-nd-line bg-nd-sunken px-4 py-3 text-[18px] sm:px-6 font-extrabold", g.past ? "text-nd-fg-3" : "text-nd-fg")}>
                <span>
                  {g.label} <span className="font-semibold text-nd-fg-3">· {g.items.length}건</span>
                </span>
                {money && <MoneyTotals items={g.items.map((x) => x.item)} />}
              </div>
              {g.items.map(({ item, range }) => (
                <UpcomingRow key={item.id} item={item} range={range} past={byCreated ? !!range && range.to < today : g.past} today={today} money={money} short={inShortage(item.id, shortages)} href={detailHref(item.id)} showCreated={byCreated} onPickStatus={onPickStatus} />
              ))}
            </div>
          ))}
          {money && groups.length > 0 && (
            <div className="border-t-2 border-nd-line bg-nd-sunken px-4 py-4 sm:px-6">
              <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 text-[19px] font-extrabold">
                <span>
                  합계 <span className="font-semibold text-nd-fg-3">· {groups.reduce((n, g) => n + g.items.length, 0)}건</span>
                </span>
                <MoneyTotals items={groups.flatMap((g) => g.items.map((x) => x.item))} />
              </div>
              <div className="mt-1 break-keep text-[14px] text-nd-fg-3 sm:text-right">
                계약 · 견적은 공급가액, 입금 완료 · 미수금은 부가세 포함{!byCreated && ` · 날짜가 없는 건은 빠짐${undated.length ? ` (${undated.length}건)` : ""}`}
              </div>
            </div>
          )}
        </Card>

        <div className="flex flex-col gap-5">
          <Card as="section" aria-label="이번 달 장비" padding="none" className="px-4 py-5 sm:px-6">
            <h2 className="mb-1 text-[20px] font-extrabold">{Number(ym.slice(5, 7))}월 장비</h2>
            {EQUIPMENT_KINDS.map((k) => {
              const p = peak[k];
              const bad = p.used > OWNED[k];
              return (
                <div key={k} className="flex items-center justify-between border-t border-nd-line py-3.5 first-of-type:border-t-0">
                  <div>
                    <div className="text-[18px] font-bold">{EQUIPMENT_LABEL[k]}</div>
                    <div className="text-[15px] text-nd-fg-3">보유 {OWNED[k]}대{p.date ? ` · 가장 많이 쓰는 날 ${mdLabel(p.date)}` : " · 남은 날에 쓰는 일 없음"}</div>
                  </div>
                  <div className={cn("nd-num text-[26px] font-extrabold", bad ? "text-nd-danger-text" : p.used ? "text-nd-success-text" : "text-nd-fg-4")}>
                    {p.used}/{OWNED[k]}
                  </div>
                </div>
              );
            })}
          </Card>
          <Card as="section" aria-label="날짜가 아직 없는 건" padding="none" className="px-4 py-5 sm:px-6">
            <h2 className="text-[20px] font-extrabold">
              날짜가 아직 없는 건 <span className="text-nd-fg-3">{undated.length}</span>
            </h2>
            {undated.length === 0 && <p className="pt-3 text-[16px] text-nd-fg-3">없습니다.</p>}
            {undated.map((p) => (
              <Link key={p.id} href={detailHref(p.id)} className="block border-t border-nd-line py-3.5 first-of-type:border-t-0 hover:bg-nd-sunken">
                <div className="text-[17px] font-bold">{p.name}</div>
                <div className="mt-1 flex items-center gap-2 text-[15px] text-nd-fg-3">
                  <span className="truncate">{p.client || "발주처 없음"}</span>
                  <StatusPill status={p.status} className="h-[26px] px-2.5 text-[13px]" />
                </div>
              </Link>
            ))}
          </Card>
        </div>
      </div>
    </>
  );
}

function UpcomingRow({
  item,
  range,
  past,
  today,
  money,
  short,
  href,
  showCreated,
  onPickStatus,
}: {
  item: BoardItem;
  /** 등록순에서는 날짜가 없는 건도 온다 */
  range: { from: string; to: string } | null;
  past: boolean;
  today: string;
  money: boolean;
  short: boolean;
  href: string;
  /** 등록순 — 언제 등록했는지 같이 보인다 */
  showCreated?: boolean;
  /** 있으면 상태 알약을 눌러 바로 바꾼다 */
  onPickStatus?: (p: BoardItem, to: ProjectStatus) => Promise<void>;
}) {
  const n = range ? daysUntil(range.from, today) : null;
  const ongoingNow = !!range && range.from <= today && range.to >= today;
  const created = showCreated ? createdYmd(item.createdAt) : null;
  const eq = equipWords(item.equipment);
  return (
    <Link
      href={href}
      className={cn(
        // 좁으면 날짜 | 나머지 두 칸으로 쌓고, 넓으면 한 줄로 편다
        "grid grid-cols-[60px_minmax(0,1fr)] items-start gap-x-3.5 gap-y-2 border-t border-nd-line px-4 py-4 hover:bg-nd-sunken sm:px-6 wide:items-center wide:gap-5",
        money ? "wide:grid-cols-[88px_minmax(0,1fr)_auto_210px]" : "wide:grid-cols-[88px_minmax(0,1fr)_auto]",
        past && "opacity-75",
      )}
    >
      {range ? (
        <div className="row-span-3 rounded-2xl bg-nd-page py-2 text-center wide:row-span-1">
          <div className="text-[15px] font-bold text-nd-fg-3">{Number(range.from.slice(5, 7))}월</div>
          <div className="nd-num text-[26px] font-extrabold leading-tight wide:text-[30px]">{Number(range.from.slice(8, 10))}</div>
          <div className="text-[15px] font-semibold text-nd-fg-2">{weekdayKo(range.from)}<span className="hidden wide:inline">요일</span></div>
        </div>
      ) : (
        <div className="row-span-3 flex min-h-[88px] items-center justify-center rounded-2xl bg-nd-page text-center text-[16px] font-bold leading-snug text-nd-fg-3 wide:row-span-1 wide:h-full">
          날짜
          <br />
          미정
        </div>
      )}
      <div className="min-w-0">
        <div className="mb-1.5 flex flex-wrap items-center gap-x-2 gap-y-1.5 wide:gap-2.5">
          {ongoingNow ? (
            <span className="inline-flex h-[30px] items-center rounded-lg bg-nd-accent-soft px-3 text-[16px] font-extrabold text-nd-accent-strong">진행하는 날</span>
          ) : n !== null ? (
            <DdayBadge n={n} />
          ) : null}
          <StatusPicker status={item.status} onChange={onPickStatus ? (to) => onPickStatus(item, to) : undefined} />
          {range && <PhasedDates item={item} className="text-[16px] font-semibold text-nd-fg-2" />}
          {created && <span className="whitespace-nowrap rounded-lg bg-nd-sunken px-2.5 py-0.5 text-[15px] font-semibold text-nd-fg-2">{mdLabel(created)} 등록</span>}
        </div>
        <div className="break-keep text-[18px] font-extrabold leading-snug tracking-tight wide:truncate wide:text-[20px] wide:leading-normal">{item.name}</div>
        <div className="mt-0.5 truncate text-[16px] text-nd-fg-3">{item.client || "발주처 없음"}</div>
      </div>
      <div className={cn("col-start-2 min-w-0 wide:col-start-auto", !eq && "hidden wide:block")}>
        {eq ? (
          <span className={cn("inline-flex min-h-8 items-center break-keep rounded-lg px-3 py-1 text-[15px] font-semibold leading-snug wide:h-8 wide:whitespace-nowrap wide:py-0", short ? "bg-nd-danger-soft text-nd-danger-text ring-1 ring-inset ring-red-300" : "bg-nd-page text-nd-fg")}>
            {short && <Icon icon={AlertTriangle} size={15} className="mr-1.5 shrink-0" />}
            {eq}
          </span>
        ) : (
          <span className="text-[15px] text-nd-fg-4">장비 없음</span>
        )}
      </div>
      {money && (
        <div className="col-start-2 flex flex-wrap items-baseline gap-x-2 wide:col-start-auto wide:block wide:text-right">
          <div className="nd-num text-[19px] font-extrabold">{item.money && item.money.revenue ? `${won(item.money.revenue)}원` : "—"}</div>
          <div className="text-[14px] text-nd-fg-3">{item.status === "planning" ? "견적" : "계약"} · 공급가액</div>
          <PaidLines item={item} />
        </div>
      )}
    </Link>
  );
}

const isScheduleFilter = (v: unknown): boolean => {
  const o = v as Partial<ScheduleFilter> | null;
  return !!o && typeof o === "object" && !!o.period && o.period in PERIOD_FILTER_LABEL && !!o.money && o.money in MONEY_FILTER_LABEL && typeof o.equip === "string";
};

const EQUIP_FILTER_LABEL: Record<EquipFilter, string> = {
  all: "전체",
  any: "장비 쓰는 건",
  photobooth: "포토부스",
  sajuBooth: "로봇 부스",
  kiosk: "키오스크",
  short: "장비가 모자라는 건",
};

/** 일정 목록 머리의 걸러내기 — 기간 · 돈 상태(재무 권한만) · 장비. 고른 값은 이 컴퓨터에 기억된다 */
function ScheduleFilterBar({ filter, setFilter, money }: { filter: ScheduleFilter; setFilter: (f: ScheduleFilter) => void; money: boolean }) {
  const set = (patch: Partial<ScheduleFilter>) => setFilter({ ...filter, ...patch });
  // 이름 글자(기간 · 돈 · 장비)는 줄지도 줄바꿈되지도 않게 — 좁아지면 칸 전체가 다음 줄로 넘어간다
  const label = "flex min-w-0 items-center gap-2 whitespace-nowrap text-[16px] font-bold text-nd-fg-2 sm:shrink-0";
  const select = "text-[16px] font-semibold";
  return (
    <div className="grid w-full grid-cols-2 gap-x-3 gap-y-3 sm:flex sm:w-auto sm:flex-wrap sm:items-center sm:gap-x-5">
      <label className={label}>
        정렬
        <Select size="lg" className={select} value={filter.order ?? "date"} onChange={(e) => set({ order: e.target.value as ScheduleOrder })}>
          {(Object.keys(SCHEDULE_ORDER_LABEL) as ScheduleOrder[]).map((k) => (
            <option key={k} value={k}>
              {SCHEDULE_ORDER_LABEL[k]}
            </option>
          ))}
        </Select>
      </label>
      <label className={label}>
        기간
        <Select size="lg" className={select} value={filter.period} onChange={(e) => set({ period: e.target.value as PeriodFilter })}>
          {(Object.keys(PERIOD_FILTER_LABEL) as PeriodFilter[]).map((k) => (
            <option key={k} value={k}>
              {PERIOD_FILTER_LABEL[k]}
            </option>
          ))}
        </Select>
      </label>
      {filter.period === "custom" && (
        <span className="col-span-2 flex items-center gap-2 whitespace-nowrap text-[16px] text-nd-fg-2 sm:shrink-0">
          <Input size="lg" type="date" aria-label="처음 날" className="text-[16px]" value={filter.from ?? ""} onChange={(e) => set({ from: e.target.value || undefined })} />~
          <Input size="lg" type="date" aria-label="끝날" className="text-[16px]" value={filter.to ?? ""} onChange={(e) => set({ to: e.target.value || undefined })} />
        </span>
      )}
      {money && (
        <label className={label}>
          돈
          <Select size="lg" className={select} value={filter.money} onChange={(e) => set({ money: e.target.value as MoneyFilter })}>
            {(Object.keys(MONEY_FILTER_LABEL) as MoneyFilter[]).map((k) => (
              <option key={k} value={k}>
                {MONEY_FILTER_LABEL[k]}
              </option>
            ))}
          </Select>
        </label>
      )}
      <label className={label}>
        장비
        <Select size="lg" className={select} value={filter.equip} onChange={(e) => set({ equip: e.target.value as EquipFilter })}>
          {(Object.keys(EQUIP_FILTER_LABEL) as EquipFilter[]).map((k) => (
            <option key={k} value={k}>
              {EQUIP_FILTER_LABEL[k]}
            </option>
          ))}
        </Select>
      </label>
      {isFiltering(filter) && (
        <button type="button" onClick={() => setFilter({ ...EMPTY_SCHEDULE_FILTER, order: filter.order })} className="col-span-2 h-ctl-lg shrink-0 whitespace-nowrap rounded-nd-md px-3 text-[16px] font-bold text-nd-accent-strong hover:bg-nd-sunken">
          조건 지우기
        </button>
      )}
    </div>
  );
}

/** 일정 묶음의 소계 · 맨 아래 합계 — 계약 · 견적(공급가액)과 받은 돈 · 받을 돈 · 못 받은 돈(부가세 포함).
 *  보류 · 취소는 계약에도 견적에도 넣지 않는다. 받은 돈 · 받을 돈은 위 「받을 돈」 칸과 같은 기준(진행 중 · 완료만). */
function MoneyTotals({ items }: { items: BoardItem[] }) {
  const add = (ps: BoardItem[], f: (m: NonNullable<BoardItem["money"]>) => number) => ps.reduce((s, p) => s + (p.money ? f(p.money) : 0), 0);
  const quote = add(items.filter((p) => p.status === "planning"), (m) => m.revenue);
  const contract = add(items.filter((p) => p.status === "active" || p.status === "done" || p.status === "ongoing"), (m) => m.revenue);
  const booked = items.filter((p) => BOOKED_STATUSES.includes(p.status));
  const received = add(booked, (m) => m.received);
  const toCome = add(booked.filter((p) => p.status === "active"), (m) => m.unpaid);
  const late = add(booked.filter((p) => p.status === "done"), (m) => m.unpaid);
  const parts = [
    { k: "계약", v: contract, tone: "text-nd-fg" },
    { k: "견적", v: quote, tone: "text-nd-fg-2" },
    { k: "입금 완료", v: received, tone: "text-nd-income-text" },
    { k: "미수금", v: toCome, tone: "text-nd-warning-text" },
    { k: "밀린 미수금", v: late, tone: "text-nd-danger-text" },
  ].filter((x) => x.v > 0);
  if (parts.length === 0) return null;
  return (
    <span className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-[16px] sm:justify-end sm:gap-x-5">
      {parts.map((x) => (
        <span key={x.k} className="whitespace-nowrap">
          <span className="font-semibold text-nd-fg-3">{x.k}</span> <span className={cn("nd-num font-extrabold", x.tone)}>{won(x.v)}원</span>
        </span>
      ))}
    </span>
  );
}

/** 일정 줄의 받은 돈 · 받을 돈 (부가세 포함) — 위 「받을 돈」 칸과 같은 기준(진행 중 · 완료만) */
function PaidLines({ item }: { item: BoardItem }) {
  const m = item.money;
  if (!m || !BOOKED_STATUSES.includes(item.status) || (m.received === 0 && m.unpaid === 0)) return null;
  // 끝난 일인데 덜 받았으면 받으러 가야 하는 돈 — 진행 중의 받을 돈과 글과 색을 달리한다
  const late = item.status === "done" && m.unpaid > 0;
  return (
    <div className="mt-1.5 w-full border-t border-nd-line pt-1.5">
      <div className="flex items-baseline gap-2 wide:justify-end">
        <span className="text-[14px] font-semibold text-nd-fg-3">입금 완료</span>
        <span className={cn("nd-num text-[16px] font-extrabold", m.received > 0 ? "text-nd-income-text" : "text-nd-fg-4")}>{won(m.received)}원</span>
      </div>
      <div className="flex items-baseline gap-2 wide:justify-end">
        <span className="text-[14px] font-semibold text-nd-fg-3">{late ? "밀린 미수금" : "미수금"}</span>
        {m.unpaid > 0 ? <span className={cn("nd-num text-[16px] font-extrabold", late ? "text-nd-danger-text" : "text-nd-warning-text")}>{won(m.unpaid)}원</span> : <span className="text-[16px] font-extrabold text-nd-income-text">없음 · 다 입금</span>}
      </div>
      <div className="text-[13px] text-nd-fg-3">부가세 포함</div>
    </div>
  );
}

// ---- 보드 ----------------------------------------------------------

const BOARD_COLOR: Record<ProjectStatus, string> = {
  planning: "bg-slate-500",
  active: "bg-nd-accent",
  ongoing: "bg-nd-info",
  hold: "bg-slate-300",
  done: "bg-nd-success",
  cancelled: "bg-nd-danger",
};
const BOARD_HINT: Record<ProjectStatus, string> = {
  planning: "견적을 보내고 답을 기다리는 건",
  active: "수주해서 준비 · 운영 중",
  ongoing: "끝나는 날 없이 계속",
  hold: "연락이 끊긴 건",
  done: "끝난 건 — 최근 것부터",
  cancelled: "취소 · 유찰",
};
const BOARD_LIMIT = 8;

function BoardView({
  items,
  status,
  money,
  today,
  shortages,
  detailHref,
  onStatusChange,
}: {
  items: BoardItem[];
  status: ProjectStatus[];
  money: boolean;
  today: string;
  shortages: ReturnType<typeof shortagesAhead>;
  detailHref: (id: string) => string;
  onStatusChange?: (id: string, status: ProjectStatus) => Promise<void>;
}) {
  const toast = useToast();
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [over, setOver] = useState<ProjectStatus | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const cols: ProjectStatus[] = PROJECT_STATUSES.filter((st) => status.includes(st));
  const wide = cols.length <= 2;

  const sortKey = (p: BoardItem) => itemRange(p)?.from ?? "9999";
  /** 앞으로 할 것(가까운 순) → 날짜 없음 → 지난 것(최근 순) */
  const upcomingFirst = (a: BoardItem, b: BoardItem) => {
    const ra = itemRange(a);
    const rb = itemRange(b);
    const rank = (r: ReturnType<typeof itemRange>) => (!r ? 1 : r.to < today ? 2 : 0);
    const d = rank(ra) - rank(rb);
    if (d) return d;
    return rank(ra) === 2 ? sortKey(b).localeCompare(sortKey(a)) : sortKey(a).localeCompare(sortKey(b));
  };
  const drop = async (e: DragEvent, to: ProjectStatus) => {
    e.preventDefault();
    setOver(null);
    const id = e.dataTransfer.getData("text/plain");
    const p = items.find((x) => x.id === id);
    if (!p || p.status === to || !onStatusChange) return;
    setMoving(id);
    try {
      await onStatusChange(id, to);
      toast.success(`「${calName(p.name)}」 을 ${PROJECT_STATUS_LABEL[to]}(으)로 옮겼습니다.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "상태를 바꾸지 못했습니다.");
    } finally {
      setMoving(null);
    }
  };

  return (
    <>
      {onStatusChange && <p className="mb-3 hidden text-[15px] text-nd-fg-3 md:block">카드를 다른 기둥으로 끌어 놓으면 상태가 바뀝니다.</p>}
      <div className={cn("grid items-start gap-5", wide ? "grid-cols-1 lg:grid-cols-2" : "grid-cols-1 md:grid-cols-2 2xl:grid-cols-[repeat(auto-fit,minmax(300px,1fr))]")}>
        {cols.map((st) => {
          const ps = items.filter((p) => p.status === st).sort((a, b) => (st === "done" || st === "cancelled" ? sortKey(b).localeCompare(sortKey(a)) : upcomingFirst(a, b)));
          const showAll = open[st];
          const list = showAll ? ps : ps.slice(0, wide ? BOARD_LIMIT * 2 : BOARD_LIMIT);
          const total = money ? ps.reduce((s, p) => s + (p.money?.revenue ?? 0), 0) : 0;
          return (
            <section
              key={st}
              aria-label={PROJECT_STATUS_LABEL[st]}
              onDragOver={onStatusChange ? (e) => { e.preventDefault(); setOver(st); } : undefined}
              onDragLeave={onStatusChange ? () => setOver((o) => (o === st ? null : o)) : undefined}
              onDrop={onStatusChange ? (e) => void drop(e, st) : undefined}
              className={cn("rounded-2xl p-1 transition-colors", over === st && "bg-nd-accent-soft ring-2 ring-nd-accent")}
            >
              <div className="px-1 pb-3">
                <div className="flex items-center gap-2.5">
                  <span className={cn("h-3.5 w-3.5 rounded", BOARD_COLOR[st])} />
                  <h2 className="text-[22px] font-extrabold">{PROJECT_STATUS_LABEL[st]}</h2>
                  <span className="text-[20px] font-extrabold text-nd-fg-3">{ps.length}</span>
                </div>
                <div className="mt-1 text-[15px] text-nd-fg-3">
                  {BOARD_HINT[st]}
                  {money && total > 0 && ` · 합계 ${won(total)}원`}
                </div>
              </div>
              <div className={cn("grid gap-3.5", wide && "sm:grid-cols-[repeat(auto-fill,minmax(300px,1fr))]")}>
                {list.map((p) => (
                  <BoardCard key={p.id} item={p} today={today} money={money} short={inShortage(p.id, shortages)} href={detailHref(p.id)} draggable={!!onStatusChange} moving={moving === p.id} />
                ))}
                {ps.length === 0 && <div className="rounded-2xl border-2 border-dashed border-nd-border py-8 text-center text-[16px] text-nd-fg-3">없습니다</div>}
              </div>
              {ps.length > list.length && (
                <button type="button" onClick={() => setOpen((o) => ({ ...o, [st]: true }))} className="w-full py-3 text-[17px] font-bold text-nd-accent-strong hover:underline">
                  {ps.length - list.length}건 더 보기 ↓
                </button>
              )}
            </section>
          );
        })}
      </div>
    </>
  );
}

function BoardCard({ item, today, money, short, href, draggable, moving }: { item: BoardItem; today: string; money: boolean; short: boolean; href: string; draggable: boolean; moving: boolean }) {
  const router = useRouter();
  const range = itemRange(item);
  const eq = equipWords(item.equipment);
  const n = range ? daysUntil(range.from, today) : null;
  return (
    <div
      role="link"
      tabIndex={0}
      draggable={draggable}
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", item.id);
        e.dataTransfer.effectAllowed = "move";
      }}
      onClick={() => router.push(href)}
      onKeyDown={(e) => {
        if (e.key === "Enter") router.push(href);
      }}
      className={cn(
        "cursor-pointer rounded-2xl bg-nd-content px-5 py-4 shadow-nd-card transition-shadow hover:shadow-nd-glass",
        short && "ring-2 ring-red-300",
        draggable && "active:cursor-grabbing",
        moving && "opacity-50",
      )}
    >
      <div className="mb-2 flex flex-wrap items-center gap-2.5">
        {!range ? (
          <span className="inline-flex h-[30px] items-center rounded-lg bg-slate-100 px-3 text-[15px] font-bold text-nd-fg-2">날짜 미정</span>
        ) : item.status === "ongoing" ? (
          <span className="inline-flex h-[30px] items-center rounded-lg bg-slate-100 px-3 text-[15px] font-bold text-nd-fg-2">{Number(range.from.slice(5, 7))}월부터 계속</span>
        ) : range.to < today ? (
          <span className="inline-flex h-[30px] items-center rounded-lg bg-slate-100 px-3 text-[15px] font-bold text-nd-fg-2">지난 일정 · {mdLabel(range.from)}</span>
        ) : (
          <>
            <DdayBadge n={n!} />
            <PhasedDates item={item} className="text-[16px] font-bold text-nd-fg-2" />
          </>
        )}
      </div>
      <div className="text-[19px] font-extrabold leading-snug tracking-tight">{item.name}</div>
      <div className="mt-1 truncate text-[16px] text-nd-fg-3">{item.client || "발주처 없음"}</div>
      {eq && (
        <div className="mt-3">
          <span className={cn("inline-flex min-h-8 items-center rounded-lg px-3 py-1 text-[15px] font-semibold leading-snug", short ? "bg-nd-danger-soft text-nd-danger-text ring-1 ring-inset ring-red-300" : "bg-nd-page text-nd-fg")}>
            {short && <Icon icon={AlertTriangle} size={15} className="mr-1.5 shrink-0" />}
            {eq}
          </span>
        </div>
      )}
      {money && (
        <div className="mt-3 border-t border-nd-line pt-3">
          <span className="nd-num text-[18px] font-extrabold">{item.money?.revenue ? `${won(item.money.revenue)}원` : <span className="text-[16px] font-semibold text-nd-fg-3">금액 미정</span>}</span>
        </div>
      )}
    </div>
  );
}

// ---- 달력 ----------------------------------------------------------

function CalendarView({
  items,
  month,
  setMonth,
  today,
  byDay,
  shortages,
  detailHref,
}: {
  items: BoardItem[];
  month: string;
  setMonth: (m: string) => void;
  today: string;
  byDay: ReturnType<typeof equipmentByDay>;
  shortages: ReturnType<typeof shortagesAhead>;
  detailHref: (id: string) => string;
}) {
  const weeks = useMemo(() => calendarWeeks(month), [month]);
  const inMonth = items.filter((p) => {
    const r = barRange(p);
    return r && r.from <= weeks.at(-1)![6] && r.to >= weeks[0][0];
  });
  const undated = items.filter((p) => !itemRange(p)).length;
  const LANE = 60;

  return (
    <div className="nd-wide-box">
      <div className="mb-4 hidden wide:flex flex-wrap items-center gap-x-6 gap-y-2 text-[16px] font-semibold text-nd-fg-2">
        <span className="flex items-center gap-2"><span className="grid h-7 w-10 place-items-center rounded-md bg-blue-800 text-white"><Icon icon={Wrench} size={15} /></span>세팅 · 철수하는 날 (굵고 진하게)</span>
        <span className="flex items-center gap-2"><span className="h-4 w-10 rounded-md bg-blue-200" />진행하는 날 (얇고 연하게)</span>
        <span className="flex items-center gap-2"><span className="h-5 w-9 rounded-md border-2 border-dashed border-slate-500" />심사 중 · 그 밖 (점선)</span>
        <span className="flex items-center gap-2"><span className="h-5 w-9 rounded-md bg-nd-danger-soft ring-2 ring-inset ring-red-300" />장비가 모자라는 날</span>
        <span className="font-medium text-nd-fg-3">날짜 칸의 「포토부스 3/3」 = 그날 쓰는 대수 / 가진 대수 · 그 밑 = 행사별 대수</span>
      </div>
      <Card as="section" aria-label="프로젝트 달력" padding="none" className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 pb-3 pt-5 sm:px-6">
          <div className="flex w-full items-center justify-between gap-2 sm:w-auto sm:justify-start sm:gap-3">
            <button type="button" aria-label="지난달" onClick={() => setMonth(shiftYm(month, -1))} className="grid h-11 w-11 place-items-center rounded-xl border border-nd-border bg-nd-content hover:bg-nd-sunken">
              <Icon icon={ChevronLeft} size={20} />
            </button>
            <h2 className="whitespace-nowrap text-center text-[22px] font-extrabold sm:min-w-[10rem] sm:text-[26px]">{monthTitle(month)}</h2>
            <button type="button" aria-label="다음 달" onClick={() => setMonth(shiftYm(month, 1))} className="grid h-11 w-11 place-items-center rounded-xl border border-nd-border bg-nd-content hover:bg-nd-sunken">
              <Icon icon={ChevronRight} size={20} />
            </button>
            <button type="button" onClick={() => setMonth(today.slice(0, 7))} className="h-11 whitespace-nowrap rounded-xl border border-nd-border bg-nd-content px-4 text-[16px] font-bold hover:bg-nd-sunken">
              오늘
            </button>
          </div>
          <div className="text-[16px] font-semibold text-nd-fg-2">
            이 달 프로젝트 {inMonth.length}건{undated > 0 && ` · 날짜 없는 건 ${undated}건은 「일정」 보기에`}
          </div>
        </div>
        <MonthAgenda key={month} month={month} weeks={weeks} items={items} today={today} byDay={byDay} shortages={shortages} detailHref={detailHref} />
        <div className="hidden wide:block">
        <div className="grid grid-cols-7 border-t border-nd-line">
          {"일월화수목금토".split("").map((w, i) => (
            <div key={w} className={cn("py-3 text-center text-[17px] font-extrabold", i === 0 ? "text-nd-danger-text" : i === 6 ? "text-nd-accent-strong" : "text-nd-fg-2")}>
              {w}요일
            </div>
          ))}
        </div>
        {weeks.map((week) => {
          const { bars, lanes } = weekBars(week, items);
          const kindsUsed = Math.max(0, ...week.map((d) => EQUIPMENT_KINDS.filter((k) => (byDay.get(d)?.used[k] ?? 0) > 0).length));
          // 행사별 장비 줄 — 그 주에 가장 많은 날만큼 자리를 둔다 (2026-12-12)
          const eventRows = Math.max(0, ...week.map((d) => byDay.get(d)?.byProject.length ?? 0));
          // 장비 글자는 한 줄에 하나씩(칸이 좁아 둘이 한 줄에 안 들어가 막대가 밑줄을 가렸다 — 2026-12-23)
          const head = 52 + kindsUsed * 34 + (eventRows === 0 ? 0 : eventRows * EVENT_ROW_PX + 6);
          return (
            <div key={week[0]} className="relative grid grid-cols-7 border-t border-nd-line" style={{ minHeight: head + Math.max(lanes, 1) * LANE + 12 }}>
              {week.map((d, i) => {
                const day = byDay.get(d);
                const bad = !!day && EQUIPMENT_KINDS.some((k) => day.used[k] > OWNED[k]);
                const other = d.slice(0, 7) !== month;
                const isToday = d === today;
                return (
                  <div key={d} className={cn("border-l border-nd-line px-2.5 py-2 first:border-l-0", bad ? "bg-nd-danger-soft" : other && "bg-nd-sunken")}>
                    <div className="mb-1.5 flex items-center gap-2">
                      <span
                        className={cn(
                          "nd-num text-[21px] font-extrabold",
                          isToday ? "grid h-9 w-9 place-items-center rounded-full bg-nd-accent text-white" : other ? "text-nd-fg-4" : i === 0 ? "text-nd-danger-text" : i === 6 ? "text-nd-accent-strong" : "text-nd-fg",
                        )}
                      >
                        {d.endsWith("-01") ? `${Number(d.slice(5, 7))}/1` : Number(d.slice(8, 10))}
                      </span>
                      {isToday && <span className="text-[15px] font-extrabold text-nd-accent-strong">오늘</span>}
                    </div>
                    {day && (
                      <div className="flex flex-col items-start gap-1.5">
                        {EQUIPMENT_KINDS.filter((k) => day.used[k] > 0).map((k) => {
                          const over = day.used[k] > OWNED[k];
                          return (
                            <span
                              key={k}
                              aria-label={`${EQUIPMENT_LABEL[k]} ${day.used[k]}대 사용, 보유 ${OWNED[k]}대${over ? " — 모자람" : ""}`}
                              className={cn("inline-flex h-7 items-center rounded-md px-2 text-[14px] font-extrabold", over ? "bg-nd-danger text-white" : "bg-slate-100 text-nd-fg")}
                            >
                              {EQUIPMENT_LABEL[k]} {day.used[k]}/{OWNED[k]}
                            </span>
                          );
                        })}
                      </div>
                    )}
                    {day && <EquipmentByEvent day={day} className="mt-1.5" />}
                  </div>
                );
              })}
              {bars.map((b) => {
                const act = b.item.status === "active";
                const short = inShortage(b.item.id, shortages);
                // 세팅 · 철수하는 날 = 굵고 진한 파랑, 진행하는 날 = 얇고 연한 파랑 (2026-12-23 사용자).
                // 심사 중 · 그 밖은 지금처럼 점선(흰 바탕) — 굵기만 같은 규칙. 끝난 건은 초록 계열.
                const done = b.item.status === "done";
                const segs = barSegments(b);
                // 이름은 진행 조각에, 진행이 이 주에 없으면 마지막 조각에
                const nameAt = segs.findIndex((x) => x.kind === "run") >= 0 ? segs.findIndex((x) => x.kind === "run") : segs.length - 1;
                return (
                  <Link
                    key={b.item.id}
                    href={detailHref(b.item.id)}
                    title={`${b.item.name} · ${PROJECT_STATUS_LABEL[b.item.status]} · ${phasedLabel(b.item)}${equipWords(b.item.equipment) ? ` · ${equipWords(b.item.equipment)}` : ""}`}
                    className="absolute flex h-[52px] items-center text-[15px] font-bold leading-snug hover:brightness-95"
                    style={{ top: head + b.lane * LANE, left: `calc(${b.col} * 100% / 7 + 6px)`, width: `calc(${b.span} * 100% / 7 - 12px)` }}
                  >
                    {segs.map((g, i) => {
                      const first = i === 0;
                      const lastSeg = i === segs.length - 1;
                      const thick = g.kind !== "run";
                      const name = i === nameAt;
                      return (
                        <span
                          key={g.kind}
                          className={cn(
                            "flex min-w-0 items-center gap-1.5 overflow-hidden px-3",
                            thick ? "h-full flex-none" : "h-[34px] flex-1",
                            thick
                              ? act ? "bg-blue-800 text-white" : done ? "bg-green-700 text-white" : "border-[3px] border-dashed border-blue-800 bg-white text-blue-900"
                              : act ? "bg-blue-200 text-blue-950" : done ? "bg-nd-success-soft text-nd-success-text" : "border-2 border-dashed border-slate-500 bg-white text-nd-fg",
                            !lastSeg && thick && "border-r-2 border-r-white",
                            short && "ring-[3px] ring-red-400",
                            first && !b.fromBefore && "rounded-l-xl",
                            lastSeg && !b.toAfter && "rounded-r-xl",
                          )}
                          style={thick && segs.length > 1 ? { width: `calc(${g.span} / ${b.span} * 100%)` } : thick ? { width: "100%" } : undefined}
                        >
                          {first && b.fromBefore && <span className="flex-none">←</span>}
                          {thick && <Icon icon={g.kind === "setup" ? Wrench : Truck} size={16} className="flex-none" />}
                          {thick && <span className="flex-none whitespace-nowrap font-extrabold">{g.kind === "setup" ? "세팅" : "철수"}</span>}
                          {name && (
                            <span className="min-w-0 truncate">
                              {thick && "· "}
                              {calName(b.item.name)}
                            </span>
                          )}
                          {lastSeg && b.toAfter && <span className="flex-none">→</span>}
                        </span>
                      );
                    })}
                  </Link>
                );
              })}
            </div>
          );
        })}
        </div>
      </Card>
    </div>
  );
}

/** 달력 칸이 좁을 때(휴대폰) — 점만 찍은 작은 달력 + 그 밑에 일정 목록.
 *  날짜를 누르면 그날 일정과 그날 쓰는 장비만, 한 번 더 누르면 다시 이 달 전부. */
function MonthAgenda({
  month,
  weeks,
  items,
  today,
  byDay,
  shortages,
  detailHref,
}: {
  month: string;
  weeks: string[][];
  items: BoardItem[];
  today: string;
  byDay: ReturnType<typeof equipmentByDay>;
  shortages: ReturnType<typeof shortagesAhead>;
  detailHref: (id: string) => string;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const dated = useMemo(
    () =>
      items
        .map((item) => ({ item, range: barRange(item) }))
        .filter((x): x is { item: BoardItem; range: { from: string; to: string } } => !!x.range)
        .sort((a, b) => a.range.from.localeCompare(b.range.from) || a.range.to.localeCompare(b.range.to)),
    [items],
  );
  const on = (d: string) => dated.filter((x) => x.range.from <= d && x.range.to >= d);
  const isShort = (d: string) => EQUIPMENT_KINDS.some((k) => (byDay.get(d)?.used[k] ?? 0) > OWNED[k]);
  const list = picked ? on(picked) : dated.filter((x) => x.range.from <= `${month}-31` && x.range.to >= `${month}-01`);
  const day = picked ? byDay.get(picked) : undefined;

  return (
    <div className="border-t border-nd-line wide:hidden">
      <div className="grid grid-cols-7 px-2 pt-2">
        {"일월화수목금토".split("").map((w, i) => (
          <div key={w} className={cn("pb-1 text-center text-[15px] font-bold", i === 0 ? "text-nd-danger-text" : i === 6 ? "text-nd-accent-strong" : "text-nd-fg-2")}>
            {w}
          </div>
        ))}
        {weeks.flat().map((d, i) => {
          if (d.slice(0, 7) !== month) return <div key={d} />;
          const its = on(d);
          const bad = isShort(d);
          return (
            <button
              key={d}
              type="button"
              aria-pressed={picked === d}
              aria-label={`${mdLabel(d)} 일정 ${its.length}건${bad ? " · 장비 모자람" : ""}`}
              onClick={() => setPicked((p) => (p === d ? null : d))}
              className={cn("m-0.5 flex h-[52px] flex-col items-center justify-center gap-1 rounded-xl", bad && "bg-nd-danger-soft", picked === d && "ring-2 ring-inset ring-nd-fg")}
            >
              <span
                className={cn(
                  "nd-num grid h-7 min-w-7 place-items-center rounded-full text-[18px] font-bold leading-none",
                  d === today ? "bg-nd-accent text-white" : i % 7 === 0 ? "text-nd-danger-text" : i % 7 === 6 ? "text-nd-accent-strong" : "text-nd-fg",
                )}
              >
                {Number(d.slice(8, 10))}
              </span>
              <span aria-hidden className="flex h-2 items-center gap-0.5">
                {its.slice(0, 4).map(({ item }) => (
                  <span key={item.id} className={cn("h-2 w-2 rounded-full", item.status === "active" ? "bg-nd-accent" : item.status === "done" ? "bg-nd-success" : "border-2 border-slate-500")} />
                ))}
              </span>
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 pb-3 pt-2 text-[14px] font-semibold text-nd-fg-2">
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-nd-accent" />진행 중</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full border-2 border-slate-500" />심사 중 · 그 밖</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-nd-success" />완료</span>
        <span className="flex items-center gap-1.5"><span className="h-4 w-4 rounded bg-nd-danger-soft ring-1 ring-inset ring-red-300" />장비 모자람</span>
      </div>
      <div className="flex items-center justify-between gap-3 border-t border-nd-line bg-nd-sunken px-4 py-2.5">
        <h3 className="text-[18px] font-extrabold">
          {picked ? mdLabel(picked) : `${Number(month.slice(5, 7))}월 일정`} <span className="font-semibold text-nd-fg-3">· {list.length}건</span>
        </h3>
        {picked && (
          <button type="button" onClick={() => setPicked(null)} className="h-9 whitespace-nowrap rounded-lg px-2 text-[16px] font-bold text-nd-accent-strong">
            이 달 전부
          </button>
        )}
      </div>
      {day && day.byProject.length > 0 && (
        <div className="border-t border-nd-line px-4 py-3">
          <div className="flex flex-wrap gap-1.5">
            {EQUIPMENT_KINDS.filter((k) => day.used[k] > 0).map((k) => (
              <span key={k} className={cn("inline-flex h-8 items-center rounded-lg px-2.5 text-[15px] font-extrabold", day.used[k] > OWNED[k] ? "bg-nd-danger text-white" : "bg-slate-100 text-nd-fg")}>
                {EQUIPMENT_LABEL[k]} {day.used[k]}/{OWNED[k]}
              </span>
            ))}
          </div>
          <EquipmentByEvent day={day} className="mt-2" />
        </div>
      )}
      {list.length === 0 && <p className="border-t border-nd-line px-4 py-6 text-[16px] text-nd-fg-3">{picked ? "이날은 일정이 없습니다." : "이 달은 일정이 없습니다."}</p>}
      {list.map(({ item, range }) => {
        const eq = equipWords(item.equipment);
        const short = inShortage(item.id, shortages);
        return (
          <Link key={item.id} href={detailHref(item.id)} className={cn("block border-t border-nd-line px-4 py-3.5 hover:bg-nd-sunken", range.to < today && "opacity-75")}>
            <div className="flex flex-wrap items-center gap-2">
              <PhasedDates item={item} className="text-[16px] font-bold text-nd-fg-2" />
              <StatusPill status={item.status} className="h-[26px] px-2.5 text-[14px]" />
            </div>
            <div className="mt-1 break-keep text-[18px] font-extrabold leading-snug">{calName(item.name)}</div>
            {eq && (
              <div className={cn("mt-1 flex items-center gap-1.5 text-[15px] font-semibold", short ? "text-nd-danger-text" : "text-nd-fg-2")}>
                {short && <Icon icon={AlertTriangle} size={15} className="shrink-0" />}
                {eq}
              </div>
            )}
          </Link>
        );
      })}
    </div>
  );
}
