// GL AI STUDIO 업체 관리 사이트(gl-studio-admin · 원본 alstudio/gl-studio-web/src/lib/derive.ts)의 사본 — AI STUDIO 홈이
// 그쪽 /api/state 를 같은 규칙으로 읽으려고 그대로 가져왔다. 그쪽 계산 · 자료 모양이 바뀌면 여기도 같이 맞춘다.

import { addDays, addMonths, dayInMonth, diffDays, inRange, monthOf, weekday } from "./dates";
import type { Client, EventType, ISODate, Month, Post, PostStatus, PostType, PostView, Report, Snap, Video, WorkEvent } from "./types";

export const POST_LABEL: Record<PostType, string> = {
  reel: "릴스",
  carousel: "캐러셀",
  etc: "기타",
};

export const STATUS_LABEL: Record<PostStatus, string> = {
  planned: "예정",
  made: "제작완료",
  uploaded: "업로드완료",
};

export const EVENT_LABEL: Record<EventType, string> = {
  plan: "기획 전달",
  draft: "초본 전달",
  request: "수정 요청",
  revision: "수정본 전달",
  approve: "업체 업로드",
  etc: "기타",
};

export const fmtNum = (n: number) => n.toLocaleString("ko-KR");

/* ── 한 달 = 10일 ~ 다음 달 9일 ─────────────────────────────
 * 뷰클린 · 바비온 모두 매달 10일을 기준으로 본다(2026-12-26). 이름은 시작하는 달: 12.10 – 1.9 = 12월.
 * 관리를 시작한 달은 시작일부터(뷰클린 11.4 – 12.9 = 11월). 그래서 뷰클린 보고 기간과 한 달이 늘 같다.
 *
 * 업체마다 시작하는 날을 바꿀 수 있다(Client.monthStart, 2026-12-28). 제이진옴므는 30일: 12.30 – 1.29.
 * 16일 뒤에 시작하면 날이 더 많은 다음 달 이름을 쓴다(12.30 – 1.29 = 1월). 2월처럼 30일이 없으면 말일에 시작한다. */

export const MONTH_START = 10;

export interface Period {
  month: Month;
  from: ISODate;
  to: ISODate;
}

type Terms = Pick<Client, "startDate" | "monthStart">;

export const monthStartOf = (client: Pick<Client, "monthStart">) => client.monthStart ?? MONTH_START;

/** 관리 시작일을 생각하지 않은 그 한 달의 첫날 */
function opens(client: Terms, month: Month): ISODate {
  const day = monthStartOf(client);
  return dayInMonth(day > 15 ? addMonths(month, -1) : month, day);
}
function naturalMonth(client: Terms, d: ISODate): Month {
  const next = addMonths(monthOf(d), 1);
  return [next, monthOf(d)].find((m) => opens(client, m) <= d) ?? addMonths(monthOf(d), -1);
}

/** 관리를 시작한 달 = 첫 한 달. 며칠 안 남기고 시작했으면 그 며칠은 다음 한 달에 붙인다(12.28 시작 → 12.28 – 1.29) */
export function firstPeriod(client: Terms): Month {
  if (monthStartOf(client) === MONTH_START) return monthOf(client.startDate);
  const m = naturalMonth(client, client.startDate);
  return diffDays(client.startDate, opens(client, addMonths(m, 1))) < 15 ? addMonths(m, 1) : m;
}

export function periodOf(client: Terms, month: Month): Period {
  const from = month === firstPeriod(client) ? client.startDate : opens(client, month);
  return { month, from, to: addDays(opens(client, addMonths(month, 1)), -1) };
}

/** 그날이 든 한 달(12.9 → 11월, 12.10 → 12월). 관리를 시작하기 전 날짜는 첫 달로 */
export function periodMonthOf(client: Terms, d: ISODate): Month {
  const m = naturalMonth(client, d);
  const first = firstPeriod(client);
  return m < first ? first : m;
}

