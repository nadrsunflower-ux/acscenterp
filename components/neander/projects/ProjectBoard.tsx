"use client";

// ============================================================
//  프로젝트 워크스페이스 — 목록 (2026-12-05 사용자 승인 목업 A · B · C)
// ------------------------------------------------------------
//  상태 탭 · 검색 · 보기(일정 · 보드 · 달력 · 표)를 한 줄에, 그 밑에 장비가 모자라는 날을 큰 띠로.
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
import { AlertTriangle, CalendarClock, CalendarDays, ChevronLeft, ChevronRight, Columns3, FolderOpen, List, SearchX, Table2 } from "lucide-react";
import { Card, EmptyState, Icon, Input, PageHeader, PageShell, SearchInput, Select, cn, useStickyState, useToast } from "@/components/neander/ui";
import { addDays, todayStrKST } from "@/lib/neander/format";
import { EQUIPMENT_KINDS, EQUIPMENT_LABEL, equipmentByDay, type EquipmentProject } from "@/lib/neander/finance/equipment";
import { useAppData } from "@/components/neander/app-data";
import { useTeamSchedules } from "@/lib/neander/projects/useTeamSchedules";
import { WeekView } from "@/components/neander/projects/WeekView";
import { EVENT_ROW_PX, EquipmentByEvent } from "@/components/neander/projects/EquipmentByEvent";
import { calName } from "@/lib/neander/finance/project-calendar";
import { PIPELINE_TAB_LABEL, PROJECT_STATUSES, PROJECT_STATUS_LABEL, inStatusTab, type ProjectStatus, type ProjectStatusTab } from "@/lib/neander/finance/project";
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
  rangeLabel,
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

/** 상태 알약 — 심사 중은 점선(달력의 점선 막대와 같은 뜻), 진행 중은 파랑 */
const STATUS_PILL: Record<ProjectStatus, string> = {
  planning: "border-2 border-dashed border-slate-400 bg-white text-nd-fg-2",
  active: "bg-nd-accent text-white",
  ongoing: "bg-nd-info-soft text-nd-info-text",
  hold: "bg-slate-100 text-nd-fg-2",
  done: "bg-nd-success-soft text-nd-success-text",
  cancelled: "bg-nd-danger-soft text-nd-danger-text",
};
export function StatusPill({ status, className }: { status: ProjectStatus; className?: string }) {
  return <span className={cn("inline-flex h-[30px] items-center whitespace-nowrap rounded-full px-3 text-[15px] font-bold", STATUS_PILL[status], className)}>{PROJECT_STATUS_LABEL[status]}</span>;
}

const DD_TONE = { hot: "bg-nd-danger-soft text-nd-danger-text", warm: "bg-nd-warning-soft text-nd-warning-text", cool: "bg-slate-100 text-nd-fg-2" } as const;
export function DdayBadge({ n, className }: { n: number; className?: string }) {
  return <span className={cn("inline-flex h-[30px] items-center whitespace-nowrap rounded-lg px-3 text-[16px] font-extrabold", DD_TONE[n < 0 ? "cool" : ddayTone(n)], className)}>{ddayLabel(n)}</span>;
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
  renderTable: (status: ProjectStatusTab, q: string) => ReactNode;
  /** 제목 줄 오른쪽 (새 프로젝트 등) */
  actions?: ReactNode;
  description: string;
}

