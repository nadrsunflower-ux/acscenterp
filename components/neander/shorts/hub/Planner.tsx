"use client";

// ============================================================
//  류다혜 업무 관리 — 한 달 달력 · 기한별 할 일 · 확인할 것
// ------------------------------------------------------------
//  ?m=2027-01 로 다른 달을 연다. 보는 일정(전체 · 생일이벤트 · GL)은 화면에서만 거른다.
//  날짜 · 완료 표시는 각 사이트에서 고친다 — 여기는 읽기만.
// ============================================================

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowUpRight, ChevronLeft, ChevronRight } from "lucide-react";
import { addDays, addMonths, firstDay, fmtDday, fmtMD, fmtMonth, isMonth, lastDay, monthOf, weekday } from "@/lib/neander/shorts/hub/gl/dates";
import { BIRTHDAY_SITE, GL_SITE } from "@/lib/neander/shorts/hub/sites";
import { agendaOf, type Item, type Source } from "@/lib/neander/shorts/hub/work";
import { Calendar } from "./Calendar";
import { Gate, GlAccount } from "./Gate";
import { useWork } from "./WorkProvider";

const ONLY: [Source | "all", string][] = [
  ["all", "전체"],
  ["birthday", "생일이벤트"],
  ["gl", "GL AI STUDIO"],
];
/** '그 뒤' 목록에서 처음에 보여 줄 개수 */
const LATER = 6;

function Jumps() {
  return (
    <>
      <a className="jump s-birthday" href={BIRTHDAY_SITE} target="_blank" rel="noopener">
        <i />
        생일이벤트
        <ArrowUpRight size={15} aria-hidden="true" />
      </a>
      <a className="jump s-gl" href={GL_SITE} target="_blank" rel="noopener">
        <i />
        GL 업체 관리
        <ArrowUpRight size={15} aria-hidden="true" />
      </a>
    </>
  );
}

export function Planner() {
  const { work } = useWork();
  const asked = useSearchParams().get("m");
  // 달력과 옆 할 일 목록을 따로 거른다
  const [only, setOnly] = useState<Source | "all">("all");
  const [side, setSide] = useState<Source | "all">("all");
  const [more, setMore] = useState(false);

  if (!work) {
    return (
      <div className="nas">
        <div className="sec">
          <h1>류다혜 업무 관리</h1>
          <div className="sec-end">
            <Jumps />
          </div>
        </div>
        <Gate />
      </div>
    );
  }

  const { today } = work;
  const now = monthOf(today);
  const month = isMonth(asked) ? asked : now;
  const go = (m: string) => window.history.replaceState(null, "", m === now ? location.pathname : `?m=${m}`);
  const by = (pick: Source | "all") => <T extends { source: Source }>(list: T[]) => list.filter((i) => pick === "all" || i.source === pick);
  const items = by(only)(work.items);
  const sunday = addDays(today, 6 - weekday(today));
  const agendaFor = (pick: Source | "all") => agendaOf(by(pick)(work.items), today, sunday);
  const agenda = agendaFor(side);
  const notices = by(side)(work.notices);
  const countOf = (pick: Source | "all") => agendaFor(pick).reduce((n, g) => n + g.items.length, 0) + by(pick)(work.notices).length;

  return (
    <div className="nas">
      <div className="sec">
        <h1>류다혜 업무 관리</h1>
        <div className="sec-end">
          <Jumps />
          <GlAccount />
        </div>
      </div>
      {work.failed.birthday && <p className="warn">{work.failed.birthday}</p>}
      <div className="plan">
        <section aria-label="달력">
          <div className="month">
            <button onClick={() => go(addMonths(month, -1))} aria-label="이전 달">
              <ChevronLeft size={22} />
            </button>
            <h2 aria-live="polite">{fmtMonth(month)}</h2>
            <button onClick={() => go(addMonths(month, 1))} aria-label="다음 달">
              <ChevronRight size={22} />
            </button>
            {month !== now && (
              <button className="btn line" onClick={() => go(now)}>
                이번 달
              </button>
            )}
            <fieldset className="only">
              <legend className="sr">달력에 보는 일정</legend>
              {ONLY.map(([v, text]) => (
                <label key={v} className={v === "all" ? undefined : `s-${v}`}>
                  <input type="radio" name="only" checked={only === v} onChange={() => setOnly(v)} />
                  <span>
                    {v !== "all" && <i />}
                    {text}
                  </span>
                </label>
              ))}
            </fieldset>
          </div>
          <Calendar from={firstDay(month)} to={lastDay(month)} today={today} items={items} />
          <p className="foot">날짜와 완료 표시는 각 사이트에서 고치면 여기에도 바뀝니다.</p>
        </section>
        <aside aria-label="할 일">
          <div className="side-tabs" role="tablist" aria-label="보는 할 일">
            {ONLY.map(([v, text]) => (
              <button
                key={v}
                role="tab"
                aria-selected={side === v}
                className={v === "all" ? undefined : `s-${v}`}
                onClick={() => {
                  setSide(v);
                  setMore(false);
                }}
              >
                {v !== "all" && <i />}
                {text}
                <span>{countOf(v)}</span>
              </button>
            ))}
          </div>
          {agenda.map((g) => {
            const cut = g.title === "그 뒤" && !more ? LATER : Infinity;
            return (
              <section key={g.title} className={g.late ? "late" : undefined}>
                <h3>
                  {g.title} <span>{g.items.length}</span>
                </h3>
                <ul>
                  {g.items.slice(0, cut).map((it) => (
                    <Row key={it.id} it={it} today={today} />
                  ))}
                </ul>
                {g.items.length > cut && (
                  <button className="btn line" onClick={() => setMore(true)}>
                    {g.items.length - cut}건 더 보기
                  </button>
                )}
              </section>
            );
          })}
          {!agenda.length && <p className="none">{side === "all" ? "기한이 잡힌 일이 없습니다." : `${ONLY.find(([v]) => v === side)?.[1]} 할 일이 없습니다.`}</p>}
          {notices.length > 0 && (
            <section>
              <h3>
                확인할 것 <span>{notices.length}</span>
              </h3>
              <ul>
                {notices.map((n) => (
                  <li key={n.id}>
                    <a className={`row s-${n.source}`} href={n.href} target="_blank" rel="noopener">
                      <i />
                      <span>
                        <b>{n.text}</b>
                        <small>{n.why}</small>
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}

function Row({ it, today }: { it: Item; today: string }) {
  const { open } = useWork();
  return (
    <li>
      <button className={`row s-${it.source}`} onClick={() => open(it)}>
        <i />
        <span>
          <b>{it.title}</b>
          <small>
            {it.label} · {fmtMD(it.date)}
          </small>
        </span>
        <em>{fmtDday(today, it.date)}</em>
      </button>
    </li>
  );
}
