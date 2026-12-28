// ============================================================
//  AI STUDIO 홈 — 두 업무 사이트의 자료를 류다혜 업무 일정으로 바꾸는 규칙
// ------------------------------------------------------------
//  생일이벤트 업무 관리(분홍) · GL AI STUDIO 업체 관리(파랑)를 읽기만 한다 — 저장하지 않는다.
//  생일이벤트는 기획 마감과 행사 하루 전 '디피&포장'만 일정으로 만든다 (행사 자체는 띄우지 않음, 2026-12-26).
//  날짜 · 완료 표시는 원래 사이트에서 고친다. (예전 독립 사이트 neander-ai-studio 의 src/lib/work.ts)
// ============================================================

import { addDays, addMonths, diffDays, fmtMDW, fmtRange, monthNum, monthOf } from "./gl/dates";
import { counts, cycleDueIn, labelSteps, periodMonthOf, periodOf, POST_LABEL, postState, seriesPlanned, seriesToFix, STATUS_LABEL, statusOf, trackOf } from "./gl/derive";
import type { ISODate, State } from "./gl/types";
import { BIRTHDAY_SITE, GL_SITE } from "./sites";

/** 어느 사이트에서 온 일정인지. 화면의 색(분홍 · 파랑)도 이것으로 정해집니다. */
export type Source = "birthday" | "gl";

/**
 * todo : 해야 할 일
 * late : 기한이 지났는데 끝났다는 표시가 없음
 * done : 끝난 일
 * info : 다른 사람이 맡은 일. 달력에는 보이지만 할 일 목록에는 넣지 않음
 */
export type ItemState = "todo" | "late" | "done" | "info";

export interface Item {
  id: string;
  source: Source;
  label: string; // "기획 마감"
  title: string; // "NCT 도영"
  date: ISODate;
  end?: ISODate; // 여러 날 이어지는 행사
  state: ItemState;
  facts: [name: string, value: string][];
  note?: string;
  href: string;
}

/** 날짜가 없는 알림 */
export interface Notice {
  id: string;
  source: Source;
  text: string;
  why: string;
  href: string;
}

/** 생일이벤트 사이트(worktoolbd)의 이벤트 한 건 */
export interface BirthdayEvent {
  id: string;
  title: string;
  round: string; // "1-3" (1월 3차)
  location: string;
  start: ISODate | null;
  end: ISODate | null;
  planning: ISODate | null;
  design: ISODate | null;
  upload: ISODate | null;
  notes: string;
  completed: boolean; // 그 사이트의 '완료' = 기획을 끝냈다는 뜻으로 쓰이고 있음
}

export interface Work {
  today: ISODate;
  me: string;
  items: Item[];
  notices: Notice[];
  /** 불러오지 못한 일정이 있으면 그 안내 */
  failed: { birthday?: string };
}

/** 특이사항에 "선화가 할 예정"처럼 적힌 일은 그 사람 몫입니다. */
export const ownerIn = (notes: string): string | undefined => /([가-힣]{2,4}?)(?:이가|이|가) 할 예정/.exec(notes)?.[1];

export function birthdayWork(events: BirthdayEvent[], today: ISODate): { items: Item[]; notices: Notice[] } {
  const items: Item[] = [];
  const notices: Notice[] = [];
  for (const e of events) {
    // 이벤트를 만든 날이 행사 날짜로 그대로 남아 있는 경우: 기획 마감이 행사보다 늦을 수는 없습니다.
    const dated = !!e.start && !(e.planning && e.planning > e.start);
    const start = dated ? e.start! : undefined;
    const end = start && e.end && e.end >= start ? e.end : start;
    const over = !!end && end < today;
    const owner = ownerIn(e.notes);
    const others = !!owner && !owner.endsWith("다혜");

    const facts: Item["facts"] = [];
    if (e.round) facts.push(["차수", e.round]);
    if (e.location) facts.push(["장소", e.location]);
    facts.push(["행사", start ? (start === end ? fmtMDW(start) : fmtRange(start, end!)) : "날짜 미정"]);
    if (e.planning) facts.push(["기획 마감", fmtMDW(e.planning) + (e.completed ? " · 완료" : "")]);
    if (e.design) facts.push(["디자인 마감", fmtMDW(e.design)]);
    if (e.upload) facts.push(["업로드", fmtMDW(e.upload)]);
    if (others) facts.push(["담당", owner!]);

    // 달력 · 할 일에는 다혜가 할 두 가지만 — 기획 마감, 행사 하루 전 디피&포장.
    // 행사 날짜 · 디자인 마감 · 업로드는 눌렀을 때 보이는 내용(facts)에만 남긴다.
    const base = { source: "birthday" as const, title: e.title, facts, note: e.notes.trim() || undefined, href: BIRTHDAY_SITE };
    if (e.planning) {
      const state = e.completed || over ? "done" : others ? "info" : e.planning < today ? "late" : "todo";
      items.push({ ...base, id: `b-${e.id}-plan`, label: "기획 마감", date: e.planning, state });
    }
    if (start) {
      // 끝났다는 표시를 하는 곳이 없어서, 그날이 지나면 끝난 것으로 본다
      const dp = addDays(start, -1);
      items.push({ ...base, id: `b-${e.id}-dp`, label: "디피&포장", date: dp, state: dp < today ? "done" : others ? "info" : "todo" });
    } else if (!e.completed) {
      notices.push({
        id: `b-${e.id}-undated`,
        source: "birthday",
        text: `${e.title} 행사 날짜 확인`,
        why: e.start ? `${fmtMDW(e.start)}로 되어 있어 기획 마감보다 빠릅니다` : "행사 날짜가 비어 있습니다",
        href: BIRTHDAY_SITE,
      });
    }
  }
  return { items, notices };
}

