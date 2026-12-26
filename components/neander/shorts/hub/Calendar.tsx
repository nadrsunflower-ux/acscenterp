"use client";

import { Check } from "lucide-react";
import { dayNum, diffDays, fmtMDW, monthNum, WEEKDAYS, weeksOf } from "@/lib/neander/shorts/hub/gl/dates";
import type { ISODate } from "@/lib/neander/shorts/hub/gl/types";
import type { Item } from "@/lib/neander/shorts/hub/work";
import { useWork } from "./WorkProvider";

const STATE_LABEL = { todo: "", late: "기한 지남", done: "끝남", info: "" } as const;

const speak = (it: Item) => [fmtMDW(it.date), it.label, it.title, STATE_LABEL[it.state]].filter(Boolean).join(", ");

/** 월요일에 시작하는 달력. 여러 날 이어지는 행사는 날짜 아래에 띠로, 나머지는 그날 칸에 보여 준다. */
export function Calendar({ from, to, today, items }: { from: ISODate; to: ISODate; today: ISODate; items: Item[] }) {
  const { open } = useWork();
  return (
    <div className="cal">
      <div className="cal-head" aria-hidden="true">
        {WEEKDAYS.map((d) => (
          <span key={d}>{d}</span>
        ))}
      </div>
      {weeksOf(from, to).map((week, w) => {
        const [mon, sun] = [week[0].date, week[6].date];
        // 겹치는 행사는 아래 줄로 내린다
        const lanes: ISODate[] = [];
        const bands = items
          .filter((i) => i.end && i.date <= sun && i.end >= mon)
          .map((it) => {
            const a = it.date < mon ? mon : it.date;
            const b = it.end! > sun ? sun : it.end!;
            let lane = lanes.findIndex((last) => last < a);
            if (lane < 0) lane = lanes.length;
            lanes[lane] = b;
            return { it, lane, col: diffDays(mon, a) + 1, span: diffDays(a, b) + 1, cutL: it.date < mon, cutR: it.end! > sun };
          });
        const n = lanes.length;
        return (
          <div className="week" key={mon} style={{ gridTemplateRows: `auto ${n ? `repeat(${n}, auto) ` : ""}1fr` }}>
            {week.map(({ date, inRange }, i) => (
              <div key={date} className={`cell${inRange ? "" : " out"}${date === today ? " today" : ""}${i === 6 ? " sun" : ""}`} style={{ gridColumn: i + 1, gridRow: "1 / -1" }}>
                <time dateTime={date}>
                  {(w === 0 && i === 0) || dayNum(date) === 1 ? `${monthNum(date)}/` : ""}
                  {dayNum(date)}
                </time>
              </div>
            ))}
            {bands.map(({ it, lane, col, span, cutL, cutR }) => (
              <button
                key={it.id}
                className={`band s-${it.source} is-${it.state}${cutL ? " cut-l" : ""}${cutR ? " cut-r" : ""}`}
                style={{ gridColumn: `${col} / span ${span}`, gridRow: lane + 2 }}
                onClick={() => open(it)}
                aria-label={speak(it)}
              >
                <small>{it.label}</small> <b>{it.title}</b>
              </button>
            ))}
            {week.map(({ date }, i) => {
              const list = items.filter((it) => !it.end && it.date === date);
              return (
                list.length > 0 && (
                  <div key={date} className="chips" style={{ gridColumn: i + 1, gridRow: n + 2 }}>
                    {list.map((it) => (
                      <button key={it.id} className={`chip s-${it.source} is-${it.state}`} onClick={() => open(it)} aria-label={speak(it)}>
                        <small>
                          {it.state === "done" && <Check size={12} strokeWidth={3} aria-hidden="true" />}
                          {it.label}
                        </small>
                        <b>{it.title}</b>
                      </button>
                    ))}
                  </div>
                )
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
