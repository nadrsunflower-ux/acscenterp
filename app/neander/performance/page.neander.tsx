"use client";

// ============================================================
//  성과 관리 (임원 네 사람) — 한 일을 올리면 심사 AI 셋이 재고, 기여한 만큼 보너스를 나눈다
// ------------------------------------------------------------
//  탭은 주소 끝 해시, 보고 있는 달과 열어 둔 성과는 ?month= ?item= 으로 남고, 뒤로 가기는 떠 있는 창부터 닫는다 (place.ts).
//  숫자와 낱말은 lib/neander/performance/rules.ts, 계산은 engine.ts, 권한과 저장은 app/api/neander/performance.
// ============================================================
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { Button, ErrorState, LoadingState, MonthStepper, PageHeader, PageShell, Tabs, useToast } from "@/components/neander/ui";
import { useHashTab } from "@/components/neander/clients/parts";
import { AddDialog } from "@/components/neander/performance/AddDialog";
import { PerfProvider, inMonth, usePerfCtx, usePerfLive, type AddInit } from "@/components/neander/performance/ctx";
import { ItemSheet } from "@/components/neander/performance/ItemSheet";
import { ItemsTab, useItemsView, type StateFilter } from "@/components/neander/performance/ItemsTab";
import { AddPc, LinkNotice } from "@/components/neander/performance/JudgePcs";
import { Beat, LiveStrip, MonthNotice, PreviewBar } from "@/components/neander/performance/LiveStrip";
import { MapTab } from "@/components/neander/performance/MapTab";
import { KEEP, Note, monthName } from "@/components/neander/performance/parts";
import { monthInUrl, usePlace } from "@/components/neander/performance/place";
import { RecordTab } from "@/components/neander/performance/RecordTab";
import { RulesTab } from "@/components/neander/performance/RulesTab";
import { SettleTab } from "@/components/neander/performance/SettleTab";

const TABS = ["settle", "items", "map", "record", "rules"] as const;

