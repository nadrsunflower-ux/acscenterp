"use client";

// ============================================================
//  정산표 — 네 사람의 금액 바로 아래로, 사업마다의 금액이 같은 칸에 내려온다
// ------------------------------------------------------------
//  사업을 누르면 그 돈이 어느 성과에서 왔는지 큰 금액부터 펼쳐진다. 성과의 금액도 같은 칸에 서므로
//  자기 칸만 아래로 읽으면 된다. 더하면 위의 금액과 꼭 맞는다 (money.ts).
//  막대의 눈금은 하나다 — 사업 하나에 걸린 돈이 한 칸 너비.
//  칸이 좁으면 사업 이름을 윗줄로 올리고(mid), 휴대폰에서는 사람마다 한 줄씩 적는다(small).
// ============================================================
import { useId, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Collapse, Icon, cn } from "@/components/neander/ui";
import { wonOf, type BizResult } from "@/lib/neander/performance/engine";
import type { Exec } from "@/lib/neander/performance/model";
import { moneyRows, sumRows, type MoneyRow } from "@/lib/neander/performance/money";
import { BIZ, BIZ_LABEL, FULL_POINTS, type Biz } from "@/lib/neander/performance/rules";
import { usePerf } from "./ctx";
import { BIZ_ICON, DeltaText, Dot, pct, pts, useDelta, useTween, useWidth, won } from "./parts";

type Mode = "wide" | "mid" | "small";
/** 한 줄에 이름과 네 사람의 금액이 함께 서려면 이만큼은 있어야 한다 */
const modeOf = (width: number): Mode => (width >= 900 ? "wide" : width >= 600 ? "mid" : "small");
/** 이름 옆에 설 때 한 사람 칸의 너비 — 윗줄로 올리면 좌우 여백과 사이(116)를 뺀 넷 중 하나 */
const colOf = (width: number) => Math.round(Math.min(290, Math.max(132, width * 0.148)));
/** 큰 금액의 글자 크기 — 일곱 자리가 한 칸에 들어가는 만큼 (쉼표까지 글자 크기의 5.1배, 「원」 이 19) */
const sizeOf = (col: number) => Math.min(34, (col - 19) / 5.1);
const PAD = "px-5 sm:px-7";
/** 처음에 보이는 성과 수 — 두어 건이 남을 뿐이면 접지 않는다 */
const FIRST = 8;

const less = (r: BizResult) => r.total > 0 && r.open < r.pool;
const TINY = "100원 미만";

export function MoneyBoard({ onPerson }: { onPerson: (id: string) => void }) {
  const { data, me } = usePerf();
  const [ref, width] = useWidth<HTMLDivElement>();
  const [open, setOpen] = useState<Biz[]>([]);
  const mode = modeOf(width || 1200);
  const col = mode === "wide" ? colOf(width || 1200) : (width - 116) / 4;
  const tight = col < 150;
  const s = data.settlement;
  const total = data.execs.reduce((n, e) => n + (s.people[e.id]?.won ?? 0), 0);
  const grid = { gridTemplateColumns: mode === "wide" ? `minmax(0,1fr) repeat(${data.execs.length},${col}px)` : `repeat(${data.execs.length},minmax(0,1fr))` };
  const name = (e: Exec) => (
    <button key={e.id} type="button" onClick={() => onPerson(e.id)} title={`${e.name} 님의 금액이 어느 성과에서 왔는지 보기`} className="inline-flex min-w-0 items-center gap-1.5 justify-self-end rounded-nd-sm text-[17px] font-bold text-nd-fg hover:underline">
      <Dot color={e.color} size={11} />
      <span className="truncate">{e.name}{e.id === me.id && <span className="ml-1 text-[15px] font-normal text-nd-fg-3">(나)</span>}</span>
      <Icon icon={ChevronRight} size={16} className="-ml-0.5 shrink-0 text-nd-fg-4" />
    </button>
  );
  return (
    <div ref={ref}>
      {mode === "small" ? (
        <div className={cn("grid grid-cols-2 gap-x-4 gap-y-5 pb-6", PAD)}>
          {data.execs.map((e) => <div key={e.id} className="flex min-w-0 flex-col items-start">{name(e)}<Total id={e.id} all={total} size={25} /></div>)}
        </div>
      ) : (
        <>
          {/* 아래로 읽어 내려가도 누구의 칸인지 보이게 이름 줄은 위에 붙어 있다 */}
          <div className={cn("sticky top-[var(--nd-topbar-h)] z-10 grid items-center gap-x-5 bg-nd-content py-2.5", PAD)} style={grid}>
            {mode === "wide" && <span />}
            {data.execs.map(name)}
          </div>
          <div className={cn("grid items-start gap-x-5 pb-6", PAD)} style={grid}>
            {mode === "wide" && <span className="pt-2 text-[17px] font-bold text-nd-fg">합계</span>}
            {data.execs.map((e) => <div key={e.id} className="text-right"><Total id={e.id} all={total} size={sizeOf(col)} /></div>)}
          </div>
        </>
      )}
      {BIZ.map((b) => <BizRow key={b} biz={b} mode={mode} grid={grid} tight={tight} open={open.includes(b)} toggle={() => setOpen((x) => (x.includes(b) ? x.filter((y) => y !== b) : [...x, b]))} />)}
    </div>
  );
}