/* ── 보고 기간 ─────────────────────────────────────────────
 * 매월 reportDay(9일)에 보내는 보고서가 다루는 기간.
 * 첫 보고서는 관리 시작일부터(뷰클린: 11.4 – 12.9), 그 뒤로는 지난 송부일 다음 날부터(12.10 – 1.9). */

export interface Cycle {
  due: ISODate;
  from: ISODate;
  to: ISODate;
}

export function cycleDueIn(client: Client, month: Month): Cycle | null {
  if (!client.reportDay) return null;
  if (monthStartOf(client) !== MONTH_START) {
    // 한 달 기준을 따로 정한 업체: 송부일까지 끝난 가장 최근 한 달을 다룬다
    const due = dayInMonth(month, client.reportDay);
    const m = naturalMonth(client, addDays(due, 1));
    const covered = addMonths(m, -1);
    if (covered < firstPeriod(client)) return null;
    const { from, to } = periodOf(client, covered);
    return { due, from, to };
  }
  const firstMonth = addMonths(monthOf(client.startDate), 1);
  if (month < firstMonth) return null;
  const due = dayInMonth(month, client.reportDay);
  const from = month === firstMonth ? client.startDate : addDays(dayInMonth(addMonths(month, -1), client.reportDay), 1);
  return { due, from, to: due };
}

/** 오늘이 들어 있는 보고 기간 */
export function currentCycle(client: Client, today: ISODate): Cycle | null {
  const month = monthOf(today);
  const now = cycleDueIn(client, month);
  if (now && today <= now.due) return now;
  for (const m of [addMonths(month, 1), addMonths(monthOf(client.startDate), 1), addMonths(monthOf(client.startDate), 2)]) {
    const c = cycleDueIn(client, m);
    if (c) return c;
  }
  return null;
}

/** 첫 보고 기간부터 지금 기간까지, 최근 것부터 */
export function cyclesUntil(client: Client, today: ISODate): Cycle[] {
  const last = currentCycle(client, today);
  if (!last) return [];
  const list: Cycle[] = [];
  for (let m = monthOf(last.due); ; m = addMonths(m, -1)) {
    const c = cycleDueIn(client, m);
    if (!c) return list;
    list.push(c);
  }
}

/** 아직 보냄 표시가 없는 보고서, 오래된 것부터. 맨 앞이 지금 챙길 보고서입니다. */
export function unsentCycles(client: Client, reports: Report[], today: ISODate): Cycle[] {
  const sent = new Set(reports.filter((r) => r.clientId === client.id && r.sent).map((r) => r.due));
  return cyclesUntil(client, today)
    .filter((c) => !sent.has(c.due))
    .reverse();
}

/* ── 업로드 ── */

/** 사람이 고른 상태. 게시물 링크가 있으면 올라간 것이 분명하므로 늘 업로드완료 */
export const statusOf = (post: Pick<Post, "url" | "status">): PostStatus => (post.url ? "uploaded" : (post.status ?? "planned"));

/** done: 올림 · planned: 올리기 전(예정 · 제작완료) · late: 날짜가 지났는데 업로드완료가 아님 */
export type PostState = "done" | "planned" | "late";

export function postState(post: Post, today: ISODate): PostState {
  if (statusOf(post) === "uploaded") return "done";
  if (post.type === "etc") return post.date <= today ? "done" : "planned";
  return post.date >= today ? "planned" : "late";
}

/** 월 8편에 들어가는 항목인지 (릴스와 대체 게시물은 포함, '기타' 일정은 제외) */
export const counts = (p: Post) => p.type !== "etc";

export const byDate = (a: { date: ISODate }, b: { date: ISODate }) => a.date.localeCompare(b.date);

export function postsIn(posts: PostView[], clientId: string, from: ISODate, to: ISODate): PostView[] {
  return posts.filter((p) => p.clientId === clientId && inRange(p.date, from, to)).sort(byDate);
}

export type MetricKey = "views" | "likes" | "shares";
export const METRICS: { key: MetricKey; label: string }[] = [
  { key: "views", label: "조회수" },
  { key: "likes", label: "좋아요" },
  { key: "shares", label: "공유" },
];

