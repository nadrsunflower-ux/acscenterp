"use client";

// ============================================================
//  AI STUDIO 홈 — 업무 폴더(두 업무 사이트 · 업체별 화면 바로가기) + 류다혜의 이번 주 · 다음 주 일정
// ------------------------------------------------------------
//  폴더에는 그 업무에서 다음에 챙길 일이 꽂혀 있다 (기한 지남이 먼저).
//  일정은 업체 관리 사이트에 로그인해야 보인다 — 폴더는 로그인 없이도 열린다.
// ============================================================

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { addDays, fmtRange, weekday } from "@/lib/neander/shorts/hub/gl/dates";
import { BABION_PAGE, BEAUCLEAN_PAGE, BIRTHDAY_SITE, GL_SITE } from "@/lib/neander/shorts/hub/sites";
import type { Item } from "@/lib/neander/shorts/hub/work";
import { Calendar } from "./Calendar";
import { CakeSticker, ClapperSticker, Folder, type FolderProps } from "./Folder";
import { Gate, GlAccount } from "./Gate";
import { useWork } from "./WorkProvider";
import post1 from "./folder/post-1.jpg";
import post2 from "./folder/post-2.jpg";
import reel1 from "./folder/reel-1.jpg";
import reel3 from "./folder/reel-3.jpg";
import rabbit from "./folder/sticker-rabbit.png";
import spirit from "./folder/sticker-spirit.png";

const cut = (src: string) => (
  // eslint-disable-next-line @next/next/no-img-element
  <img src={src} alt="" />
);

const FOLDERS: (Pick<FolderProps, "tone" | "href" | "name" | "sub" | "photos" | "sticker" | "tucked"> & { mine: (i: Item) => boolean })[] = [
  { tone: "pink", href: BIRTHDAY_SITE, name: "생일이벤트 업무 관리", sub: "기획 마감 · 디피&포장", sticker: <CakeSticker />, mine: (i) => i.source === "birthday" },
  { tone: "blue", href: GL_SITE, name: "GL AI STUDIO 업체 관리", sub: "업로드 · 보고서 · 영상 전달", photos: [post1, undefined, post2], sticker: cut(rabbit.src), tucked: true, mine: (i) => i.source === "gl" },
  { tone: "green", href: BEAUCLEAN_PAGE, name: "뷰클린", sub: "업로드 캘린더 · 월간 보고서", photos: [reel1, reel3, post2], sticker: cut(spirit.src), tucked: true, mine: (i) => i.href.startsWith(BEAUCLEAN_PAGE) },
  { tone: "orange", href: BABION_PAGE, name: "바비온", sub: "기획 전달 · 업체 업로드", sticker: <ClapperSticker />, mine: (i) => i.href.startsWith(BABION_PAGE) },
];

export function HubHome() {
  const { status, work } = useWork();
  const from = work && addDays(work.today, -weekday(work.today));
  const to = from && addDays(from, 13);
  return (
    <div className="nas desk">
      <section>
        <div className="desk-head">
          <h1>업무 폴더</h1>
          <p>폴더 {FOLDERS.length}개</p>
        </div>
        <div className="folders">
          {FOLDERS.map(({ mine, ...f }) => (
            <Folder key={f.href} {...f} items={work?.items.filter(mine)} today={work?.today} until={to} />
          ))}
        </div>
      </section>
      <section className="body">
        <div className="sec">
          <h2>류다혜 업무 관리</h2>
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
