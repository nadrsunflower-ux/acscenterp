"use client";

// ============================================================
//  프로젝트 「주」 보기 — 구글 캘린더처럼 일주일을 시간 칸으로 (2026-12-11 사용자)
// ------------------------------------------------------------
//  · 맨 위 날짜 줄 — 그날 쓰는 장비(가장 많이 겹친 순간 / 보유) · 그날 일하는 사람 배지
//  · 「하루 종일」 줄 — 프로젝트 기간 막대(달력과 같은 막대) + 시간이 없는 일정
//  · 시간 칸 — 팀 일정(neander_schedules). 프로젝트마다 색, 사람마다 「동주」 같은 배지, 장비 대수.
//    장비가 모자라는 시간대는 그 날 칸에 빨간 띠.
//  · 빈 칸을 누르면 그 시각에 새 일정, 일정을 누르면 고치는 창(고치면 바로 저장 — 사용자 「저장 버튼 없이」).
//  · 위의 사람 배지를 누르면 그 사람 일정만 진하게 — 인력 배치를 본다.
//  장비 계산은 lib/neander/finance/equipment.ts(일정에 적은 장비는 그 일정부터 같은 프로젝트의 마지막
//  일정이 끝날 때까지), 칸 배치는 lib/neander/projects/week.ts.
//  글씨는 13px 아래로 내리지 않는다(사용자).
// ============================================================
import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import Link from "next/link";
import { AlertTriangle, ChevronLeft, ChevronRight, Maximize2, Minus, Plus, Trash2, Truck, Wrench } from "lucide-react";
import { Button, Card, Dialog, Field, Icon, Input, MemberAvatar, Select, Textarea, Tooltip, cn, useConfirm, useMediaQuery, useStickyState, useToast } from "@/components/neander/ui";
import { EQUIPMENT_ICON, EquipmentStepper } from "@/components/neander/finance/EquipmentFields";
import { addSchedule, deleteSchedule, updateSchedule } from "@/lib/neander/db/schedules";
import { addDays } from "@/lib/neander/format";
import { EQUIPMENT_KINDS, EQUIPMENT_LABEL, EQUIPMENT_OWNED, equipmentText, hasEquipment, minToHm, type EquipmentDay, type ProjectEquipment } from "@/lib/neander/finance/equipment";
import { calName } from "@/lib/neander/finance/project-calendar";
import { PROJECT_STATUS_LABEL } from "@/lib/neander/finance/project";
import { barSegments, inShortage, itemRange, mdLabel, phasedLabel, sundayOf, weekBars, weekdayKo, type BoardItem, type shortagesAhead } from "@/lib/neander/projects/board";
import { NO_PROJECT_COLOR, colorMap, hourRange, layoutDay, shortName, slotOf, splitTitle, type WeekSchedule } from "@/lib/neander/projects/week";
import type { Member, Schedule } from "@/lib/neander/types";
import { EquipmentByEvent } from "@/components/neander/projects/EquipmentByEvent";

/** 시간 칸 한 시간 높이 — 「화면에 맞춤」 이면 남은 화면 높이로 나눈다 (2026-12-12 사용자 「한 페이지에 안 들어온다 · 사이즈 조절」) */
const HOUR_MIN = 24;
const HOUR_MAX = 120;
const HOUR_STEP = 12;

/** 가장 가까운 세로 스크롤 상자 (앱 껍데기가 안쪽에서 스크롤한다) */
function scrollParent(el: HTMLElement | null): HTMLElement {
  for (let p = el?.parentElement; p; p = p.parentElement) {
    const y = getComputedStyle(p).overflowY;
    if ((y === "auto" || y === "scroll") && p.scrollHeight > p.clientHeight) return p;
  }
  return document.scrollingElement as HTMLElement;
}
const ALLDAY_LANE = 34;
const GUTTER = "64px";

type Color = { bar: string; bg: string; text: string };

/** 「동주」 배지 — 팀원은 팀원 색, 외부 인력은 회색 테두리 */
export function PersonBadge({ name, color, guest, dim, className }: { name: string; color?: string; guest?: boolean; dim?: boolean; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center whitespace-nowrap rounded-full px-2 text-[13px] font-bold leading-none",
        guest ? "border border-slate-400 bg-white text-nd-fg-2" : "text-white",
        dim && "opacity-40",
        className,
      )}
      style={guest ? undefined : { backgroundColor: color ?? "#52525b" }}
      title={guest ? `${name} (팀원 아님)` : name}
    >
      {shortName(name)}
    </span>
  );
}

interface Person {
  key: string;
  name: string;
  color?: string;
  guest: boolean;
}

const peopleOf = (s: WeekSchedule, members: Map<string, Member>): Person[] => [
  ...(s.targetIds ?? []).map((id) => members.get(id)).filter((m): m is Member => !!m).map((m) => ({ key: `m:${m.id}`, name: m.name, color: m.color, guest: false })),
  ...(s.guests ?? []).map((g) => ({ key: `g:${g}`, name: g, guest: true })),
];

