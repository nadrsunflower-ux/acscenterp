"use client";

// ============================================================
//  AI STUDIO 홈의 업무 폴더 — 종이가 꽂힌 폴더 하나가 업무 사이트(또는 업체 화면) 바로가기
// ------------------------------------------------------------
//  꽂힌 종이는 장식이 아니라 그 폴더에서 다음에 챙길 일이다(급한 것부터). 뷰클린은 실제로 올린 표지.
//  일정은 업체 관리에 로그인해야 보이므로, 로그인 전에는 빈 종이로 둔다 — 바로가기는 그대로 쓴다.
// ============================================================

import type { ReactNode } from "react";
import type { StaticImageData } from "next/image";
import { ArrowUpRight } from "lucide-react";
import { fmtDday } from "@/lib/neander/shorts/hub/gl/dates";
import type { ISODate } from "@/lib/neander/shorts/hub/gl/types";
import type { Item } from "@/lib/neander/shorts/hub/work";

/** 급한 것부터: 기한 지남 → 앞으로 할 일(날짜순) → 업체가 올릴 일 */
export function queueOf(items: Item[], today: ISODate): Item[] {
  const pick = (f: (i: Item) => boolean) => items.filter(f);
  return [...pick((i) => i.state === "late"), ...pick((i) => i.state === "todo"), ...pick((i) => i.state === "info" && i.date >= today)];
}

export interface FolderProps {
  tone: "pink" | "blue" | "green" | "orange";
  href: string;
  name: string;
  sub: string;
  /** 종이 세 장 가운데 사진으로 채울 자리 (빈 자리에는 다음 할 일) */
  photos?: (StaticImageData | undefined)[];
  /** 폴더에서 올라온 스티커. tucked = 아래쪽이 폴더 앞장에 가려짐 */
  sticker: ReactNode;
  tucked?: boolean;
  /** 이 폴더의 일정 (로그인 전이면 없음) */
  items?: Item[];
  today?: ISODate;
  /** 여기까지의 할 일을 센다 (아래 2주 달력의 마지막 날) */
  until?: ISODate;
}

export function Folder({ tone, href, name, sub, photos = [], sticker, tucked, items, today, until }: FolderProps) {
  const queue = items && today ? queueOf(items, today) : [];
  const next = queue.find((i) => i.state !== "info");
  const late = queue.filter((i) => i.state === "late").length;
  const soon = queue.filter((i) => i.state === "todo" && until && i.date <= until).length;
  const papers = [0, 1, 2].map((i) => ({ photo: photos[i], note: photos[i] ? undefined : queue[i - photos.slice(0, i).filter(Boolean).length] }));

  return (
    <a className={`folder f-${tone}`} href={href} target="_blank" rel="noopener">
      <span className="f-art" aria-hidden="true">
        <svg className="f-back" viewBox="0 0 221 196">
          <path d="M0 38a8 8 0 0 1 8-8h70c6 0 9 2 13 6l10 10c4 4 7 6 13 6h99a8 8 0 0 1 8 8v128H0z" />
        </svg>
        {papers.map(({ photo, note }, i) => (
          <span key={i} className={`f-paper p${i + 1}${photo ? " photo" : ""}`}>
            {photo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={photo.src} alt="" />
            ) : note && today ? (
              <>
                <b className={note.state === "late" ? "late" : undefined}>{fmtDday(today, note.date)}</b>
                {note.title}
              </>
            ) : null}
          </span>
        ))}
        <span className={`f-sticker${tucked ? " tucked" : ""}`}>{sticker}</span>
        <svg className="f-front" viewBox="0 0 221 196">
          <path d="M0 97a8 8 0 0 1 8-8h80c8 0 13-2 19-5l12-7c5-3 9-4 15-4h79a8 8 0 0 1 8 8v107a8 8 0 0 1-8 8H8a8 8 0 0 1-8-8z" />
        </svg>
      </span>
      <span className="f-label">
        <strong>{name}</strong>
        <span className="f-next">{next && today ? `${fmtDday(today, next.date)} · ${next.title}` : sub}</span>
        {items && (
          <span className="f-count">
            할 일 {late + soon}개{late > 0 && <em>기한 지남 {late}</em>}
          </span>
        )}
      </span>
      <span className="f-go" aria-hidden="true">
        <ArrowUpRight size={18} strokeWidth={2.2} />
      </span>
    </a>
  );
}