export function ProjectBoard({ items, money, detailHref, onStatusChange, renderTable, actions, description }: ProjectBoardProps) {
  const today = todayStrKST();
  const [status, setStatus] = useStickyState<ProjectStatusTab>("projects.status", "pipeline");
  const [view, setView] = useStickyState<ProjectView3>("projects.view", "upcoming");
  const [q, setQ] = useState("");
  const [month, setMonth] = useState(today.slice(0, 7));
  const [week, setWeek] = useState(() => sundayOf(today));
  const { members } = useAppData();

  // 팀 일정 — 「주」 보기의 시간 칸, 그리고 장비를 시간으로 세는 근거 (equipment.ts EquipmentBlock)
  const schedules = useTeamSchedules();

  const equipProjects: EquipmentProject[] = items;
  const byDay = useMemo(() => equipmentByDay(equipProjects, schedules), [equipProjects, schedules]);
  const shortages = useMemo(() => shortagesAhead(equipProjects, today, schedules), [equipProjects, today, schedules]);

  const needle = q.trim().toLowerCase();
  const shown = useMemo(
    () => items.filter((p) => inStatusTab(p.status, status)).filter((p) => !needle || [p.name, p.code, p.client ?? ""].some((s) => s.toLowerCase().includes(needle))),
    [items, status, needle],
  );

  const tabs: { key: ProjectStatusTab; label: string; n: number }[] = [
    { key: "pipeline", label: PIPELINE_TAB_LABEL, n: items.filter((p) => inStatusTab(p.status, "pipeline")).length },
    ...PROJECT_STATUSES.map((st) => ({ key: st as ProjectStatusTab, label: PROJECT_STATUS_LABEL[st], n: items.filter((p) => p.status === st).length })).filter((t) => t.n > 0),
    { key: "all", label: "전체", n: items.length },
  ];

  return (
    <PageShell width="wide">
      <PageHeader title="프로젝트" description={description} className="mb-5" actions={actions} />

      {/* ---- 상태 탭 · 검색 · 보기 ---- */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div role="tablist" aria-label="프로젝트 상태" className="flex flex-wrap gap-1 rounded-2xl bg-nd-content p-1.5 shadow-nd-card">
            {tabs.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={status === t.key}
                onClick={() => setStatus(t.key)}
                className={cn(
                  "flex h-11 items-center gap-2 rounded-xl px-4 text-[17px] font-semibold transition-colors",
                  status === t.key ? "bg-nd-fg text-white" : "text-nd-fg-2 hover:bg-nd-sunken",
                )}
              >
                {t.label}
                <span className={cn("rounded-full px-2.5 py-0.5 text-[15px] font-bold", status === t.key ? "bg-white/20 text-white" : "bg-nd-page text-nd-fg-3")}>{t.n}</span>
              </button>
            ))}
          </div>
          <SearchInput size="lg" className="w-80 [&_input]:text-[16px]" value={q} onValueChange={setQ} placeholder="프로젝트 · 발주처 찾기" ariaLabel="프로젝트 찾기" />
        </div>
        <div role="tablist" aria-label="보기" className="flex rounded-2xl bg-slate-200/70 p-1">
          {(Object.keys(PROJECT_VIEW_LABEL) as ProjectView3[]).map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              onClick={() => setView(v)}
              className={cn("flex h-10 items-center gap-2 rounded-xl px-4 text-[16px] font-semibold", view === v ? "bg-nd-content text-nd-fg shadow-sm" : "text-nd-fg-2 hover:text-nd-fg")}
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
            setView("week");
          }}
        />
      )}

      {items.length === 0 ? (
        <EmptyState icon={FolderOpen} title="아직 프로젝트가 없습니다" />
      ) : view === "table" ? (
        renderTable(status, q)
      ) : view === "week" ? (
        <WeekView items={shown} all={items} schedules={schedules} members={members} byDay={byDay} shortages={shortages} today={today} week={week} setWeek={setWeek} detailHref={detailHref} />
      ) : shown.length === 0 && view !== "calendar" ? (
        <EmptyState icon={SearchX} title="조건에 맞는 프로젝트가 없습니다" className="py-12" />
      ) : view === "upcoming" ? (
        <UpcomingView items={shown} all={items} money={money} today={today} byDay={byDay} shortages={shortages} detailHref={detailHref} />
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
    <div role="alert" className="mb-5 flex flex-wrap items-center gap-4 rounded-2xl border-2 border-red-300 bg-nd-danger-soft px-6 py-4">
      <Icon icon={AlertTriangle} size={30} className="shrink-0 text-nd-danger" />
      <div className="min-w-0 flex-1">
        <div className="text-[20px] font-extrabold text-nd-danger-text">
          {when}
          {c.time ? ` ${c.time}` : ""} {EQUIPMENT_LABEL[c.kind]}가 {c.need - c.owned}대 모자랍니다
        </div>
        <div className="mt-1 text-[16px] text-red-900">
          필요 {c.need}대 · 보유 {c.owned}대 — {c.users.map((u) => `${calName(u.name)} ${u.count}대`).join(" + ")}
          {shortages.length > 1 && <span className="font-semibold"> · 다른 날 {shortages.length - 1}건 더</span>}
        </div>
      </div>
      <button type="button" onClick={onShow} className="h-11 rounded-xl border border-red-300 bg-white px-5 text-[16px] font-bold text-nd-danger-text hover:bg-red-50">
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
}: {
  items: BoardItem[];
  all: BoardItem[];
  money: boolean;
  today: string;
  byDay: ReturnType<typeof equipmentByDay>;
  shortages: ReturnType<typeof shortagesAhead>;
  detailHref: (id: string) => string;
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
          label: "받을 돈",
          value: `${won(unpaid)}원`,
          sub: `받은 돈 ${won(sum(booked, (m) => m.received))}원 · 부가세 포함`,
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
      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {tiles.map((t) => (
          <Card key={t.label} className="px-6 py-5">
            <div className="text-[17px] font-bold text-nd-fg-2">{t.label}</div>
            <div className={cn("nd-num mt-1 text-[34px] font-extrabold leading-tight", t.tone)}>{t.value}</div>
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
            <div className="mt-1 truncate text-[15px] text-nd-fg-3">{t.sub}</div>
          </Card>
        ))}
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_400px]">
        <Card as="section" aria-label="다가오는 일정" padding="none" className="overflow-hidden">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3 px-6 pb-4 pt-5">
            <h2 className="mr-2 text-[22px] font-extrabold">일정</h2>
            <ScheduleFilterBar filter={f} setFilter={setFilter} money={money} />
          </div>
          {groups.length === 0 && (
            <p className="border-t border-nd-line px-6 py-8 text-[17px] text-nd-fg-3">
              {isFiltering(f) ? "고른 조건에 맞는 일정이 없습니다." : "날짜가 정해진 프로젝트가 없습니다. 오른쪽 「날짜가 아직 없는 건」 을 보세요."}
            </p>
          )}
          {groups.map((g) => (
            <div key={g.key}>
              <div className={cn("flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-t border-nd-line bg-nd-sunken px-6 py-3 text-[18px] font-extrabold", g.past ? "text-nd-fg-3" : "text-nd-fg")}>
                <span>
                  {g.label} <span className="font-semibold text-nd-fg-3">· {g.items.length}건</span>
                </span>
                {money && <MoneyTotals items={g.items.map((x) => x.item)} />}
              </div>
              {g.items.map(({ item, range }) => (
                <UpcomingRow key={item.id} item={item} range={range} past={byCreated ? !!range && range.to < today : g.past} today={today} money={money} short={inShortage(item.id, shortages)} href={detailHref(item.id)} showCreated={byCreated} />
              ))}
            </div>
          ))}
          {money && groups.length > 0 && (
            <div className="border-t-2 border-nd-line bg-nd-sunken px-6 py-4">
              <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 text-[19px] font-extrabold">
                <span>
                  합계 <span className="font-semibold text-nd-fg-3">· {groups.reduce((n, g) => n + g.items.length, 0)}건</span>
                </span>
                <MoneyTotals items={groups.flatMap((g) => g.items.map((x) => x.item))} />
              </div>
              <div className="mt-1 text-right text-[14px] text-nd-fg-3">
                계약 · 견적은 공급가액, 받은 돈 · 받을 돈은 부가세 포함{!byCreated && ` · 날짜가 없는 건은 빠짐${undated.length ? ` (${undated.length}건)` : ""}`}
              </div>
            </div>
          )}
        </Card>

        <div className="flex flex-col gap-5">
          <Card as="section" aria-label="이번 달 장비" className="px-6 py-5">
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
          <Card as="section" aria-label="날짜가 아직 없는 건" className="px-6 py-5">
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
}) {
  const n = range ? daysUntil(range.from, today) : null;
  const ongoingNow = !!range && range.from <= today && range.to >= today;
  const created = showCreated ? createdYmd(item.createdAt) : null;
  const eq = equipWords(item.equipment);
  return (
    <Link
      href={href}
      className={cn(
        "grid items-center gap-5 border-t border-nd-line px-6 py-4 hover:bg-nd-sunken",
        money ? "grid-cols-[88px_minmax(0,1fr)_auto_210px_88px]" : "grid-cols-[88px_minmax(0,1fr)_auto_88px]",
        past && "opacity-75",
      )}
    >
      {range ? (
        <div className="rounded-2xl bg-nd-page py-2 text-center">
          <div className="text-[15px] font-bold text-nd-fg-3">{Number(range.from.slice(5, 7))}월</div>
          <div className="nd-num text-[30px] font-extrabold leading-tight">{Number(range.from.slice(8, 10))}</div>
          <div className="text-[15px] font-semibold text-nd-fg-2">{weekdayKo(range.from)}요일</div>
        </div>
      ) : (
        <div className="flex h-full min-h-[88px] items-center justify-center rounded-2xl bg-nd-page text-center text-[16px] font-bold leading-snug text-nd-fg-3">
          날짜
          <br />
          미정
        </div>
      )}
      <div className="min-w-0">
        <div className="mb-1.5 flex flex-wrap items-center gap-2.5">
          {ongoingNow ? (
            <span className="inline-flex h-[30px] items-center rounded-lg bg-nd-accent-soft px-3 text-[16px] font-extrabold text-nd-accent-strong">진행하는 날</span>
          ) : n !== null ? (
            <DdayBadge n={n} />
          ) : null}
          <StatusPill status={item.status} />
          {range && <span className="whitespace-nowrap text-[16px] font-semibold text-nd-fg-2">{rangeLabel(range)}</span>}
          {created && <span className="whitespace-nowrap rounded-lg bg-nd-sunken px-2.5 py-0.5 text-[15px] font-semibold text-nd-fg-2">{mdLabel(created)} 등록</span>}
        </div>
        <div className="truncate text-[20px] font-extrabold tracking-tight">{item.name}</div>
        <div className="mt-0.5 truncate text-[16px] text-nd-fg-3">{item.client || "발주처 없음"}</div>
      </div>
      <div>
        {eq ? (
          <span className={cn("inline-flex h-8 items-center whitespace-nowrap rounded-lg px-3 text-[15px] font-semibold", short ? "bg-nd-danger-soft text-nd-danger-text ring-1 ring-inset ring-red-300" : "bg-nd-page text-nd-fg")}>
            {short && <Icon icon={AlertTriangle} size={15} className="mr-1.5" />}
            {eq}
          </span>
        ) : (
          <span className="text-[15px] text-nd-fg-4">장비 없음</span>
        )}
      </div>
      {money && (
        <div className="text-right">
          <div className="nd-num text-[19px] font-extrabold">{item.money && item.money.revenue ? `${won(item.money.revenue)}원` : "—"}</div>
          <div className="text-[14px] text-nd-fg-3">{item.status === "planning" ? "견적" : "계약"} · 공급가액</div>
          <PaidLines item={item} />
        </div>
      )}
      <div className="text-right text-[17px] font-bold">{item.todosLeft > 0 ? <span className="text-nd-warning-text">할 일 {item.todosLeft}</span> : <span className="text-[15px] font-medium text-nd-fg-4">할 일 없음</span>}</div>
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
  const label = "flex shrink-0 items-center gap-2 whitespace-nowrap text-[16px] font-bold text-nd-fg-2";
  const select = "text-[16px] font-semibold";
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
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
        <span className="flex shrink-0 items-center gap-2 whitespace-nowrap text-[16px] text-nd-fg-2">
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
        <button type="button" onClick={() => setFilter({ ...EMPTY_SCHEDULE_FILTER, order: filter.order })} className="h-ctl-lg shrink-0 whitespace-nowrap rounded-nd-md px-3 text-[16px] font-bold text-nd-accent-strong hover:bg-nd-sunken">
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
    { k: "받은 돈", v: received, tone: "text-nd-income-text" },
    { k: "받을 돈", v: toCome, tone: "text-nd-warning-text" },
    { k: "못 받은 돈", v: late, tone: "text-nd-danger-text" },
  ].filter((x) => x.v > 0);
  if (parts.length === 0) return null;
  return (
    <span className="flex flex-wrap items-baseline justify-end gap-x-5 gap-y-1 text-[16px]">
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
    <div className="mt-1.5 border-t border-nd-line pt-1.5">
      <div className="flex items-baseline justify-end gap-2">
        <span className="text-[14px] font-semibold text-nd-fg-3">받은 돈</span>
        <span className={cn("nd-num text-[16px] font-extrabold", m.received > 0 ? "text-nd-income-text" : "text-nd-fg-4")}>{won(m.received)}원</span>
      </div>
      <div className="flex items-baseline justify-end gap-2">
        <span className="text-[14px] font-semibold text-nd-fg-3">{late ? "못 받은 돈" : "받을 돈"}</span>
        {m.unpaid > 0 ? <span className={cn("nd-num text-[16px] font-extrabold", late ? "text-nd-danger-text" : "text-nd-warning-text")}>{won(m.unpaid)}원</span> : <span className="text-[16px] font-extrabold text-nd-income-text">다 받음</span>}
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
  status: ProjectStatusTab;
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
  const cols: ProjectStatus[] = status === "all" ? [...PROJECT_STATUSES] : status === "pipeline" ? ["planning", "active"] : [status];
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
      {onStatusChange && <p className="mb-3 text-[15px] text-nd-fg-3">카드를 다른 기둥으로 끌어 놓으면 상태가 바뀝니다.</p>}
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
            <span className="text-[16px] font-bold text-nd-fg-2">{rangeLabel(range)}</span>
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
      {(money || item.todosLeft > 0) && (
        <div className="mt-3 flex items-center justify-between border-t border-nd-line pt-3">
          {money ? <span className="nd-num text-[18px] font-extrabold">{item.money?.revenue ? `${won(item.money.revenue)}원` : <span className="text-[16px] font-semibold text-nd-fg-3">금액 미정</span>}</span> : <span />}
          {item.todosLeft > 0 && <span className="text-[16px] font-bold text-nd-warning-text">할 일 {item.todosLeft}</span>}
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
    const r = itemRange(p);
    return r && r.from <= weeks.at(-1)![6] && r.to >= weeks[0][0];
  });
  const undated = items.filter((p) => !itemRange(p)).length;
  const LANE = 60;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-[16px] font-semibold text-nd-fg-2">
        <span className="flex items-center gap-2"><span className="h-5 w-9 rounded-md bg-nd-accent" />진행 중</span>
        <span className="flex items-center gap-2"><span className="h-5 w-9 rounded-md border-2 border-dashed border-slate-500" />심사 중 · 그 밖</span>
        <span className="flex items-center gap-2"><span className="h-5 w-9 rounded-md bg-nd-danger-soft ring-2 ring-inset ring-red-300" />장비가 모자라는 날</span>
        <span className="font-medium text-nd-fg-3">날짜 칸의 「포토부스 3/3」 = 그날 쓰는 대수 / 가진 대수 · 그 밑 = 행사별 대수</span>
      </div>
      <Card as="section" aria-label="프로젝트 달력" padding="none" className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 pb-3 pt-5">
          <div className="flex items-center gap-3">
            <button type="button" aria-label="지난달" onClick={() => setMonth(shiftYm(month, -1))} className="grid h-11 w-11 place-items-center rounded-xl border border-nd-border bg-nd-content hover:bg-nd-sunken">
              <Icon icon={ChevronLeft} size={20} />
            </button>
            <h2 className="min-w-[10rem] text-center text-[26px] font-extrabold">{monthTitle(month)}</h2>
            <button type="button" aria-label="다음 달" onClick={() => setMonth(shiftYm(month, 1))} className="grid h-11 w-11 place-items-center rounded-xl border border-nd-border bg-nd-content hover:bg-nd-sunken">
              <Icon icon={ChevronRight} size={20} />
            </button>
            <button type="button" onClick={() => setMonth(today.slice(0, 7))} className="h-11 rounded-xl border border-nd-border bg-nd-content px-4 text-[16px] font-bold hover:bg-nd-sunken">
              오늘
            </button>
          </div>
          <div className="text-[16px] font-semibold text-nd-fg-2">
            이 달 프로젝트 {inMonth.length}건{undated > 0 && ` · 날짜 없는 건 ${undated}건은 「일정」 보기에`}
          </div>
        </div>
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
          const head = 52 + (kindsUsed === 0 ? 0 : 36 * Math.ceil(kindsUsed / 2)) + (eventRows === 0 ? 0 : eventRows * EVENT_ROW_PX + 6);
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
                      <div className="flex flex-wrap gap-1.5">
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
                return (
                  <Link
                    key={b.item.id}
                    href={detailHref(b.item.id)}
                    title={`${b.item.name} · ${PROJECT_STATUS_LABEL[b.item.status]}${equipWords(b.item.equipment) ? ` · ${equipWords(b.item.equipment)}` : ""}`}
                    className={cn(
                      "absolute flex h-[52px] items-center overflow-hidden px-3 text-[15px] font-bold leading-snug hover:brightness-95",
                      act ? "bg-nd-accent text-white" : "border-2 border-dashed border-slate-500 bg-white text-nd-fg",
                      b.item.status === "done" && "border-solid border-nd-success bg-nd-success-soft",
                      short && "ring-[3px] ring-red-400",
                      b.fromBefore ? "rounded-l-none" : "rounded-l-xl",
                      b.toAfter ? "rounded-r-none" : "rounded-r-xl",
                    )}
                    style={{ top: head + b.lane * LANE, left: `calc(${b.col} * 100% / 7 + 6px)`, width: `calc(${b.span} * 100% / 7 - 12px)` }}
                  >
                    <span className="line-clamp-2">
                      {b.fromBefore && "← "}
                      {calName(b.item.name)}
                      {b.toAfter && " →"}
                    </span>
                  </Link>
                );
              })}
            </div>
          );
        })}
      </Card>
    </>
  );
}