function Total({ id, all, size }: { id: string; all: number; size: number }) {
  const { data } = usePerf();
  const value = data.settlement.people[id]?.won ?? 0;
  const shown = useTween(value);
  const delta = useDelta(value, data.month);
  return (
    <>
      <div className="nd-num whitespace-nowrap font-extrabold leading-tight tracking-[-0.02em] text-nd-fg" style={{ fontSize: size }}>
        {Math.round(shown).toLocaleString("ko-KR")}<span className="ml-0.5 text-[17px] font-semibold">원</span>
      </div>
      <div className="mt-1 text-[16px] text-nd-fg-2">전체의 {all > 0 ? pct(value / all) : "0%"}</div>
      <DeltaText value={delta} />
    </>
  );
}

function BizRow({ biz, mode, grid, tight, open, toggle }: { biz: Biz; mode: Mode; grid: CSSProperties; tight: boolean; open: boolean; toggle: () => void }) {
  const { data } = usePerf();
  const id = useId();
  const s = data.settlement;
  const r = s.biz[biz];
  const rows = useMemo(() => moneyRows(s, biz), [s, biz]);
  const own = Object.values(s.items).filter((i) => i.biz === biz).length;
  const top = Math.max(...data.execs.map((e) => r.won[e.id] ?? 0));
  const can = rows.length > 0;
  const head = (
    <span className={cn("flex min-w-0 items-start gap-2.5", mode !== "wide" && "mb-3")}>
      <Icon icon={open ? ChevronDown : ChevronRight} size={20} className={cn("mt-0.5 shrink-0", can ? "text-nd-fg-2" : "text-transparent")} />
      <span className={cn("min-w-0 flex-1", mode !== "wide" && "flex flex-wrap items-baseline justify-between gap-x-4")}>
        <span className="flex items-center gap-2 text-[18px] font-bold leading-snug text-nd-fg"><Icon icon={BIZ_ICON[biz]} size={18} className="shrink-0 text-nd-fg-3" />{BIZ_LABEL[biz]}</span>
        <span className={cn("block text-[15px] text-nd-fg-2", mode === "wide" && "mt-1")}>{can ? `성과 ${own}건` : "아직 심사를 마친 성과가 없습니다"}{less(r) && ` · 점수가 적어 ${won(r.open)}만 나눕니다`}</span>
      </span>
    </span>
  );
  return (
    <section className="border-t border-nd-line">
      <button type="button" disabled={!can} aria-expanded={open} aria-controls={id} onClick={toggle} className={cn("block w-full py-4 text-left transition-colors duration-nd-fast", PAD, can && "hover:bg-nd-fg/[.025]")}>
        {mode === "wide" ? (
          <span className="grid items-center gap-x-5" style={grid}>{head}{data.execs.map((e) => <Cell key={e.id} exec={e} r={r} top={top} tight={tight} />)}</span>
        ) : (
          <>
            {head}
            {mode === "mid" ? <span className="grid gap-x-5" style={grid}>{data.execs.map((e) => <Cell key={e.id} exec={e} r={r} top={top} tight={tight} />)}</span> : (
              <span className="flex flex-col gap-2">{data.execs.filter((e) => r.won[e.id] > 0).map((e) => <Person key={e.id} exec={e} r={r} top={top} />)}</span>
            )}
          </>
        )}
      </button>
      <Collapse open={open} id={id}><Items biz={biz} rows={rows} own={own} mode={mode} grid={grid} /></Collapse>
    </section>
  );
}

