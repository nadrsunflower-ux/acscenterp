"use client";

// ============================================================
//  정산 — 누가 얼마를 받는가, 그 돈이 어디서 왔는가
// ------------------------------------------------------------
//  금액은 저장된 숫자가 아니라 지금 판단 · 장부로 방금 계산한 값이다. 입금이 장부에 찍히거나
//  성과가 올라오면 이 화면의 숫자가 그대로 움직인다.
// ============================================================
import { useState } from "react";
import { Badge, Card } from "@/components/neander/ui";
import type { BizResult } from "@/lib/neander/performance/engine";
import { BIZ, FULL_POINTS, POOL_WON } from "@/lib/neander/performance/rules";
import { usePerf } from "./ctx";
import type { StateFilter } from "./ItemsTab";
import { MoneyBoard } from "./MoneyBoard";
import { monthName, won } from "./parts";
import { PersonMoney } from "./PersonMoney";
import { ConsentCard, FeedCard, TodoCard } from "./SettleSide";

/** 걸린 돈을 다 나누지 않은 까닭 */
function restText(rows: BizResult[]): string {
  const none = rows.some((r) => !r.total);
  const less = rows.some((r) => r.total > 0 && r.open < r.pool);
  return none && less ? `성과가 없거나 점수가 ${FULL_POINTS}점보다 적은 사업의` : less ? `점수가 ${FULL_POINTS}점보다 적은 사업의` : "성과가 없는 사업의";
}

export function SettleTab({ goItems, goRecord }: { goItems: (state: StateFilter) => void; goRecord: () => void }) {
  const { data, closed } = usePerf();
  const s = data.settlement;
  const paid = data.execs.reduce((n, e) => n + (s.people[e.id]?.won ?? 0), 0);
  const all = BIZ.reduce((n, b) => n + (data.doc.pools[b] ?? POOL_WON), 0);
  const judged = Object.keys(s.items).length;
  const [who, setWho] = useState<string | null>(null);

  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_320px] xl:grid-rows-[auto_1fr] min-[1600px]:grid-cols-[minmax(0,1fr)_360px]">
      <Card padding="none" className="min-w-0 pb-1">
        <div className="px-5 pb-4 pt-6 sm:px-7">
          <h2 className="text-[22px] font-extrabold leading-snug text-nd-fg">
            {monthName(data.month)} 보너스 {Math.round(all / 10_000).toLocaleString("ko-KR")}만 원{closed ? (paid < all ? ` 가운데 ${won(paid)}을 나눴습니다` : "을 이렇게 나눴습니다") : judged ? ", 지금은 이렇게 나뉩니다" : ""}
            {data.doc.trial && <Badge size="lg" tone="warning" className="ml-2.5 align-middle">연습 달 · 지급하지 않음</Badge>}
          </h2>
          <p className="mt-1.5 text-[16px] leading-relaxed text-nd-fg-2">
            {!judged ? "아직 심사를 마친 성과가 없습니다. 한 일을 올리고 심사가 끝나면 점수와 금액이 나옵니다."
              : `${closed ? "네 사람이 모두 동의해 확정한 금액입니다." : `심사를 마친 성과 ${judged}건으로 계산한 예상 금액입니다.`} 사업을 누르면 어느 성과에서 온 돈인지 펼쳐집니다.`}
            {judged > 0 && paid < all && ` ${restText(BIZ.map((b) => s.biz[b]))} ${won(all - paid)}은 나누지 않았습니다.`}
          </p>
        </div>
        <MoneyBoard onPerson={setWho} />
      </Card>
      <div className="flex min-w-0 flex-col gap-4 xl:row-span-2">
        <TodoCard goItems={goItems} />
        <ConsentCard goItems={goItems} />
      </div>
      <FeedCard goRecord={goRecord} />
      {who && <PersonMoney id={who} onClose={() => setWho(null)} />}
    </div>
  );
}
