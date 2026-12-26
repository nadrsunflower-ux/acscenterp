"use client";

// ============================================================
//  AI STUDIO 홈 — 두 업무 사이트 바로가기 + 류다혜의 이번 주 · 다음 주 일정
// ------------------------------------------------------------
//  바로가기에는 그 사이트에서 가장 먼저 챙길 일 하나를 붙인다 (기한 지남이 먼저).
//  일정은 업체 관리 사이트에 로그인해야 보인다 — 바로가기는 로그인 없이도 쓴다.
// ============================================================

import Link from "next/link";
import { Archivo } from "next/font/google";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { addDays, fmtDday, fmtRange, weekday } from "@/lib/neander/shorts/hub/gl/dates";
import { BIRTHDAY_SITE, GL_SITE } from "@/lib/neander/shorts/hub/sites";
import type { Source, Work } from "@/lib/neander/shorts/hub/work";
import { Calendar } from "./Calendar";
import { Gate, GlAccount } from "./Gate";
import { useWork } from "./WorkProvider";

const wide = Archivo({ subsets: ["latin"], axes: ["wdth"], variable: "--font-wide", display: "swap" });

/** 그 사이트에서 가장 먼저 챙길 일 한 가지 */
function nextOf(work: Work | undefined, source: Source): { when: string; text: string; late: boolean } | undefined {
  if (!work) return;
  const mine = work.items.filter((i) => i.source === source);
  const it = mine.find((i) => i.state === "late") ?? mine.find((i) => i.state === "todo");
  return it && { when: fmtDday(work.today, it.date), text: `${it.label} · ${it.title}`, late: it.state === "late" };
}

function Door({ source, href, title, sub }: { source: Source; href: string; title: string; sub: string }) {
  const { work } = useWork();
  const next = nextOf(work, source);
  return (
    <a className={`door s-${source}`} href={href} target="_blank" rel="noopener">
      <span className="door-top">
        <span className="door-sub">{sub}</span>
        <ArrowUpRight size={30} strokeWidth={2.2} aria-hidden="true" />
      </span>
      <strong>{title}</strong>
      <span className="door-foot">
        {next ? (
          <>
            <b className={next.late ? "late" : undefined}>{next.when}</b>
            {next.text}
          </>
        ) : (
          href.replace("https://", "")
        )}
      </span>
    </a>
  );
}

export function HubHome() {
  const { status, work } = useWork();
  const from = work && addDays(work.today, -weekday(work.today));
  const to = from && addDays(from, 13);
  return (
    <div className={`nas ${wide.variable}`}>
      <section className="hero">
        <h1 className="big">
          NEANDER <span>AI STUDIO</span>
        </h1>
        <div className="doors">
          <Door source="birthday" href={BIRTHDAY_SITE} title="생일이벤트 업무 관리" sub="기획 · 디자인 마감" />
          <Door source="gl" href={GL_SITE} title="GL AI STUDIO 업체 관리" sub="업로드 · 보고서 · 영상 전달" />
        </div>
      </section>
      <section className="body">
        <div className="sec">
          <h2>류다혜 업무 캘린더</h2>
          {from && to && <p>이번 주와 다음 주 {fmtRange(from, to)}</p>}
          <div className="sec-end">
            <GlAccount />
            {status === "ready" && (
              <Link className="btn dark" href="/neander/shorts/dahye">
                한 달 보기
                <ArrowRight size={17} aria-hidden="true" />
              </Link>
            )}
          </div>
        </div>
        {work && from && to ? (
          <>
            {work.failed.birthday && <p className="warn">{work.failed.birthday}</p>}
            <Calendar from={from} to={to} today={work.today} items={work.items} />
          </>
        ) : (
          <Gate />
        )}
      </section>
    </div>
  );
}