const Bar = ({ exec, r }: { exec: Exec; r: BizResult }) => (
  <span aria-hidden className="block h-2.5 overflow-hidden rounded-[4px] bg-nd-fg/[.06]">
    <span className="block h-full min-w-[3px] rounded-[4px] transition-[width] duration-500 ease-nd motion-reduce:transition-none" style={{ width: `${(r.won[exec.id] / r.pool) * 100}%`, backgroundColor: exec.color }} />
  </span>
);
/** 한 사람이 그 사업에서 받은 돈 — 비율은 왼쪽, 금액은 오른쪽 끝. 칸이 좁으면(tight) 비율을 막대 아래로 내린다 */
function Cell({ exec, r, top, tight = false }: { exec: Exec; r: BizResult; top: number; tight?: boolean }) {
  const n = r.won[exec.id] ?? 0;
  const share = n > 0 ? pct(r.share[exec.id] ?? 0) : "";
  return (
    <span className="nd-num block min-w-0 whitespace-nowrap">
      <span className={cn("mb-1.5 flex items-baseline", tight ? "justify-end" : "justify-between gap-x-2")}>
        {!tight && <span className="text-[16px] text-nd-fg-2">{share}</span>}
        <span className={cn("text-[18px]", n > 0 ? "text-nd-fg" : "text-nd-fg-3", n > 0 && n === top ? "font-extrabold" : "font-medium")}>{won(n)}</span>
      </span>
      {n > 0 ? <Bar exec={exec} r={r} /> : <span aria-hidden className="block h-2.5" />}
      {tight && <span className="mt-1 block min-h-[1.5em] text-right text-[15px] text-nd-fg-2">{share}</span>}
    </span>
  );
}
/** 휴대폰 — 사람마다 한 줄 */
function Person({ exec, r, top }: { exec: Exec; r: BizResult; top: number }) {
  const n = r.won[exec.id];
  return (
    <span className="grid grid-cols-[70px_minmax(0,1fr)_84px_52px] items-center gap-x-2 text-[16px]">
      <span className="inline-flex items-center gap-1.5 text-nd-fg"><Dot color={exec.color} />{exec.name}</span>
      <Bar exec={exec} r={r} />
      <span className={cn("nd-num text-right text-nd-fg", n === top ? "font-extrabold" : "font-medium")}>{won(n)}</span>
      <span className="nd-num text-right text-[15px] text-nd-fg-2">{pct(r.share[exec.id] ?? 0)}</span>
    </span>
  );
}