export function WeekView({
  items,
  all,
  schedules,
  members,
  byDay,
  shortages,
  today,
  week,
  setWeek,
  day: pickedDay,
  setDay,
  detailHref,
}: {
  /** 막대로 그릴 프로젝트(탭 · 검색을 거친 것) */
  items: BoardItem[];
  /** 모든 프로젝트 — 일정의 프로젝트 이름 · 고르기 목록 */
  all: BoardItem[];
  schedules: Schedule[];
  members: Member[];
  byDay: Map<string, EquipmentDay>;
  shortages: ReturnType<typeof shortagesAhead>;
  today: string;
  /** 그 주의 일요일 */
  week: string;
  setWeek: (sunday: string) => void;
  /** 휴대폰에서 펼치는 하루 — 그 주 밖이면 그 주에서 고른다 */
  day: string;
  setDay: (ymd: string) => void;
  detailHref: (id: string) => string;
}) {
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(week, i)), [week]);
  const memberMap = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const projectMap = useMemo(() => new Map(all.map((p) => [p.id, p])), [all]);
  const weekItems = useMemo(() => schedules.filter((s) => s.date >= days[0] && s.date <= days[6]), [schedules, days]);
  const [focus, setFocus] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ schedule?: Schedule; draft?: Partial<Schedule> } | null>(null);

  const liveItems = useMemo(() => items.filter((p) => p.status !== "cancelled"), [items]);
  // 휴대폰은 일곱 칸이 안 들어간다 — 위에 요일 줄을 두고 고른 하루만 펼친다 (2026-12-17)
  const phone = useMediaQuery("(max-width: 767px)");
  const viewDays = useMemo(() => {
    if (!phone) return days;
    if (days.includes(pickedDay)) return [pickedDay];
    return [days.includes(today) ? today : (days.find((d) => weekItems.some((s) => s.date === d)) ?? days[0])];
  }, [phone, days, pickedDay, today, weekItems]);
  const GRID = `${GUTTER} repeat(${viewDays.length}, minmax(0, 1fr))`;
  const { bars, lanes } = useMemo(() => weekBars(viewDays, liveItems), [viewDays, liveItems]);
  const colors = useMemo(
    () => colorMap([...bars.map((b) => b.item.id), ...weekItems.slice().sort((a, b) => a.date.localeCompare(b.date) || (a.startTime ?? "").localeCompare(b.startTime ?? "")).map((s) => s.projectId)]),
    [bars, weekItems],
  );
  const colorOf = (projectId?: string): Color => (projectId && colors.get(projectId)) || NO_PROJECT_COLOR;

  const [h0, h1] = useMemo(() => hourRange(weekItems), [weekItems]);
  const hours = Array.from({ length: h1 - h0 }, (_, i) => h0 + i);

  // ---- 칸 크기: 「화면에 맞춤」(기본) 또는 − / + 로 정한 높이 ----
  const [zoom, setZoom] = useStickyState<number | "fit">("projects.week.zoom", "fit", (v) => v === "fit" || (typeof v === "number" && v >= HOUR_MIN && v <= HOUR_MAX));
  const gridRef = useRef<HTMLDivElement>(null);
  const [fitPx, setFitPx] = useState(44);
  useEffect(() => {
    if (zoom !== "fit") return;
    const measure = () => {
      const el = gridRef.current;
      if (!el) return;
      const sc = scrollParent(el);
      const isDoc = sc === document.scrollingElement;
      const top = el.getBoundingClientRect().top - (isDoc ? 0 : sc.getBoundingClientRect().top) + sc.scrollTop;
      const viewH = isDoc ? window.innerHeight : sc.clientHeight;
      // 시간 칸 밑에 남는 것(안내 줄 · 카드 · 페이지 여백)은 재서 뺀다
      const below = Math.max(0, sc.scrollHeight - (top + el.offsetHeight));
      const avail = viewH - top - below - 4;
      setFitPx(Math.max(HOUR_MIN, Math.min(HOUR_MAX, Math.floor(avail / Math.max(1, hours.length)))));
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (gridRef.current?.parentElement) ro.observe(gridRef.current.parentElement);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [zoom, hours.length]);
  // 휴대폰은 화면 높이에 맞추면 글씨가 안 들어간다 — 한 시간을 손가락으로 누를 만한 높이로
  const HOUR_PX = phone ? 52 : zoom === "fit" ? fitPx : zoom;
  const stepZoom = (d: number) => setZoom(Math.max(HOUR_MIN, Math.min(HOUR_MAX, Math.round((HOUR_PX + d) / HOUR_STEP) * HOUR_STEP || HOUR_MIN)));
  const untimed = (d: string) => weekItems.filter((s) => s.date === d && !slotOf(s));
  const maxUntimed = Math.max(0, ...viewDays.map((d) => untimed(d).length));
  const alldayLanes = lanes + maxUntimed;

  // 이번 주에 나오는 사람 — 팀원 먼저, 외부 인력 뒤
  const weekPeople = useMemo(() => {
    const seen = new Map<string, Person>();
    for (const s of weekItems) for (const p of peopleOf(s, memberMap)) if (!seen.has(p.key)) seen.set(p.key, p);
    return [...seen.values()].sort((a, b) => Number(a.guest) - Number(b.guest) || a.name.localeCompare(b.name, "ko"));
  }, [weekItems, memberMap]);
  const hasFocus = (s: WeekSchedule) => !focus || peopleOf(s, memberMap).some((p) => p.key === focus);

  // 지금 시각 줄
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(t);
  }, []);
  const nowMin = (() => {
    const k = new Date(now.getTime() + 9 * 3_600_000);
    return k.getUTCHours() * 60 + k.getUTCMinutes();
  })();

  const openNew = (date: string, startMin?: number) => {
    const draft: Partial<Schedule> = { date, targetIds: [] };
    if (startMin !== undefined) {
      draft.startTime = minToHm(startMin);
      draft.endTime = minToHm(Math.min(1440, startMin + 60));
    }
    setEditing({ draft });
  };
  const clickSlot = (e: MouseEvent<HTMLDivElement>, date: string) => {
    if (e.target !== e.currentTarget) return;
    const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
    const min = h0 * 60 + Math.floor(y / (HOUR_PX / 2)) * 30;
    openNew(date, Math.max(0, Math.min(1410, min)));
  };

  const weekShort = shortages.filter((c) => c.from <= days[6] && c.to >= days[0]);

  return (
    <>
      <Card as="section" aria-label="주 보기" padding="none" className="overflow-hidden">
        {/* ---- 머리: 주 넘기기 · 사람 ---- */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 pb-3 pt-5 sm:px-6">
          <div className="flex w-full flex-wrap items-center justify-between gap-2 md:w-auto md:justify-start md:gap-3">
            <button type="button" aria-label="지난주" onClick={() => setWeek(addDays(week, -7))} className="grid h-11 w-11 place-items-center rounded-xl border border-nd-border bg-nd-content hover:bg-nd-sunken">
              <Icon icon={ChevronLeft} size={20} />
            </button>
            <h2 className="min-w-0 basis-[calc(100%-104px)] whitespace-nowrap text-center text-[19px] font-extrabold md:min-w-[14rem] md:basis-auto md:text-[24px]">
              {Number(days[0].slice(5, 7))}월 {Number(days[0].slice(8))}일 ~ {days[6].slice(5, 7) !== days[0].slice(5, 7) && `${Number(days[6].slice(5, 7))}월 `}
              {Number(days[6].slice(8))}일
            </h2>
            <button type="button" aria-label="다음 주" onClick={() => setWeek(addDays(week, 7))} className="grid h-11 w-11 place-items-center rounded-xl border border-nd-border bg-nd-content hover:bg-nd-sunken">
              <Icon icon={ChevronRight} size={20} />
            </button>
            <button type="button" onClick={() => { setWeek(sundayOf(today)); setDay(today); }} className="h-11 flex-1 whitespace-nowrap rounded-xl md:flex-none border border-nd-border bg-nd-content px-4 text-[16px] font-bold hover:bg-nd-sunken">
              {phone ? "오늘" : "이번 주"}
            </button>
            <Button icon={Plus} size="lg" variant="secondary" className="flex-1 md:flex-none" onClick={() => openNew(phone ? viewDays[0] : today >= days[0] && today <= days[6] ? today : days[1])}>
              새 일정
            </Button>
            <div role="group" aria-label="시간 칸 크기" className="hidden items-center md:flex rounded-xl border border-nd-border bg-nd-content">
              <button type="button" aria-label="칸 작게" onClick={() => stepZoom(-HOUR_STEP)} disabled={HOUR_PX <= HOUR_MIN} className="grid h-11 w-11 place-items-center rounded-l-xl hover:bg-nd-sunken disabled:opacity-35">
                <Icon icon={Minus} size={18} />
              </button>
              <button
                type="button"
                aria-pressed={zoom === "fit"}
                onClick={() => setZoom("fit")}
                title="남은 화면 높이에 하루가 다 들어오게"
                className={cn("flex h-11 items-center gap-1.5 border-x border-nd-border px-3 text-[15px] font-bold", zoom === "fit" ? "bg-nd-fg text-white" : "hover:bg-nd-sunken")}
              >
                <Icon icon={Maximize2} size={16} />
                화면에 맞춤
              </button>
              <button type="button" aria-label="칸 크게" onClick={() => stepZoom(HOUR_STEP)} disabled={HOUR_PX >= HOUR_MAX} className="grid h-11 w-11 place-items-center rounded-r-xl hover:bg-nd-sunken disabled:opacity-35">
                <Icon icon={Plus} size={18} />
              </button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="사람으로 보기">
            <span className="text-[15px] font-bold text-nd-fg-2">인력</span>
            {weekPeople.length === 0 && <span className="text-[15px] text-nd-fg-3">이번 주 일정에 사람이 없습니다</span>}
            {weekPeople.map((p) => (
              <button
                key={p.key}
                type="button"
                aria-pressed={focus === p.key}
                onClick={() => setFocus((f) => (f === p.key ? null : p.key))}
                className={cn("rounded-full p-0.5 transition-shadow", focus === p.key ? "ring-2 ring-nd-fg" : "hover:ring-2 hover:ring-nd-border")}
              >
                <PersonBadge name={p.name} color={p.color} guest={p.guest} dim={!!focus && focus !== p.key} className="h-8 px-3 text-[15px]" />
              </button>
            ))}
            {focus && (
              <button type="button" onClick={() => setFocus(null)} className="text-[15px] font-bold text-nd-accent-strong hover:underline">
                모두 보기
              </button>
            )}
          </div>
        </div>

        {weekShort.length > 0 && (
          <div role="alert" className="mx-4 mb-3 flex flex-col gap-1 rounded-xl sm:mx-6 bg-nd-danger-soft px-4 py-3 text-[15px] text-nd-danger-text">
            {weekShort.map((c) => (
              <div key={`${c.kind}:${c.from}`} className="flex items-start gap-2">
                <Icon icon={AlertTriangle} size={17} className="mt-0.5 shrink-0" />
                <span>
                  <b>
                    {c.from === c.to ? mdLabel(c.from) : `${mdLabel(c.from)} ~ ${mdLabel(c.to)}`}
                    {c.time ? ` ${c.time}` : ""} {EQUIPMENT_LABEL[c.kind]} {c.need}대 필요 · 보유 {c.owned}대
                  </b>{" "}
                  — {c.users.map((u) => `${calName(u.name)} ${u.count}`).join(" + ")}
                </span>
              </div>
            ))}
          </div>
        )}

        {phone && (
          <div role="group" aria-label="날짜 고르기" className="grid grid-cols-7 gap-1 border-t border-nd-line px-2 py-2">
            {days.map((d, i) => {
              const on = d === viewDays[0];
              const n = weekItems.filter((s) => s.date === d).length;
              const load = byDay.get(d);
              const bad = !!load && EQUIPMENT_KINDS.some((k) => load.over[k].length > 0);
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={on}
                  aria-label={`${mdLabel(d)} 일정 ${n}건${bad ? " · 장비 모자람" : ""}`}
                  onClick={() => setDay(d)}
                  className={cn("flex h-[68px] flex-col items-center justify-center rounded-xl", on ? "bg-nd-fg text-white" : bad ? "bg-nd-danger-soft" : "bg-nd-page")}
                >
                  <span className={cn("text-[14px] font-bold", !on && (i === 0 ? "text-nd-danger-text" : i === 6 ? "text-nd-accent-strong" : "text-nd-fg-2"))}>{weekdayKo(d)}</span>
                  <span className={cn("nd-num text-[20px] font-extrabold leading-tight", !on && d === today && "text-nd-accent-strong underline underline-offset-4")}>{Number(d.slice(8))}</span>
                  <span className={cn("text-[13px] font-semibold leading-tight", on ? "text-white/85" : bad ? "text-nd-danger-text" : "text-nd-fg-3")}>{n > 0 ? `${n}건` : "\u00a0"}</span>
                </button>
              );
            })}
          </div>
        )}

        <div className="overflow-x-auto">
          <div className="md:min-w-[980px]">
            {/* ---- 날짜 줄 ---- */}
            <div className="grid border-t border-nd-line" style={{ gridTemplateColumns: phone ? "minmax(0, 1fr)" : GRID }}>
              {!phone && <div />}
              {viewDays.map((d) => {
                const day = byDay.get(d);
                const people = (() => {
                  const seen = new Map<string, Person>();
                  for (const s of weekItems) if (s.date === d) for (const p of peopleOf(s, memberMap)) seen.set(p.key, p);
                  return [...seen.values()].sort((a, b) => Number(a.guest) - Number(b.guest) || a.name.localeCompare(b.name, "ko"));
                })();
                const isToday = d === today;
                return (
                  <div key={d} className={cn("min-w-0 border-l border-nd-line px-2.5 py-2.5", day && EQUIPMENT_KINDS.some((k) => day.over[k].length > 0) && "bg-nd-danger-soft")}>
                    <div className="flex items-baseline gap-2">
                      <span className={cn("text-[16px] font-bold", weekdayKo(d) === "일" ? "text-nd-danger-text" : weekdayKo(d) === "토" ? "text-nd-accent-strong" : "text-nd-fg-2")}>{weekdayKo(d)}</span>
                      <span className={cn("nd-num text-[24px] font-extrabold leading-none", isToday && "grid h-10 w-10 place-items-center rounded-full bg-nd-accent text-white")}>{Number(d.slice(8))}</span>
                    </div>
                    {day && <DayEquipment day={day} />}
                    {day && <EquipmentByEvent day={day} colorOf={(id) => colors.get(id)?.bar} className="mt-1.5" />}
                    {people.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {people.map((p) => (
                          <PersonBadge key={p.key} name={p.name} color={p.color} guest={p.guest} dim={!!focus && focus !== p.key} />
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* ---- 하루 종일: 프로젝트 막대 + 시간 없는 일정 ---- */}
            <div className="relative grid border-t border-nd-line" style={{ gridTemplateColumns: GRID, minHeight: Math.max(1, alldayLanes) * ALLDAY_LANE + 6 }}>
              <div className="px-1.5 pt-2 text-right text-[13px] font-semibold text-nd-fg-3">하루 종일</div>
              {viewDays.map((d) => (
                <div key={d} className="relative border-l border-nd-line" onDoubleClick={() => openNew(d)}>
                  {untimed(d).map((s, j) => {
                    const c = colorOf(s.projectId);
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setEditing({ schedule: s })}
                        className={cn("absolute inset-x-1 flex h-[30px] items-center gap-1 overflow-hidden rounded-lg border-l-4 px-2 text-left text-[13px] font-bold", !hasFocus(s) && "opacity-30")}
                        style={{ top: 3 + (lanes + j) * ALLDAY_LANE, borderColor: c.bar, backgroundColor: c.bg, color: c.text }}
                        title={s.title}
                      >
                        <span className="truncate">{splitTitle(s.title).rest}</span>
                      </button>
                    );
                  })}
                </div>
              ))}
              {bars.map((b) => {
                const c = colorOf(b.item.id);
                const short = inShortage(b.item.id, shortages);
                // 세팅 · 철수하는 날 = 그 프로젝트 색을 굵고 진하게, 진행하는 날 = 얇고 연하게 (달력 막대와 같은 규칙, 2026-12-23).
                // 심사 중 · 그 밖은 점선.
                const act = b.item.status === "active";
                const segs = barSegments(b);
                const runAt = segs.findIndex((x) => x.kind === "run");
                const nameAt = runAt >= 0 ? runAt : segs.length - 1;
                return (
                  <Link
                    key={b.item.id}
                    href={detailHref(b.item.id)}
                    title={`${b.item.name} · ${PROJECT_STATUS_LABEL[b.item.status]} · ${phasedLabel(b.item)}${hasEquipment(b.item.equipment) ? ` · ${equipmentText(b.item.equipment)}` : ""}`}
                    className="absolute flex h-[30px] items-center text-[14px] font-bold hover:brightness-95"
                    style={{
                      top: 3 + b.lane * ALLDAY_LANE,
                      left: `calc(${GUTTER} + ${b.col} * (100% - ${GUTTER}) / ${viewDays.length} + 4px)`,
                      width: `calc(${b.span} * (100% - ${GUTTER}) / ${viewDays.length} - 8px)`,
                    }}
                  >
                    {segs.map((g, i) => {
                      const thick = g.kind !== "run";
                      const lastSeg = i === segs.length - 1;
                      return (
                        <span
                          key={g.kind}
                          className={cn(
                            "flex min-w-0 items-center gap-1 overflow-hidden whitespace-nowrap",
                            thick ? "h-full flex-none px-2.5" : "h-[22px] flex-1 border-2 px-3",
                            !act && "border-2 border-dashed",
                            short && "ring-[3px] ring-red-400",
                            i === 0 && !b.fromBefore && "rounded-l-lg",
                            lastSeg && !b.toAfter && "rounded-r-lg",
                          )}
                          style={{
                            width: thick ? (segs.length > 1 ? `calc(${g.span} / ${b.span} * 100%)` : "100%") : undefined,
                            backgroundColor: thick ? (act ? c.bar : "#fff") : c.bg,
                            borderColor: c.bar,
                            color: thick && act ? "#fff" : c.text,
                          }}
                        >
                          {i === 0 && b.fromBefore && "← "}
                          {thick && <Icon icon={g.kind === "setup" ? Wrench : Truck} size={14} className="flex-none" />}
                          {thick && <span className="flex-none font-extrabold">{g.kind === "setup" ? "세팅" : "철수"}</span>}
                          {i === nameAt && (
                            <span className="truncate">
                              {thick && "· "}
                              {calName(b.item.name)}
                              {!act && !thick && ` · ${PROJECT_STATUS_LABEL[b.item.status]}`}
                            </span>
                          )}
                          {lastSeg && b.toAfter && " →"}
                        </span>
                      );
                    })}
                  </Link>
                );
              })}
            </div>

            {/* ---- 시간 칸 ---- */}
            <div ref={gridRef} className="grid border-t-2 border-nd-line" style={{ gridTemplateColumns: GRID }}>
              <div className="relative" style={{ height: hours.length * HOUR_PX }}>
                {hours.map((h, i) => (
                  <div key={h} className="absolute right-2 -translate-y-1/2 text-[13px] font-semibold text-nd-fg-3" style={{ top: i * HOUR_PX }}>
                    {i === 0 ? "" : `${h}시`}
                  </div>
                ))}
              </div>
              {viewDays.map((d) => {
                const day = byDay.get(d);
                const placed = layoutDay(weekItems.filter((s) => s.date === d));
                return (
                  <div
                    key={d}
                    data-week-day={d}
                    data-hour-px={HOUR_PX}
                    className={cn("relative cursor-cell border-l border-nd-line", d === today && "bg-nd-accent-soft/30")}
                    style={{ height: hours.length * HOUR_PX, backgroundImage: `repeating-linear-gradient(to bottom, transparent 0, transparent ${HOUR_PX - 1}px, rgb(0 0 0 / 0.08) ${HOUR_PX - 1}px, rgb(0 0 0 / 0.08) ${HOUR_PX}px)` }}
                    onClick={(e) => clickSlot(e, d)}
                  >
                    {/* 장비가 모자라는 시간대 */}
                    {day &&
                      EQUIPMENT_KINDS.flatMap((k) =>
                        day.over[k].map((span) => {
                          const top = Math.max(0, (span.from - h0 * 60) * (HOUR_PX / 60));
                          const bottom = Math.min(hours.length * HOUR_PX, (span.to - h0 * 60) * (HOUR_PX / 60));
                          if (bottom <= top) return null;
                          return (
                            <div
                              key={`${k}:${span.from}`}
                              className="pointer-events-none absolute inset-x-0 border-y-2 border-red-400 bg-red-500/10"
                              style={{ top, height: bottom - top }}
                            >
                              <span className="absolute right-1 top-1 rounded bg-nd-danger px-1.5 py-0.5 text-[13px] font-bold text-white">
                                {EQUIPMENT_LABEL[k]} 모자람 {minToHm(span.from)}~{minToHm(span.to)}
                              </span>
                            </div>
                          );
                        }),
                      )}
                    {d === today && nowMin >= h0 * 60 && nowMin <= h1 * 60 && (
                      <div className="pointer-events-none absolute inset-x-0 z-[3] h-0.5 bg-nd-danger" style={{ top: (nowMin - h0 * 60) * (HOUR_PX / 60) }}>
                        <span className="absolute -left-1 -top-[5px] h-3 w-3 rounded-full bg-nd-danger" />
                      </div>
                    )}
                    {placed.map(({ item: s, from, to, col, cols }) => {
                      const c = colorOf(s.projectId);
                      const top = (from - h0 * 60) * (HOUR_PX / 60);
                      const height = Math.max(26, (to - from) * (HOUR_PX / 60) - 2);
                      const { tag, rest } = splitTitle(s.title);
                      const proj = s.projectId ? projectMap.get(s.projectId) : undefined;
                      const people = peopleOf(s, memberMap);
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => setEditing({ schedule: s })}
                          data-week-block={s.id}
                          className={cn(
                            "absolute z-[2] flex flex-col items-start gap-0.5 overflow-hidden rounded-lg border-l-4 px-1.5 py-1 text-left shadow-sm transition-opacity hover:z-[4] hover:shadow-md",
                            !hasFocus(s) && "opacity-25",
                          )}
                          style={{
                            top,
                            height,
                            left: `calc(${col} * 100% / ${cols} + 2px)`,
                            width: `calc(100% / ${cols} - 4px)`,
                            borderColor: c.bar,
                            backgroundColor: c.bg,
                            color: c.text,
                          }}
                          title={[`${minToHm(from)}~${minToHm(to)} ${s.title}`, people.length ? `인력 ${people.map((p) => shortName(p.name)).join(" · ")}` : "", hasEquipment(s.equipment) ? `장비 ${equipmentText(s.equipment)} (이 일정부터 철수까지)` : ""].filter(Boolean).join("\n")}
                        >
                          {height < 80 ? (
                            // 짧은 일정 — 시간과 제목을 한 줄에 (배지에 제목이 밀려 안 보이지 않게)
                            <span className="line-clamp-1 text-[14px] font-extrabold leading-snug">
                              <span className="nd-num mr-1 text-[13px] font-bold opacity-80">
                                {minToHm(from)}~{minToHm(to)}
                              </span>
                              {rest}
                            </span>
                          ) : (
                            <>
                              <span className="nd-num text-[13px] font-bold leading-tight opacity-80">
                                {minToHm(from)}~{minToHm(to)}
                              </span>
                              <span className={cn("text-[14px] font-extrabold leading-snug", height < 120 ? "line-clamp-2" : "line-clamp-3")}>{rest}</span>
                            </>
                          )}
                          {height >= 100 && (proj || tag) && <span className="line-clamp-1 text-[13px] font-semibold opacity-80">{proj ? calName(proj.name) : tag}</span>}
                          {(people.length > 0 || hasEquipment(s.equipment)) && height >= 50 && (
                            <span className="mt-auto flex flex-wrap gap-1 pt-0.5">
                              {people.map((p) => (
                                <PersonBadge key={p.key} name={p.name} color={p.color} guest={p.guest} dim={!!focus && focus !== p.key} />
                              ))}
                              {EQUIPMENT_KINDS.filter((k) => (s.equipment?.[k] ?? 0) > 0).map((k) => (
                                <span key={k} className="inline-flex h-6 items-center gap-0.5 rounded-full bg-white/80 px-1.5 text-[13px] font-bold" title={`${EQUIPMENT_LABEL[k]} ${s.equipment![k]}대`}>
                                  <Icon icon={EQUIPMENT_ICON[k]} size={15} />
                                  {s.equipment![k]}
                                </span>
                              ))}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        <p className="break-keep border-t border-nd-line px-4 py-3 text-[14px] text-nd-fg-3 sm:px-6">빈 칸을 누르면 그 시각에 새 일정 · 일정을 누르면 고치기 · 위 사람 배지를 누르면 그 사람 일정만 진하게<span className="hidden md:inline"> · − / + 로 칸 크기</span></p>
      </Card>

      {editing && (
        <ScheduleDialog
          key={editing.schedule?.id ?? "new"}
          schedule={editing.schedule}
          draft={editing.draft}
          projects={all}
          members={members}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}

/** 날짜 줄의 장비 — 「포토부스 3/3」, 모자라면 빨강. 커서를 두면 그 순간 쓰는 프로젝트 */
function DayEquipment({ day }: { day: EquipmentDay }) {
  const kinds = EQUIPMENT_KINDS.filter((k) => day.used[k] > 0);
  if (kinds.length === 0) return null;
  return (
    <div className="mt-1.5 flex flex-wrap gap-1">
      {kinds.map((k) => {
        const over = day.over[k].length > 0;
        return (
          <Tooltip
            key={k}
            label={
              <div className="text-[13px] leading-relaxed">
                <div className="font-bold">
                  {EQUIPMENT_LABEL[k]} 가장 많이 쓸 때 {day.used[k]}대 · 보유 {EQUIPMENT_OWNED[k]}대
                </div>
                {day.users[k].map((u) => (
                  <div key={u.id}>
                    {calName(u.name)} {u.count}대
                  </div>
                ))}
                {over && <div className="font-bold text-red-300">모자람 {day.over[k].map((x) => `${minToHm(x.from)}~${minToHm(x.to)}`).join(", ")}</div>}
                {!day.timed && <div className="opacity-80">시간 일정이 없어 하루 전체로 셈</div>}
              </div>
            }
          >
            <span className={cn("inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-[13px] font-extrabold", over ? "bg-nd-danger text-white" : "bg-slate-100 text-nd-fg")}>
              <Icon icon={EQUIPMENT_ICON[k]} size={15} />
              {EQUIPMENT_LABEL[k]} {day.used[k]}/{EQUIPMENT_OWNED[k]}
            </span>
          </Tooltip>
        );
      })}
    </div>
  );
}

// ---- 일정 고치기 창 --------------------------------------------------

const toForm = (s: Partial<Schedule>) => ({
  title: s.title ?? "",
  date: s.date ?? "",
  startTime: s.startTime ?? "",
  endTime: s.endTime ?? "",
  projectId: s.projectId ?? "",
  targetIds: s.targetIds ?? [],
  guests: (s.guests ?? []).join(", "),
  equipment: s.equipment,
  content: s.content ?? "",
});
type Form = ReturnType<typeof toForm>;

const toInput = (f: Form) => ({
  title: f.title.trim(),
  date: f.date,
  startTime: f.startTime || undefined,
  endTime: f.startTime && f.endTime ? f.endTime : undefined,
  projectId: f.projectId || undefined,
  targetIds: f.targetIds,
  guests: f.guests.split(/[,·]/).map((g) => g.trim()).filter(Boolean).length ? f.guests.split(/[,·]/).map((g) => g.trim()).filter(Boolean) : undefined,
  equipment: hasEquipment(f.equipment) ? (f.equipment as ProjectEquipment) : undefined,
  content: f.content.trim() || undefined,
});

function formError(f: Form): string | null {
  if (!f.title.trim()) return "제목을 적어 주세요.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date)) return "날짜를 골라 주세요.";
  if (f.startTime && f.endTime && f.endTime <= f.startTime) return "끝 시간이 시작보다 늦어야 합니다.";
  return null;
}

function ScheduleDialog({
  schedule,
  draft,
  projects,
  members,
  onClose,
}: {
  schedule?: Schedule;
  draft?: Partial<Schedule>;
  projects: BoardItem[];
  members: Member[];
  onClose: () => void;
}) {
  const toast = useToast();
  const confirm = useConfirm();
  const [form, setForm] = useState<Form>(() => toForm(schedule ?? draft ?? {}));
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [message, setMessage] = useState<string | null>(null);
  const lastSent = useRef(JSON.stringify(toInput(toForm(schedule ?? {}))));
  const creating = !schedule;
  const err = formError(form);

  // 고치는 중이면 손을 멈추고 0.8초 뒤 저장 (사용자 「저장 버튼 없이」)
  useEffect(() => {
    if (creating || err) return;
    const body = JSON.stringify(toInput(form));
    if (body === lastSent.current) return;
    const t = window.setTimeout(async () => {
      setState("saving");
      try {
        await updateSchedule(schedule!.id, toInput(form));
        lastSent.current = body;
        setState("saved");
        setMessage(null);
      } catch (e) {
        setState("error");
        setMessage(e instanceof Error ? e.message : "저장하지 못했습니다.");
      }
    }, 800);
    return () => window.clearTimeout(t);
  }, [form, creating, err, schedule]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const project = projects.find((p) => p.id === form.projectId);
  const projectOptions = useMemo(
    () =>
      projects
        .filter((p) => p.status !== "cancelled" && (p.status !== "done" || p.id === form.projectId))
        .map((p) => ({ p, from: itemRange(p)?.from ?? "9999" }))
        .sort((a, b) => a.from.localeCompare(b.from)),
    [projects, form.projectId],
  );

  const create = async () => {
    if (err) return setMessage(err);
    setState("saving");
    try {
      await addSchedule(toInput(form));
      toast.success("일정을 만들었습니다.");
      onClose();
    } catch (e) {
      setState("error");
      setMessage(e instanceof Error ? e.message : "만들지 못했습니다.");
    }
  };
  const remove = async () => {
    if (!schedule) return;
    if (!(await confirm({ title: "이 일정을 지울까요?", message: schedule.title, tone: "danger", confirmLabel: "지우기" }))) return;
    await deleteSchedule(schedule.id);
    toast.success("일정을 지웠습니다.");
    onClose();
  };

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={creating ? "새 일정" : "일정"}
      description={
        creating
          ? "프로젝트 · 시간 · 사람 · 장비를 적으면 「주」 보기와 장비 겹침에 바로 들어갑니다."
          : state === "saving"
            ? "저장 중…"
            : state === "saved"
              ? "✓ 저장됨 — 고치면 바로 저장됩니다"
              : state === "error"
                ? `저장하지 못했습니다 — ${message ?? ""}`
                : "고치면 바로 저장됩니다"
      }
      footer={
        <>
          {!creating && (
            <Button variant="ghost" icon={Trash2} className="mr-auto text-nd-danger-text" onClick={() => void remove()}>
              지우기
            </Button>
          )}
          {creating ? (
            <>
              <Button variant="secondary" onClick={onClose}>
                취소
              </Button>
              <Button onClick={() => void create()} loading={state === "saving"} disabled={!!err}>
                만들기
              </Button>
            </>
          ) : (
            <Button variant="secondary" onClick={onClose}>
              닫기
            </Button>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-4 text-[15px]">
        <Field label="제목">
          <Input value={form.title} onChange={(e) => set("title", e.target.value)} placeholder="예: 1차 설치 · 양재 aT센터" autoFocus={creating} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="날짜">
            <Input type="date" value={form.date} onChange={(e) => set("date", e.target.value)} />
          </Field>
          <Field label="시작" hint="비우면 하루 종일">
            <Input type="time" step={600} value={form.startTime} onChange={(e) => set("startTime", e.target.value)} />
          </Field>
          <Field label="끝">
            <Input type="time" step={600} value={form.endTime} onChange={(e) => set("endTime", e.target.value)} disabled={!form.startTime} />
          </Field>
        </div>
        <Field label="프로젝트">
          <Select value={form.projectId} onChange={(e) => set("projectId", e.target.value)}>
            <option value="">프로젝트 없음</option>
            {projectOptions.map(({ p, from }) => (
              <option key={p.id} value={p.id}>
                {from !== "9999" ? `${mdLabel(from)} · ` : ""}
                {calName(p.name)} ({PROJECT_STATUS_LABEL[p.status]})
              </option>
            ))}
          </Select>
        </Field>
        <div>
          <div className="mb-1.5 text-nd-caption font-medium text-nd-fg-2">인력</div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="팀원">
            {members.map((m) => {
              const on = form.targetIds.includes(m.id);
              return (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => set("targetIds", on ? form.targetIds.filter((x) => x !== m.id) : [...form.targetIds, m.id])}
                  className={cn("flex h-9 items-center gap-1.5 rounded-full border pl-1 pr-3 text-[14px] font-semibold", on ? "border-nd-accent bg-nd-accent-soft text-nd-fg" : "border-nd-line text-nd-fg-2 hover:bg-nd-sunken")}
                >
                  <MemberAvatar name={m.name} color={m.color} avatar={m.avatar} className="h-7 w-7 text-xs" />
                  {shortName(m.name)}
                </button>
              );
            })}
          </div>
          <Input className="mt-2" value={form.guests} onChange={(e) => set("guests", e.target.value)} placeholder="팀원이 아닌 사람 — 쉼표로 (예: 헬라, 다혜)" />
        </div>
        <div>
          <div className="mb-1.5 text-nd-caption font-medium text-nd-fg-2">이 일정부터 쓰는 장비</div>
          <EquipmentStepper value={form.equipment} onChange={(v) => set("equipment", v)} />
          <p className="mt-2 text-[13px] text-nd-fg-3">
            설치 일정에 적으세요 — 이 일정이 시작할 때부터 같은 프로젝트의 마지막 일정(철수)이 끝날 때까지 잡힙니다.
            {project && hasEquipment(project.equipment) && ` 이 프로젝트 장비: ${equipmentText(project.equipment)}.`}
            {form.equipment && hasEquipment(form.equipment) && !form.projectId && " 프로젝트를 고르지 않으면 장비를 세지 않습니다."}
          </p>
        </div>
        <Field label="내용">
          <Textarea rows={4} value={form.content} onChange={(e) => set("content", e.target.value)} />
        </Field>
        {message && state !== "error" && <p className="text-[14px] text-nd-danger-text">{message}</p>}
        {creating && err && form.title && <p className="text-[14px] text-nd-danger-text">{err}</p>}
      </div>
    </Dialog>
  );
}