/** 기록된 값만 더합니다. 하나도 없으면 null(0과 구별). */
export function sumMetric(posts: PostView[], key: MetricKey): number | null {
  const values = posts.map((p) => p.latest?.[key]).filter((v): v is number => v != null);
  return values.length ? values.reduce((a, b) => a + b, 0) : null;
}

/**
 * 가장 최근 값과 그 직전 값. 값마다 따로 찾습니다
 * (12/8엔 조회수만, 12/26엔 좋아요까지 적었을 수 있음).
 */
export function latestOf(snaps: Snap[] | undefined): { latest?: Snap; prev?: Snap } {
  if (!snaps?.length) return {};
  const last = snaps[snaps.length - 1];
  const pick = (key: MetricKey, nth: number) => snaps.filter((s) => s[key] != null).at(-1 - nth)?.[key] ?? null;
  const latest: Snap = { ...last, views: pick("views", 0), likes: pick("likes", 0), shares: pick("shares", 0) };
  const before = { views: pick("views", 1), likes: pick("likes", 1), shares: pick("shares", 1) };
  const prev = before.views != null || before.likes != null || before.shares != null ? { ...last, ...before } : undefined;
  return { latest, prev };
}

/* ── 영상 전달 기록 (제작·전달 업체) ── */

/** 지금 누구 차례인지 */
export type Turn = "none" | "client" | "us" | "done";

export interface Step {
  event: WorkEvent;
  label: string;
  future: boolean;
}

export interface Track {
  video: Video;
  steps: Step[];
  turn: Turn;
  since?: ISODate;
  days: number;
  /** 올릴 날이 지났는데 아직 체크하지 않음 */
  overdue: boolean;
}

export const TURN_LABEL: Record<Turn, string> = {
  none: "전달 전",
  client: "업로드 대기",
  us: "수정 중",
  done: "업체 업로드",
};

const byEvent = (a: WorkEvent, b: WorkEvent) => a.date.localeCompare(b.date) || a.created.at.localeCompare(b.created.at);

/** 같은 영상(또는 시리즈)의 수정 요청·수정본에 차수를 붙입니다. 시리즈는 새 기획·초본을 보내면 다시 1차부터 */
export function labelSteps(events: WorkEvent[], today: ISODate): Step[] {
  let requests = 0;
  let revisions = 0;
  return [...events].sort(byEvent).map((event) => {
    let label = EVENT_LABEL[event.type];
    if (event.series && (event.type === "plan" || event.type === "draft")) requests = revisions = 0;
    if (event.type === "request" && ++requests > 1) label = `수정 요청 ${requests}차`;
    if (event.type === "revision") label = `수정본 ${++revisions}차`;
    return { event, label, future: event.date > today };
  });
}

/** 시리즈에 적은 기록에서, 수정 요청을 받고 아직 수정본을 보내지 않은 시리즈 */
export function seriesToFix(events: WorkEvent[], clientId: string, today: ISODate): { series: string; since: ISODate }[] {
  const last = new Map<string, WorkEvent>();
  for (const e of events.filter((e) => e.clientId === clientId && e.series && !e.videoId && e.type !== "etc" && e.date <= today).sort(byEvent)) last.set(e.series!, e);
  return [...last.values()].filter((e) => e.type === "request").map((e) => ({ series: e.series!, since: e.date }));
}

/** 그 한 달의 기획을 시리즈로 보냈는지. 기획은 달이 시작하기 며칠 전에 보내기도 한다 */
export const seriesPlanned = (events: WorkEvent[], clientId: string, period: Period): boolean =>
  events.some((e) => e.clientId === clientId && e.type === "plan" && !!e.series && e.date >= addDays(period.from, -10) && e.date <= period.to);