/** 다음 달(10일 기준) 일정이 비어 있으면 그달 마지막 날(9일) 며칠 전부터 알릴지 */
const PLAN_AHEAD = 10;

export function glWork(s: Pick<State, "clients" | "posts" | "videos" | "events" | "reports">, today: ISODate): { items: Item[]; notices: Notice[] } {
  const items: Item[] = [];
  const notices: Notice[] = [];
  const thisMonth = monthOf(today);
  for (const c of s.clients.filter((c) => !c.archived)) {
    // 업체 관리 사이트의 한 달 = 10일 ~ 다음 달 9일 (?m= 은 시작하는 달)
    const link = (d: ISODate, tab = "") => `${GL_SITE}/c/${c.id}?m=${periodMonthOf(c, d)}${tab && `&tab=${tab}`}`;
    const base = { source: "gl" as const };

    for (const p of s.posts.filter((p) => p.clientId === c.id)) {
      const state = postState(p, today);
      const facts: Item["facts"] = [["업체", c.name]];
      if (p.type !== "etc") facts.push(["상태", STATUS_LABEL[statusOf(p)]]);
      if (p.sub) facts.push(["내용", p.sub]);
      if (p.assignee) facts.push(["담당", p.assignee]);
      if (state === "late") facts.push(["확인", "날짜가 지났는데 업로드완료 표시가 없습니다"]);
      items.push({
        ...base,
        id: `g-post-${p.id}`,
        label: `${c.name} ${p.type === "etc" ? "일정" : POST_LABEL[p.type]}`,
        title: p.title,
        date: p.date,
        state: state === "done" ? "done" : state === "planned" ? "todo" : "late",
        facts,
        note: p.memo,
        href: link(p.date),
      });
    }

    if (c.reportDay) {
      for (let m = monthOf(c.startDate); m <= addMonths(thisMonth, 6); m = addMonths(m, 1)) {
        const cycle = cycleDueIn(c, m);
        if (!cycle) continue;
        const sent = s.reports.find((r) => r.clientId === c.id && r.due === cycle.due)?.sent;
        items.push({
          ...base,
          id: `g-report-${c.id}-${cycle.due}`,
          label: `${c.name} 보고서`,
          title: `${monthNum(periodMonthOf(c, cycle.from))}월 보고서 송부`, // 1.9 송부 = 12.10 – 1.9분 = 12월
          date: cycle.due,
          state: sent ? "done" : cycle.due < today ? "late" : "todo",
          facts: [["업체", c.name], ["다루는 기간", fmtRange(cycle.from, cycle.to)], ["보냄", sent ? `${fmtMDW(sent.date)} · ${sent.by}` : "아직"]],
          href: `${GL_SITE}/c/${c.id}?tab=reports`,
        });
      }
    }

    const events = s.events.filter((e) => e.clientId === c.id);
    const videos = s.videos.filter((v) => v.clientId === c.id);
    // 한 달 치 기획은 한 번에 보내므로 같은 날 기획 전달은 한 줄로 묶는다
    const plans = new Map<ISODate, string[]>();
    for (const e of events.filter((e) => e.type === "plan")) plans.set(e.date, [...(plans.get(e.date) ?? []), videos.find((v) => v.id === e.videoId)?.title ?? e.series ?? ""]);
    for (const [d, titles] of plans) {
      items.push({
        ...base,
        id: `g-plan-${c.id}-${d}`,
        label: `${c.name} 기획 전달`,
        // 시리즈로 적은 기획은 시리즈 이름, 한 달 치 영상을 보낸 기획은 편수
        title: events.some((e) => e.type === "plan" && e.date === d && !e.series) ? `${titles.length}편` : titles.join(" · "),
        date: d,
        state: d < today ? "done" : "todo",
        facts: [["업체", c.name], ["영상", titles.filter(Boolean).join(", ")]],
        href: link(d),
      });
    }
    // 차수(수정본 2차)는 영상마다, 시리즈에 적은 기록은 시리즈마다 센다
    const groups = new Map<string, typeof events>();
    for (const e of events) {
      const key = e.videoId ?? (e.series ? `series:${e.series}` : e.id);
      groups.set(key, [...(groups.get(key) ?? []), e]);
    }
    for (const group of groups.values()) {
      for (const { event: e, label } of labelSteps(group, today)) {
        if (e.type === "plan") continue;
        const video = videos.find((v) => v.id === e.videoId)?.title ?? e.series;
        items.push({
          ...base,
          id: `g-event-${e.id}`,
          label: `${c.name} ${label}`,
          title: video ?? e.text ?? label,
          date: e.date,
          state: e.date < today ? "done" : "todo",
          facts: [["업체", c.name]],
          note: video ? e.text : undefined,
          href: link(e.date),
        });
      }
    }
    // 업체가 화 · 목에 올리는 날. 올라간 것을 보고 업체 관리 사이트에서 체크해야 끝난다
    for (const v of videos.filter((v) => v.upload)) {
      const up = v.upload!;
      items.push({
        ...base,
        id: `g-upload-${v.id}`,
        label: `${c.name} 업체 업로드`,
        title: v.title,
        date: up,
        state: v.uploaded ? "done" : up < today ? "late" : up === today ? "todo" : "info",
        facts: [["업체", c.name], ["올라갔는지", v.uploaded ? `${fmtMDW(v.uploaded.date)} 확인 · ${v.uploaded.by}` : up <= today ? "확인 필요 — 업체 관리 사이트에서 체크" : "아직 (업체가 올림)"]],
        href: link(up),
      });
    }
    for (const v of videos) {
      const t = trackOf(v, events, today);
      if (t.turn === "us") notices.push({ id: `g-fix-${v.id}`, source: "gl", text: `${c.name} ‘${v.title}’ 수정`, why: `${fmtMDW(t.since!)}에 수정 요청을 받았습니다`, href: link(today) });
    }

    for (const f of seriesToFix(events, c.id, today)) {
      notices.push({ id: `g-fix-${c.id}-${f.series}`, source: "gl", text: `${c.name} ‘${f.series}’ 수정`, why: `${fmtMDW(f.since)}에 수정 요청을 받았습니다`, href: link(today) });
    }

    const nowPeriod = periodMonthOf(c, today);
    const next = addMonths(nowPeriod, 1);
    for (const m of diffDays(today, periodOf(c, nowPeriod).to) < PLAN_AHEAD ? [nowPeriod, next] : [nowPeriod]) {
      const { from, to } = periodOf(c, m);
      const have =
        c.kind === "channel"
          ? s.posts.filter((p) => p.clientId === c.id && counts(p) && p.date >= from && p.date <= to).length
          : videos.filter((v) => v.month === m).length;
      if (have < c.quota && !(c.kind === "delivery" && seriesPlanned(events, c.id, periodOf(c, m)))) {
        notices.push({
          id: `g-gap-${c.id}-${m}`,
          source: "gl",
          text: `${c.name} ${monthNum(m)}월 ${c.kind === "channel" ? "업로드 일정" : "기획"} ${c.quota - have}편 비어 있음`,
          why: `월 ${c.quota}편 중 ${have}편 등록`,
          href: link(from),
        });
      }
    }
  }
  return { items, notices };
}

export const byDate = (a: Item, b: Item) => a.date.localeCompare(b.date) || a.source.localeCompare(b.source) || a.title.localeCompare(b.title, "ko");

export interface Agenda {
  title: string;
  late?: boolean;
  items: Item[];
}

/** 할 일 목록은 두 달 앞까지만. 달력에서는 더 뒤도 볼 수 있습니다. */
const AHEAD = 60;

/** 할 일 목록: 기한 지남 → 이번 주 → 다음 주 → 그 뒤. 한 주는 월요일에 시작합니다. */
export function agendaOf(items: Item[], today: ISODate, sunday: ISODate): Agenda[] {
  const open = items.filter((i) => i.state === "todo" && i.date <= addDays(today, AHEAD)).sort(byDate);
  const nextSunday = addDays(sunday, 7);
  return [
    { title: "기한 지남", late: true, items: items.filter((i) => i.state === "late").sort(byDate) },
    { title: "이번 주", items: open.filter((i) => i.date >= today && i.date <= sunday) },
    { title: "다음 주", items: open.filter((i) => i.date > sunday && i.date <= nextSunday) },
    { title: "그 뒤", items: open.filter((i) => i.date > nextSunday) },
  ].filter((g) => g.items.length);
}
