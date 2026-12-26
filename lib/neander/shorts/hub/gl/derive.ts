// GL AI STUDIO 업체 관리 사이트(gl-studio-admin · 원본 alstudio/gl-studio-web/src/lib/derive.ts)의 사본 — AI STUDIO 홈이
// 그쪽 /api/state 를 같은 규칙으로 읽으려고 그대로 가져왔다. 그쪽 계산 · 자료 모양이 바뀌면 여기도 같이 맞춘다.

import { addDays, addMonths, dayInMonth, diffDays, inRange, monthOf } from "./dates";
import type { Client, EventType, ISODate, Month, Post, PostType, PostView, Report, Snap, Video, WorkEvent } from "./types";

export const POST_LABEL: Record<PostType, string> = {
  reel: "릴스",
  carousel: "캐러셀",
  image: "이미지",
  etc: "기타",
};

export const EVENT_LABEL: Record<EventType, string> = {
  draft: "초본 전달",
  request: "수정 요청",
  revision: "수정본 전달",
  approve: "업체 업로드",
  etc: "기타",
};

export const fmtNum = (n: number) => n.toLocaleString("ko-KR");

/* ── 한 달 = 10일 ~ 다음 달 9일 ─────────────────────────────
 * 뷰클린 · 바비온 모두 매달 10일을 기준으로 본다(2026-12-26). 이름은 시작하는 달: 12.10 – 1.9 = 12월.
 * 관리를 시작한 달은 시작일부터(뷰클린 11.4 – 12.9 = 11월). 그래서 뷰클린 보고 기간과 한 달이 늘 같다. */

export const MONTH_START = 10;

export interface Period {
  month: Month;
  from: ISODate;
  to: ISODate;
}

/** 관리를 시작한 달 = 첫 한 달 */
export const firstPeriod = (client: Pick<Client, "startDate">): Month => monthOf(client.startDate);

export function periodOf(client: Pick<Client, "startDate">, month: Month): Period {
  const from = month === firstPeriod(client) ? client.startDate : dayInMonth(month, MONTH_START);
  return { month, from, to: addDays(dayInMonth(addMonths(month, 1), MONTH_START), -1) };
}

/** 그날이 든 한 달(12.9 → 11월, 12.10 → 12월). 관리를 시작하기 전 날짜는 첫 달로 */
export function periodMonthOf(client: Pick<Client, "startDate">, d: ISODate): Month {
  const m = Number(d.slice(8)) >= MONTH_START ? monthOf(d) : addMonths(monthOf(d), -1);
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
  return cycleDueIn(client, addMonths(month, 1)) ?? cycleDueIn(client, addMonths(monthOf(client.startDate), 1));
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

/** done: 올림 · planned: 예정 · nolink: 날짜가 지났는데 링크가 없음 */
export type PostState = "done" | "planned" | "nolink";

export function postState(post: Post, today: ISODate): PostState {
  if (post.url) return "done";
  if (post.type === "etc") return post.date <= today ? "done" : "planned";
  return post.date >= today ? "planned" : "nolink";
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
}

export const TURN_LABEL: Record<Turn, string> = {
  none: "전달 전",
  client: "업체 확인 중",
  us: "수정 중",
  done: "확정",
};

const byEvent = (a: WorkEvent, b: WorkEvent) => a.date.localeCompare(b.date) || a.created.at.localeCompare(b.created.at);

/** 같은 영상의 수정 요청·수정본에 차수를 붙입니다. */
export function labelSteps(events: WorkEvent[], today: ISODate): Step[] {
  let requests = 0;
  let revisions = 0;
  return [...events].sort(byEvent).map((event) => {
    let label = EVENT_LABEL[event.type];
    if (event.type === "request" && ++requests > 1) label = `수정 요청 ${requests}차`;
    if (event.type === "revision") label = `수정본 ${++revisions}차`;
    return { event, label, future: event.date > today };
  });
}

export function trackOf(video: Video, events: WorkEvent[], today: ISODate): Track {
  const steps = labelSteps(
    events.filter((e) => e.videoId === video.id),
    today,
  );
  const last = steps.filter((s) => !s.future && s.event.type !== "etc").at(-1)?.event;
  const turn: Turn = !last ? "none" : last.type === "approve" ? "done" : last.type === "request" ? "us" : "client";
  return { video, steps, turn, since: last?.date, days: last ? diffDays(last.date, today) : 0 };
}

/** 수정 요청 받은 것 → 전달 전 → 업체 확인 중 → 확정 */
const TURN_ORDER: Turn[] = ["us", "none", "client", "done"];
export const byTurn = (a: Track, b: Track) =>
  TURN_ORDER.indexOf(a.turn) - TURN_ORDER.indexOf(b.turn) || a.video.created.at.localeCompare(b.video.created.at);