export default function PerformancePage() {
  const toast = useToast();
  const [asked] = useState(monthInUrl);
  const live = usePerfLive(asked);
  const [tab, goTab] = useHashTab(TABS, "settle");
  const [state, setState] = useState<StateFilter>("all");
  const [view, setView] = useItemsView();
  const [adding, setAdding] = useState<AddInit | null>(null);
  /** 내 PC 연결 창 — id 가 있으면 그 PC 를 다시 연결한다 */
  const [pc, setPc] = useState<{ id?: string } | null>(null);

  const month = live.data?.month;
  const { item, open, close, back, turn } = usePlace(month, live.setMonth);
  // 상세 위에 다른 창이 떠 있으면 Esc 는 그 창만 닫는다
  const closeSheet = useCallback(() => {
    if (document.querySelectorAll('[role="dialog"],[role="alertdialog"]').length > 1) return;
    close();
  }, [close]);
  const add = useCallback((init?: AddInit) => setAdding(init ?? {}), []);
  const ctx = usePerfCtx(live, useMemo(() => ({ item: open, add, pc: (id) => setPc({ id }) }), [open, add]));
  // 달을 옮기면 거르기를 푼다 — 앞 달에는 없는 조건이 남아 목록이 비어 보이지 않게
  useEffect(() => setState("all"), [month]);
  // 받은 주소의 성과가 이 달에 없으면 아무 일도 없는 것처럼 두지 않고 알린다
  const lost = !!item && !live.moving && !!live.data && !live.data.items.some((i) => i.id === item);
  useEffect(() => {
    if (!lost || !month) return;
    toast.info(`주소에 적힌 성과를 ${monthName(month)}에서 찾지 못했습니다.`);
    close();
  }, [lost, month, toast, close]);

  // 휴대폰에서는 탭 줄이 화면보다 길다 — 고른 탭이 잘려 있으면 보이는 곳으로 민다
  const tabs = useRef<HTMLDivElement>(null);
  const ready = !!ctx;
  useEffect(() => {
    const on = tabs.current?.querySelector('[aria-selected="true"]');
    const row = on?.parentElement;
    if (!on || !row) return;
    const a = on.getBoundingClientRect();
    const b = row.getBoundingClientRect();
    if (a.left < b.left || a.right > b.right) row.scrollLeft += a.left - b.left - (b.width - a.width) / 2;
  }, [tab, ready]);

  if (!ctx) {
    if (!live.error) return <LoadingState label="성과와 심사 결과를 모으는 중…" />;
    return (
      <PageShell width="form">
        <ErrorState title={live.error.status === 403 ? "볼 수 없는 화면입니다" : "성과 관리를 열지 못했습니다"} description={live.error.message}
          action={live.error.status === 403 ? undefined : <Button size="sm" variant="secondary" onClick={() => void live.reload()}>다시 열기</Button>} />
      </PageShell>
    );
  }
  const { data, closed } = ctx;
  // 할 일에서 넘어오면 전에 걸어 둔 사업 · 사람 거르기를 푼다 — 「확인할 것 12건」 을 눌렀는데 3건만 보이지 않게
  const goItems = (next: StateFilter) => {
    setState(next);
    setView((v) => ({ ...v, biz: "all", who: "all" }));
    goTab("items");
  };

  return (
    <PerfProvider value={ctx}>
      <div data-nd-text="large" className={`${KEEP} [&_.text-nd-caption]:!text-[15px]`}>
        <PageShell width="wide">
          <PageHeader
            title="성과 관리"
            description="한 일을 올리면 심사 AI 셋이 같은 기준으로 재고, 기여한 만큼 보너스를 나눕니다."
            className="mb-4"
            meta={<Beat />}
            actions={
              <>
                <MonthStepper months={data.months} value={data.month} onChange={live.setMonth} />
                <Button icon={Plus} disabled={closed || live.moving} onClick={() => add()}>성과 추가</Button>
              </>
            }
          />
          {live.error && <Note tone="danger" className="mb-4">{live.error.message}</Note>}
          <PreviewBar />
          {data.openBefore && !closed && (
            <Note tone="info" className="mb-4" action={<Button size="sm" variant="secondary" onClick={() => live.setMonth(data.openBefore!)}>{monthName(data.openBefore)} 보기</Button>}>
              {monthName(data.openBefore)}이 아직 확정되지 않았습니다. {monthName(data.openBefore)} 숫자가 바뀌면 이 달에 새로 센 몫도 따라 바뀝니다.
            </Note>
          )}
          <LinkNotice toPcs={() => goTab("record")} />
          <MonthNotice />
          <LiveStrip />
          <div ref={tabs}>
            <Tabs className="mb-4" ariaLabel="성과 관리 보기" value={tab} onChange={goTab} items={[
              { key: "settle", label: "정산" },
              { key: "items", label: "성과", badge: data.items.filter((i) => inMonth(i, data.month)).length },
              { key: "map", label: "이어진 일" },
              { key: "record", label: "심사 기록" },
              { key: "rules", label: "채점 기준" },
            ]} />
          </div>
          {live.moving ? <LoadingState label="그 달의 성과를 불러오는 중…" /> : (
            <>
              {tab === "settle" && <SettleTab goItems={goItems} goRecord={() => goTab("record")} />}
              {tab === "items" && <ItemsTab state={state} setState={setState} view={view} setView={setView} />}
              {tab === "map" && <MapTab />}
              {tab === "record" && <RecordTab />}
              {tab === "rules" && <RulesTab />}
            </>
          )}
        </PageShell>
      </div>
      <ItemSheet id={item} onClose={closeSheet} onBack={back} turn={turn} />
      {adding && <AddDialog init={adding} onClose={() => setAdding(null)} />}
      {pc && <AddPc link={pc.id} onClose={() => setPc(null)} />}
    </PerfProvider>
  );
}