/** 사업 하나를 펼친 자리 — 성과마다 누가 얼마 */
function Items({ biz, rows, own, mode, grid }: { biz: Biz; rows: MoneyRow[]; own: number; mode: Mode; grid: CSSProperties }) {
  const { data, itemOf, openItem } = usePerf();
  const [all, setAll] = useState(false);
  const r = data.settlement.biz[biz];
  const head = all || rows.length <= FIRST + 2 ? rows : rows.slice(0, FIRST);
  const rest = rows.slice(head.length);
  const among = rows.map((x) => x.id);
  const helped = rows.filter((x) => x.helped).length;
  // 넓으면 네 사람의 칸에 맞춰 세우고, 좁으면 제목 옆이나 아래에 이름과 함께 적는다
  const line = (row: Pick<MoneyRow, "won">, title: ReactNode, plain = false) => mode === "wide" ? (
    <span className="grid items-center gap-x-5" style={grid}>
      {title}
      {data.execs.map((e) => <span key={e.id} className={cn("nd-num text-right text-[17px] text-nd-fg", !plain && "font-semibold")}>{row.won[e.id] === undefined ? "" : row.won[e.id] > 0 ? won(row.won[e.id]) : <span className="text-[15px] font-normal text-nd-fg-3">{TINY}</span>}</span>)}
    </span>
  ) : (
    <span className={cn("flex", mode === "mid" ? "items-center justify-between gap-6" : "flex-col gap-1")}>
      {title}
      <span className={cn("flex flex-wrap gap-x-5 gap-y-0.5 text-[16px]", mode === "mid" && "max-w-[340px] shrink-0 justify-end")}>
        {data.execs.filter((e) => row.won[e.id] !== undefined).map((e) => (
          <span key={e.id} className="inline-flex items-center gap-1.5 text-nd-fg-2"><Dot color={e.color} />{e.name}<span className={cn("nd-num text-right text-nd-fg", !plain && "font-bold", mode === "mid" && "min-w-[76px]")}>{row.won[e.id] > 0 ? won(row.won[e.id]) : TINY}</span></span>
        ))}
      </span>
    </span>
  );
  return (
    <div className="border-t border-nd-line bg-nd-sunken/60 pb-3">
      <p className={cn("py-3.5 text-[16px] leading-relaxed text-nd-fg-2", PAD, mode === "wide" && "!pl-[58px]")}>
        성과 {own}건에서 {pts(r.total)}이 모였고, 1점에 {won(Math.round(wonOf(r, 1) / 100) * 100)}입니다.
        {helped > 0 && ` 다른 사업에 올린 성과 ${helped}건도 이 사업을 도와서 몫을 받았습니다.`}
        {less(r) && ` 모인 점수가 ${FULL_POINTS}점보다 적어 ${won(r.pool)} 가운데 ${won(r.open)}만 나눕니다.`}
      </p>
      <ul className={cn("divide-y divide-nd-line border-nd-line", (rest.length > 0 || all) && "border-b")}>
        {head.map((row) => {
          const item = itemOf(row.id);
          const from = data.settlement.items[row.id]?.biz;
          return (
            <li key={row.id}>
              <button type="button" onClick={() => openItem(row.id, among)} className={cn("group block w-full py-2.5 text-left hover:bg-nd-fg/[.035]", PAD)}>
                {line(row, (
                  <span className={cn("block min-w-0", mode === "wide" && "pl-[30px]")}>
                    <span className="block text-[16px] leading-snug text-nd-fg group-hover:underline">{item?.title ?? "빠진 성과"}</span>
                    {row.helped && from && <span className="block text-[15px] text-nd-fg-3">{BIZ_LABEL[from]} 성과 · 도와서 받은 돈</span>}
                  </span>
                ))}
              </button>
            </li>
          );
        })}
      </ul>
      {(rest.length > 0 || (all && rows.length > FIRST + 2)) && (
        <button type="button" aria-expanded={all} onClick={() => setAll((v) => !v)} className={cn("block w-full py-2.5 text-left hover:bg-nd-fg/[.035]", PAD)}>
          {rest.length > 0 ? line(sumRows(rest), <span className={cn("inline-flex items-center gap-1 text-[16px] font-bold text-nd-accent-strong", mode === "wide" && "pl-[30px]")}>나머지 {rest.length}건 펼치기<Icon icon={ChevronDown} size={18} /></span>, true)
            : <span className={cn("text-[16px] font-bold text-nd-accent-strong", mode === "wide" && "pl-[30px]")}>큰 것 {FIRST}건만 보기</span>}
        </button>
      )}
    </div>
  );
}
