"use client";

// ============================================================
//  성과 관리 공용 부품 — 표기 · 사람 · 몫 막대 · 심사 진행
// ------------------------------------------------------------
//  사람 순서는 어디서나 명단 순서(가나다)다. 금액이 큰 순서로 다시 세우지 않는다.
//  색은 사람만 갖는다. 글자는 늘 글자색이고, 색은 옆의 점과 막대가 맡는다.
// ============================================================
import { useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { BookOpen, Clapperboard, GraduationCap, Layers, RotateCcw, Tent } from "lucide-react";
import { Badge, Button, Icon, InlineNotice, Spinner, cn, useConfirm, type ConfirmOptions, type LucideIcon, type Tone } from "@/components/neander/ui";
import { prevMonth, type Exec, type Job, type PerfItem } from "@/lib/neander/performance/model";
import type { ItemView, PerfData } from "@/lib/neander/performance/server/service";
import { JUDGES, judgeOf } from "@/lib/neander/performance/panel";
import { BIZ_LABEL, GRADE_LABEL, REJUDGE_LIMIT, type Biz, type Grade } from "@/lib/neander/performance/rules";
import { monthName, num, pct, pts, won } from "@/lib/neander/performance/steps";
import { isActive, isResting, isShort, restsUntil, usePerf } from "./ctx";

/** 우리말은 낱말 중간에서 줄을 바꾸지 않는다. 띄어쓰기 없는 긴 주소만 끊는다 */
export const KEEP = "break-keep [overflow-wrap:break-word]";
/** 창 — 칸 이름은 진하게, 안내 글은 휴대폰에서도 15px 아래로 줄지 않게 */
export const WIN = `${KEEP} [&_.nd-field-label]:text-nd-fg [&_.nd-field-label]:!text-[15px] [&_.nd-field-hint]:text-nd-fg-2 [&_.nd-field-hint]:!text-[15px] [&_.nd-field-hint]:leading-relaxed`;
/** 되묻는 창 */
export function useAsk() {
  const confirm = useConfirm();
  const keep = (x: ReactNode) => x && <span className={cn("block", KEEP)}>{x}</span>;
  return (o: ConfirmOptions) => confirm({ text: "large", ...o, title: keep(o.title), message: keep(o.message) });
}

// ---- 표기 ------------------------------------------------------
export { monthName, num, pct, pts, won };
/** 감사가 짚었지만 쓰지 않은 묶음에 붙이는 말 (engine.ts 의 isIdle) */
export const IDLE = "묶어도 합계가 줄지 않아 점수는 그대로입니다.";
export const when = (at: number) => new Date(at).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
export const hourText = (at: number) => new Date(at).toLocaleString("ko-KR", { month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
export const dayText = (ymd: string) => `${Number(ymd.slice(5, 7))}월 ${Number(ymd.slice(8))}일`;
/** 끝난 날이 이 달보다 앞인 일 — 이 달에 한 것만 센다는 것과, 앞 달이 열려 있으면 거기에 올리라는 말. moving 은 이미 올린 것일 때 */
export function lateText(d: Pick<PerfData, "month" | "since" | "months">, isOpen: (m: string) => boolean, moving = false): string {
  const [m, last] = [monthName(d.month), prevMonth(d.month)];
  const head = `끝난 날이 ${dayText(d.since)}보다 앞입니다. ${m}에는 ${d.since === `${d.month}-01` ? `${m}에` : `${dayText(d.since)}부터`} 한 것만 셉니다.`;
  if (!d.months.includes(last)) return head;
  return `${head} ${isOpen(last) ? `${monthName(last)}이 아직 확정되지 않았으니 ${moving ? "이 성과를 빼고 " : ""}${monthName(last)} 화면에서 올려 주세요.` : `${monthName(last)}은 이미 확정해서 더 올릴 수 없습니다.`}`;
}
/** 창을 열어 둔 사이에 저장할 수 없게 된 까닭 — 창은 닫지 않고 남겨, 적던 글을 옮겨 둘 수 있게 한다 */
export const shutWhy = (closed: boolean, item?: Pick<ItemView, "void">) =>
  closed ? "그 사이 이 달이 확정되어 저장할 수 없습니다. 적던 글이 필요하면 복사해 두세요." : item?.void ? "그 사이 이 성과가 빠져 저장할 수 없습니다. 적던 글이 필요하면 복사해 두세요." : null;
export const periodText = (i: Pick<PerfItem, "start" | "end">) =>
  i.start && i.end ? (i.start === i.end ? dayText(i.start) : `${dayText(i.start)} ~ ${dayText(i.end)}`) : i.start ? `${dayText(i.start)}부터` : i.end ? `${dayText(i.end)}까지` : "";

// ---- 사업 ------------------------------------------------------
export const BIZ_ICON: Record<Biz, LucideIcon> = { studio: Clapperboard, exp: Tent, smoat: BookOpen, edu: GraduationCap, etc: Layers };
export function BizName({ biz, className, size = 15 }: { biz: Biz; className?: string; size?: number }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap", className)}>
      <Icon icon={BIZ_ICON[biz]} size={size} className="shrink-0 text-nd-fg-3" />
      {BIZ_LABEL[biz]}
    </span>
  );
}

// ---- 사람 ------------------------------------------------------
export const Dot = ({ color, size = 9 }: { color: string; size?: number }) => <span aria-hidden className="inline-block shrink-0 rounded-full" style={{ width: size, height: size, backgroundColor: color }} />;
export function Who({ exec, children, className }: { exec?: Exec; children?: ReactNode; className?: string }) {
  if (!exec) return <span className={className}>알 수 없음</span>;
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-1.5", className)}>
      <Dot color={exec.color} />
      <span className="truncate">{exec.name}</span>
      {children}
    </span>
  );
}

export interface Part {
  id: string;
  label: string;
  value: number;
  color: string;
}
/** 얇은 몫 막대 — 칸 사이 2px 는 바탕색. of 를 주면 그 값이 막대 전체이고, 모자란 만큼은 빈 칸으로 남는다 */
export function ShareBar({ parts, of, height = 8, className, empty = "아직 없음" }: { parts: Part[]; of?: number; height?: number; className?: string; empty?: string }) {
  const live = parts.filter((p) => p.value > 0);
  const total = live.reduce((n, p) => n + p.value, 0);
  const text = live.length ? live.map((p) => `${p.label} ${pct(p.value / total)}`).join(", ") : empty;
  return (
    <div role="img" aria-label={text} title={text} className={cn("flex w-full gap-[2px] overflow-hidden rounded-[4px]", !live.length && "bg-nd-fg/[.06]", className)} style={{ height }}>
      {live.map((p) => (
        <span key={p.id} className="h-full min-w-[2px] transition-[flex-grow] duration-500 ease-nd motion-reduce:transition-none" style={{ flexGrow: p.value, flexBasis: 0, backgroundColor: p.color }} />
      ))}
      {live.length > 0 && of !== undefined && of > total && <span className="h-full bg-nd-fg/[.06] transition-[flex-grow] duration-500 ease-nd motion-reduce:transition-none" style={{ flexGrow: of - total, flexBasis: 0 }} />}
    </div>
  );
}
/** 네 사람 밖(직원 · 외주)의 몫 색 */
export const OUTSIDE = "#94a3b8";
export const shareParts = (shares: Record<string, number>, execs: Exec[], other = 0): Part[] => [
  ...execs.map((e) => ({ id: e.id, label: e.name, value: shares[e.id] ?? 0, color: e.color })),
  ...(other > 0 ? [{ id: "other", label: "네 사람 밖", value: other, color: OUTSIDE }] : []),
];

// ---- 판단 표시 ----------------------------------------------------
const GRADE_TONE: Record<Grade, Tone> = { A: "success", B: "info", C: "warning", D: "danger" };
export const GradeBadge = ({ value }: { value: Grade }) => <Badge size="lg" tone={GRADE_TONE[value]}>근거 {value} · {GRADE_LABEL[value]}</Badge>;

// ---- 심사 진행 ----------------------------------------------------
export const jobText = (j: Job) =>
  j.step === "queued" ? "심사 차례를 기다립니다"
    : j.step === "read" ? "자료를 모으고 있습니다"
      : j.step === "judge" ? `심사 셋이 따로 읽고 있습니다 (${j.done.length}/${JUDGES.length})`
        : j.step === "talk" ? "의견이 갈려 서로의 이유를 읽고 다시 매깁니다"
          : j.step === "count" ? "점수를 계산합니다"
            : j.step === "failed" ? "심사가 끊겼습니다" : "";

/** 심사 셋의 등 — 답을 낸 심사부터 켜진다 */
export function Lamps({ job }: { job: Job }) {
  const wait = job.step === "queued" || job.step === "read";
  return (
    <span aria-hidden className="inline-flex items-center gap-1">
      {JUDGES.map((j) => {
        const on = job.step === "count" || job.done.includes(j.key);
        return <span key={j.key} className={cn("h-2 w-2 rounded-full transition-colors duration-nd", on ? "bg-nd-accent" : "bg-nd-fg/15", !on && !wait && "animate-pulse")} />;
      })}
    </span>
  );
}
/** 한 건의 심사 상태 — 도는 중 · 끊김 · 아직 */
export function JobState({ item, compact = false }: { item: Pick<ItemView, "id" | "job" | "months" | "dirty" | "moved" | "until" | "lack">; compact?: boolean }) {
  const { judge, closed, data, stop } = usePerf();
  const j = item.job;
  if (isActive(j)) {
    // 부를 PC 가 없으면 도는 것처럼 보이지 않게 까닭을 적는다
    if (j!.step === "queued" && stop) return <span className="text-[15px] leading-relaxed text-nd-fg-2" role="status">{compact ? "줄에서 기다림" : `심사 줄에 서 있습니다. ${stop}`}</span>;
    return (
      <span className="inline-flex items-center gap-2 text-[15px] text-nd-accent-strong" role="status">
        <Lamps job={j!} />
        {compact ? (j!.step === "queued" ? "차례 기다림" : "심사 중") : jobText(j!)}
      </span>
    );
  }
  if (closed) return null;
  if (isShort(j)) return <span className="text-[15px] leading-relaxed text-nd-fg-2">{compact ? "심사 하나 기다림" : `${j!.need!.map((k) => judgeOf(k)?.label ?? k).join(" · ")}의 답을 지금 받을 수 없어 둘의 답으로 먼저 쟀습니다. 받을 수 있게 되면 그 심사만 다시 부릅니다.`}</span>;
  const until = restsUntil(item);
  if (until) {
    const lost = isResting(j) && !item.dirty;
    return (
      <span className="text-[15px] leading-relaxed text-nd-fg-2">
        {compact ? `${hourText(until)} 다시 심사` : lost ? "심사 하나가 답하지 못해 둘의 답으로 먼저 쟀습니다. 잠시 뒤 그 심사만 다시 부릅니다." : `내용이 바뀌었습니다. ${monthName(data.month)}에 바로 심사하는 ${REJUDGE_LIMIT}번을 다 써서 ${hourText(until)}에 다시 심사합니다. 그때까지는 지금 점수로 갑니다.`}
      </span>
    );
  }
  if (!item.dirty && !j) return null;
  const failed = j?.step === "failed";
  const again = failed || !!item.months[data.month];
  const lack = !failed && item.lack;
  return (
    <span className="inline-flex flex-wrap items-center gap-2 text-[15px] text-nd-warning-text">
      {failed ? "심사가 끊겼습니다" : lack ? "심사 하나가 답하지 못함" : item.moved ? "장부가 바뀜" : again ? "내용이 바뀜" : "심사 전"}
      {!compact && failed && j?.error && <span className="text-nd-fg-2">{j.error}</span>}
      <Button size="sm" variant="secondary" icon={failed ? RotateCcw : undefined} onClick={(e) => { e.stopPropagation(); void judge([item.id]); }}>{lack ? "다시 부르기" : again ? "다시 심사" : "심사하기"}</Button>
    </span>
  );
}

// ---- 구역과 단추 --------------------------------------------------
/** 안내 상자 — 바탕만 물들이고 글은 글자색으로 적는다. 색 글씨로는 긴 글이 잘 읽히지 않는다 */
export const Note = ({ children, className, ...p }: ComponentProps<typeof InlineNotice>) => <InlineNotice {...p} className={cn("max-sm:flex-col", className)}><div className="text-nd-fg">{children}</div></InlineNotice>;
/** 카드 안에 접어 두는 상자 — 카드 제목보다 커 보이지 않게 제목을 본문만 하게 줄인다 */
export const FOLD = "[&_h3_.text-nd-section]:!text-[17px] [&_h3_.text-nd-section]:!font-bold [&_h3_.text-nd-section]:!leading-snug [&_h3_.text-nd-caption]:!text-[15px] [&_h3_.text-nd-caption]:text-nd-fg-2";
/** 상세의 한 구역 */
export function Section({ title, hint, flush, children }: { title: string; hint?: ReactNode; flush?: boolean; children: ReactNode }) {
  return (
    <section className={cn("border-t border-nd-line py-6 first:border-t-0", flush && "border-t-0")}>
      <h3 className="text-[20px] font-semibold leading-snug text-nd-fg">{title}</h3>
      {hint && <p className="mt-1 text-[16px] leading-relaxed text-nd-fg-2">{hint}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}
/** 누른 단추 하나만, 저장하고 다시 받을 때까지 도는 표시를 건다 — 두 번 눌러 되돌아가지 않게 */
export function useAct() {
  const { run } = usePerf();
  const [busy, setBusy] = useState<string | null>(null);
  const on = useRef(false);
  const act = async <T,>(key: string, fn: () => Promise<T>, done?: string | ((r: T) => string), then?: () => void) => {
    if (on.current) return;
    on.current = true;
    setBusy(key);
    const got = await run(async () => ({ r: await fn() }), typeof done === "function" ? ({ r }) => done(r) : done);
    on.current = false;
    setBusy(null);
    if (got) then?.();
  };
  return { busy, act };
}

/** 상자 너비를 따라간다 — 화면을 열어 둔 채 첫 점수가 들어와 상자가 나중에 생겨도 그때부터 잰다 */
export function useWidth<T extends HTMLElement>() {
  const [el, ref] = useState<T | null>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    ro.observe(el);
    setWidth(Math.round(el.clientWidth));
    return () => ro.disconnect();
  }, [el]);
  return [ref, width] as const;
}

// ---- 움직이는 숫자 -------------------------------------------------
const still = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
/** 숫자가 바뀌면 앞 값에서 새 값으로 굴러간다 */
export function useTween(value: number, ms = 700): number {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = from.current;
    if (start === value) return;
    if (still()) {
      from.current = value;
      setShown(value);
      return;
    }
    const t0 = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / ms);
      const v = start + (value - start) * (1 - (1 - k) ** 3);
      from.current = v;
      setShown(k < 1 ? v : value);
      if (k < 1) raf = requestAnimationFrame(step);
      else from.current = value;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return shown;
}
/** 방금 얼마나 바뀌었나 — 잠깐 보였다 사라진다 */
export function useDelta(value: number, key: string, ms = 12_000): number {
  const last = useRef({ key, value });
  const [delta, setDelta] = useState(0);
  useEffect(() => {
    // 달을 옮겨 숫자가 달라진 것은 「바뀜」 이 아니다
    const same = last.current.key === key;
    const d = same ? value - last.current.value : 0;
    last.current = { key, value };
    if (!same) setDelta(0);
    if (!d) return;
    setDelta(d);
    const t = window.setTimeout(() => setDelta(0), ms);
    return () => window.clearTimeout(t);
  }, [value, key, ms]);
  return delta;
}
export const DeltaText = ({ value, unit = "원" }: { value: number; unit?: string }) =>
  Math.abs(value) < 1 ? null : (
    <span className="animate-in fade-in slide-in-from-bottom-1 text-[15px] font-medium text-nd-fg-2 duration-nd">
      방금 {value > 0 ? "+" : "−"}{Math.abs(Math.round(value)).toLocaleString("ko-KR")}{unit}
    </span>
  );

/** 창 아래 단추 옆에 적는 까닭 — 휴대폰에서는 단추 위에 한 줄을 다 쓴다 */
export const Why = ({ children }: { children: ReactNode }) => <span className="basis-full text-[15px] text-nd-danger-text sm:min-w-0 sm:flex-1 sm:basis-0" role="status">{children}</span>;

/** 기다리는 자리 */
export const Working = ({ children }: { children: ReactNode }) => (
  <span className="inline-flex items-center gap-2 text-[15px] text-nd-fg-2" role="status"><Spinner size={14} />{children}</span>
);