export function trackOf(video: Video, events: WorkEvent[], today: ISODate): Track {
  const steps = labelSteps(
    events.filter((e) => e.videoId === video.id),
    today,
  );
  const last = steps.filter((s) => !s.future && s.event.type !== "etc").at(-1)?.event;
  // 업로드는 올라간 것을 보고 체크해야 끝난다. (예전 '업체 업로드' 기록이 있으면 그것도 끝난 것으로)
  const legacy = steps.some((s) => !s.future && s.event.type === "approve");
  const turn: Turn = video.uploaded || legacy ? "done" : !last ? "none" : last.type === "request" ? "us" : "client";
  const since = video.uploaded?.date ?? last?.date;
  return {
    video,
    steps,
    turn,
    since,
    days: since ? diffDays(since, today) : 0,
    overdue: turn !== "done" && !!video.upload && video.upload < today,
  };
}

/** 수정 요청 받은 것 → 전달 전 → 업로드 대기 → 업체 업로드 */
const TURN_ORDER: Turn[] = ["us", "none", "client", "done"];
export const byTurn = (a: Track, b: Track) =>
  TURN_ORDER.indexOf(a.turn) - TURN_ORDER.indexOf(b.turn) || a.video.created.at.localeCompare(b.video.created.at);

/** 올릴 날 순서. 날짜가 없으면 뒤로 */
export const byUpload = (a: Track, b: Track) =>
  (a.video.upload ?? "9999").localeCompare(b.video.upload ?? "9999") || a.video.created.at.localeCompare(b.video.created.at);

/* ── 업체 업로드 요일 (바비온: 화 · 목, 2026-12-27) ── */

/** 0 = 월 … 6 = 일 */
export const UPLOAD_DAYS = [1, 3];

/** after 와 같거나 뒤인 첫 업로드 요일 */
export function nextUploadDay(after: ISODate, days = UPLOAD_DAYS): ISODate {
  let d = after;
  while (!days.includes(weekday(d))) d = addDays(d, 1);
  return d;
}

/** 첫 날부터 n편을 업로드 요일마다 한 편씩. 첫 날은 고른 날 그대로 */
export function uploadDates(first: ISODate, n: number, days = UPLOAD_DAYS): ISODate[] {
  const out: ISODate[] = [];
  for (let d = first; out.length < n; d = nextUploadDay(addDays(d, 1), days)) out.push(d);
  return out;
}

/* ── 릴스 시리즈 (뷰클린) ── */

/** 시리즈 · 회차. 예전 게시물은 제목("빨지마라며느리야 3화")에서 읽는다 */
export function seriesOf(post: Pick<Post, "type" | "title" | "series" | "ep" | "total">): { series: string; ep?: number; total?: number } | undefined {
  if (post.type !== "reel") return;
  if (post.series) return { series: post.series, ep: post.ep, total: post.total };
  const m = /^(.+?)\s*(\d+)\s*화$/.exec(post.title.trim());
  return m ? { series: m[1].trim(), ep: Number(m[2]) } : { series: post.title.trim() };
}

export const seriesTitle = (series: string, ep?: number) => (ep ? `${series} ${ep}화` : series);

export interface SeriesView {
  series: string;
  total?: number;
  /** 올린 회차 · 예정 회차 (회차 순) */
  done: number[];
  planned: number[];
  last: ISODate;
}

/** 업체의 릴스 시리즈들. 최근에 올린 시리즈부터 */
export function seriesList(posts: Post[], clientId: string): SeriesView[] {
  const map = new Map<string, SeriesView>();
  for (const p of posts.filter((p) => p.clientId === clientId)) {
    const s = seriesOf(p);
    if (!s) continue;
    const row = map.get(s.series) ?? { series: s.series, done: [], planned: [], last: p.date };
    if (s.total) row.total = s.total;
    if (s.ep) (p.url ? row.done : row.planned).push(s.ep);
    if (p.date > row.last) row.last = p.date;
    map.set(s.series, row);
  }
  for (const r of map.values()) {
    r.done.sort((a, b) => a - b);
    r.planned.sort((a, b) => a - b);
  }
  return [...map.values()].sort((a, b) => b.last.localeCompare(a.last));
}