/* ── 직접 그린 스티커 ── */

export function CakeSticker() {
  return (
    <svg viewBox="0 0 120 124">
      <g stroke="#fff" strokeWidth="9" strokeLinejoin="round" fill="#fff">
        <path d="M57 14h6v26h-6zM60 3c5 6 6 9 6 12a6 6 0 0 1-12 0c0-3 1-6 6-12z" />
        <path d="M14 56c0-12 20-20 46-20s46 8 46 20v42c0 12-20 20-46 20s-46-8-46-20z" />
      </g>
      <path d="M14 58v40c0 12 20 20 46 20s46-8 46-20V58z" fill="#f7a8c4" />
      <path d="M14 78c0 12 20 20 46 20s46-8 46-20v8c0 12-20 20-46 20s-46-8-46-20z" fill="#fff3e4" />
      <path d="M92 71v41c9-4 14-9 14-14V58z" fill="#d9779c" opacity=".35" />
      <ellipse cx="60" cy="56" rx="46" ry="20" fill="#fffaf3" />
      <path d="M14 56c0 9 3 17 8 17s4-7 9-6 3 14 9 14 4-9 10-9 5 12 11 12 5-12 11-12 4 9 10 8 4-13 9-14 5 5 8 4 7-7 7-14c0 12-20 20-46 20S14 68 14 56z" fill="#fffaf3" />
      {[[30, 54], [44, 66], [76, 66], [90, 54], [76, 44], [44, 44]].map(([x, y]) => (
        <g key={`${x}-${y}`}>
          <circle cx={x} cy={y} r="5.5" fill="#e2325a" />
          <circle cx={x - 1.6} cy={y - 1.8} r="1.5" fill="#fff" opacity=".85" />
        </g>
      ))}
      <path d="M57 22h6v32c0 2-6 2-6 0z" fill="#7cc4ff" />
      <path d="M57 28l6-4v5l-6 4zM57 38l6-4v5l-6 4zM57 48l6-4v5l-6 4z" fill="#fff" />
      <path d="M60 5c5 6 6 9 6 12a6 6 0 0 1-12 0c0-3 1-6 6-12z" fill="#ffb21e" />
      <path d="M60 11c2 3 3 4 3 6a3 3 0 0 1-6 0c0-2 1-3 3-6z" fill="#fff2b0" />
    </svg>
  );
}

export function ClapperSticker() {
  return (
    <svg viewBox="0 0 130 116">
      <g stroke="#fff" strokeWidth="9" strokeLinejoin="round" fill="#fff">
        <path d="M12 46h106v56a8 8 0 0 1-8 8H20a8 8 0 0 1-8-8z" />
        <path d="M10 34L108 7l6 19L15 52z" />
      </g>
      <path d="M12 46h106v56a8 8 0 0 1-8 8H20a8 8 0 0 1-8-8z" fill="#26282c" />
      <path d="M12 46h106v17H12z" fill="#f7f4ec" />
      <path d="M20 46h16l-9 17H12v-2zM54 46h18l-9 17H45zM90 46h18l-9 17H81z" fill="#26282c" />
      <g transform="rotate(-15.4 12 43)">
        <path d="M12 27h102v17H12z" fill="#f7f4ec" />
        <path d="M12 27h13l9 17H16l-4-8zM43 27h18l9 17H52zM79 27h18l9 17H88z" fill="#26282c" />
      </g>
      <circle cx="65" cy="86" r="15" fill="#ff5a3c" />
      <path d="M60 78l14 8-14 8z" fill="#fff" />
    </svg>
  );
}
