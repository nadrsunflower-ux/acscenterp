"use client";

// 장부와 맞춰 보기 — 계약은 됐는데 성과에 없는 것과 이 달에 보낸 견적. 「할 일」 과 「성과 추가」 창이 같이 쓴다
import { useEffect, useState } from "react";
import { Button, LoadingState } from "@/components/neander/ui";
import { fetchCandidates } from "@/lib/neander/performance/client";
import type { Candidate, QuoteCount } from "@/lib/neander/performance/server/service";
import { monthName } from "./parts";

/** key 가 바뀌면 다시 받는다. 받지 못한 것(bad)과 비어 있는 것(found 가 빈 목록)은 다르다 */
export function useBooks(month: string, key: unknown = 0, off = false) {
  const [got, setGot] = useState<{ month: string; found: Candidate[]; quotes: QuoteCount } | null>(null);
  const [bad, setBad] = useState(false);
  const [turn, again] = useState(0);
  useEffect(() => {
    if (off) return;
    let gone = false;
    setBad(false);
    fetchCandidates(month).then((r) => !gone && setGot({ month, found: r.candidates, quotes: r.quotes })).catch(() => !gone && setBad(true));
    return () => void (gone = true);
  }, [month, key, off, turn]);
  const here = got?.month === month ? got : null;
  return { found: here?.found ?? null, quotes: here?.quotes, bad: bad && !here, again: () => again((n) => n + 1) };
}

/** 받는 중 · 받지 못함 · 보낸 견적 수 */
export function BooksNote({ books, month }: { books: ReturnType<typeof useBooks>; month: string }) {
  if (books.bad) return <p className="flex flex-wrap items-center gap-x-1 text-[13px] text-nd-warning-text">장부를 불러오지 못했습니다.<Button size="sm" variant="ghost" onClick={books.again}>다시</Button></p>;
  if (!books.found) return <LoadingState size="inline" label="장부와 맞춰 보는 중" />;
  if (!books.quotes?.sent) return null;
  return <p className="text-[13px] leading-relaxed text-nd-fg-3">ERP에 {monthName(month)}에 보낸 견적이 {books.quotes.sent}건({books.quotes.clients}곳) 있습니다. 계약이 되지 않은 응대도 한 사람에 한 건으로 모아 올려 주세요.</p>;
}
