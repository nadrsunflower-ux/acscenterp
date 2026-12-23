"use client";

// ============================================================
//  프로젝트 상세 — 「한눈에」 (2026-12-05 사용자 승인 목업 D)
// ------------------------------------------------------------
//  ProjectFacts — 맨 위 띠: 남은 날(D-day) · 행사 기간 · 설치(납기) · 발주처. 팀원 상세도 같이 쓴다.
//  ProjectGlance — 재무 권한자 상세의 첫 탭: 돈 네 칸 · 메모 · 남은 일 · 장비 · 견적 · 계약.
//  순서는 실제로 채워 쓰는 비율대로 (2026-12-17 최근 54건: 메모 98% · 남은 일 80% · 장비 54%) —
//  가장 많이 쓰는 메모를 왼쪽 넓은 칸에, 나머지를 오른쪽에 쌓는다.
//  고치는 것은 상세 편집기의 초안(edit)으로 보낸다 — 자동 저장은 편집기가 한다.
//  글씨는 13px 아래로 내리지 않는다 (사용자: 작은 글씨를 읽기 힘들다).
// ============================================================
import { useState } from "react";
import Link from "next/link";
import { Plus, X } from "lucide-react";
import { Button, Card, Checkbox, IconButton, Input, cn } from "@/components/neander/ui";
import { TodoText } from "@/components/neander/projects/TodoText";
import { EquipmentConflictList, EquipmentStepper } from "@/components/neander/finance/EquipmentFields";
import { calName } from "@/lib/neander/finance/project-calendar";
import { equipmentRange, hasEquipment, type EquipmentConflict, type ProjectEquipment } from "@/lib/neander/finance/equipment";
import { formatMargin, type FinProjectTodo, type ProjectSummary } from "@/lib/neander/finance/project";
import { CONTRACT_STATUS_LABEL, QUOTE_STATUS_LABEL, quoteTotals, type FinDoc } from "@/lib/neander/finance/docs";
import { daysUntil, ddayLabel, ddayTone, rangeLabel } from "@/lib/neander/projects/board";
import { todayStrKST } from "@/lib/neander/format";

const won = (n: number) => `${n < 0 ? "-" : ""}${Math.abs(Math.round(n)).toLocaleString("ko-KR")}`;

interface FactsProject {
  startDate?: string;
  endDate?: string;
  deliveryDate?: string;
  client?: string;
  clientId?: string;
}

/** 맨 위 띠 — 남은 날 · 행사 기간 · 설치 · 발주처 */
export function ProjectFacts({ project, className }: { project: FactsProject; className?: string }) {
  const today = todayStrKST();
  const range = equipmentRange(project);
  const n = range ? daysUntil(range.from, today) : null;
  const running = !!range && range.from <= today && range.to >= today;
  const ddColor = n === null || n < 0 ? "text-nd-fg-3" : ddayTone(n) === "hot" ? "text-nd-danger-text" : ddayTone(n) === "warm" ? "text-nd-warning-text" : "text-nd-fg";
  const event = project.startDate || project.endDate ? rangeLabel({ from: project.startDate ?? project.endDate!, to: project.endDate ?? project.startDate! }) : null;
  const linked = project.clientId && project.clientId !== "-";
  const facts: { k: string; v: React.ReactNode; s: string }[] = [
    { k: "행사 기간", v: event ?? "미정", s: event ? (project.startDate === project.endDate || !project.endDate ? "하루" : "") : "진행 기간을 적어 주세요" },
    {
      k: "설치 (납기)",
      v: project.deliveryDate ? rangeLabel({ from: project.deliveryDate, to: project.deliveryDate }) : "미정",
      s: project.deliveryDate && project.startDate ? (project.deliveryDate === project.startDate ? "당일 설치" : project.deliveryDate < project.startDate ? "전날 설치" : "") : "설치 첫날 = 납기",
    },
    {
      k: "발주처",
      v: linked ? (
        <Link href={`/neander/clients/${project.clientId}`} className="hover:underline">
          {project.client || "발주처"}
        </Link>
      ) : (
        project.client || "미정"
      ),
      s: linked ? "누르면 발주처 화면" : "",
    },
  ];
  return (
    // 휴대폰은 두 칸 격자 — 한 줄에 하나씩이면 네 칸이 첫 화면 절반을 차지했다
    <Card padding="none" className={cn("grid grid-cols-2 gap-y-4 py-4 sm:flex sm:flex-wrap sm:gap-y-0 sm:py-5", className)}>
      <div className="min-w-0 px-4 py-1 sm:px-7">
        <div className="text-[15px] font-bold text-nd-fg-3 sm:text-[16px]">남은 날</div>
        <div className={cn("nd-num text-[30px] font-black leading-tight sm:text-[42px]", running ? "text-nd-accent-strong" : ddColor)}>{running ? "진행 중" : n === null ? "미정" : ddayLabel(n)}</div>
      </div>
      {facts.map((f) => (
        <div key={f.k} className="min-w-0 border-l border-nd-line px-4 py-1 [overflow-wrap:anywhere] odd:max-sm:border-l-0 sm:min-w-[12rem] sm:px-7">
          <div className="text-[15px] font-bold text-nd-fg-3 sm:text-[16px]">{f.k}</div>
          <div className="mt-1 text-[17px] font-extrabold sm:text-[21px]">{f.v}</div>
          {f.s && <div className="mt-0.5 text-[13px] text-nd-fg-2 sm:text-[15px]">{f.s}</div>}
        </div>
      ))}
    </Card>
  );
}

export interface MoneyTileItem {
  k: string;
  v: number;
  s?: React.ReactNode;
  /** 숫자 색 — text-nd-income-text 같은 글자색 클래스 */
  tone?: string;
  /** 숫자 옆 작은 배지 (이익 · 손실) */
  tag?: React.ReactNode;
  onClick?: () => void;
}

/** 큰 돈 칸 줄 — 「한눈에」 머리 네 칸과 다른 탭(개요 · 수입)이 함께 쓴다. 누르면 onClick */
export function MoneyTiles({ tiles, className }: { tiles: MoneyTileItem[]; className?: string }) {
  const cols = tiles.length >= 4 ? "xl:grid-cols-4" : tiles.length === 3 ? "xl:grid-cols-3" : "";
  return (
    // 휴대폰도 두 칸 — 한 칸씩 쌓으면 네 칸이 첫 화면을 다 차지했다. 글자만 한 단계 줄인다
    <div className={cn("grid grid-cols-2 gap-2.5 sm:gap-4", cols, className)}>
      {tiles.map((t) => {
        const body = (
          <>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[15px] font-bold text-nd-fg-2 sm:text-[17px]">
              {t.k}
              {t.tag}
            </div>
            <div className={cn("nd-num mt-1 whitespace-nowrap text-[21px] font-extrabold leading-tight sm:text-[32px]", t.tone ?? "text-nd-fg")}>
              {won(t.v)}
              <span className="text-[15px] sm:text-[19px]">원</span>
            </div>
            {t.s && <div className="mt-1 text-[13px] text-nd-fg-3 sm:text-[15px]">{t.s}</div>}
          </>
        );
        const cls = "min-w-0 rounded-nd-lg bg-nd-content px-4 py-3.5 text-left shadow-nd-card sm:px-6 sm:py-5";
        return t.onClick ? (
          <button key={t.k} type="button" onClick={t.onClick} className={cn(cls, "hover:shadow-nd-glass")}>
            {body}
          </button>
        ) : (
          <div key={t.k} className={cls}>
            {body}
          </div>
        );
      })}
    </div>
  );
}

/** 큰 구역 카드 — 「한눈에」와 같은 여백 · 22px 제목. hint 는 제목 아래 한 줄, action 은 오른쪽 */
export function Panel({
  title,
  hint,
  action,
  className,
  flush = false,
  children,
  ...rest
}: {
  title?: React.ReactNode;
  hint?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
  /** 표처럼 카드 끝까지 닿아야 하는 내용 — 제목만 여백 안에 두고 본문은 여백 없이 */
  flush?: boolean;
  children?: React.ReactNode;
  "aria-label"?: string;
}) {
  const head = (title || action) && (
    <div className={cn("flex flex-wrap items-start justify-between gap-x-4 gap-y-2", flush ? "px-7 pb-4 pt-6" : "mb-4")}>
      <div className="min-w-0">
        {title && <h2 className="text-[22px] font-extrabold leading-snug text-nd-fg">{title}</h2>}
        {hint && <p className="mt-1 text-[15px] text-nd-fg-3">{hint}</p>}
      </div>
      {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
    </div>
  );
  return (
    <Card as="section" padding="none" className={cn(flush ? "overflow-hidden" : "px-7 py-6", className)} {...rest}>
      {head}
      {children}
    </Card>
  );
}

export interface ProjectGlanceProps {
  id: string;
  summary: ProjectSummary;
  equipment: ProjectEquipment | undefined;
  range: { from: string; to: string } | null;
  conflicts: EquipmentConflict[];
  todos: FinProjectTodo[];
  docs: FinDoc[];
  onEquipment: (next: ProjectEquipment | undefined) => void;
  onTodo: (tid: string, patch: Partial<FinProjectTodo>) => void;
  onTodoRemove: (tid: string) => void;
  onTodoAdd: (text: string) => void;
  /** 다른 탭으로 (docs · revenue · expense) */
  goTab: (key: string) => void;
  /** 메모 편집기 — 편집기 쪽에서 만들어 넘긴다(자동 저장 · 「■ 원가」 처리를 거기서 한다) */
  memo?: React.ReactNode;
}

const TODO_LIMIT = 8;

export function ProjectGlance({ id, summary, equipment, range, conflicts, todos, docs, onEquipment, onTodo, onTodoRemove, onTodoAdd, goTab, memo }: ProjectGlanceProps) {
  const [allTodos, setAllTodos] = useState(false);
  const left = todos.filter((t) => !t.done);
  const ordered = [...left, ...todos.filter((t) => t.done)];
  const shownTodos = allTodos ? ordered : ordered.slice(0, TODO_LIMIT);
  const tiles: { k: string; v: number; s: string; tone: string; tab: string }[] = [
    { k: "계약금액", v: summary.revenue, s: "공급가액 · 부가세 별도", tone: "text-nd-income-text", tab: "revenue" },
    { k: "받은 돈", v: summary.received, s: "부가세 포함", tone: "text-nd-fg", tab: "revenue" },
    { k: "남은 돈", v: summary.unpaid, s: summary.unpaid > 0 ? "부가세 포함 · 받을 돈" : "다 받았습니다", tone: summary.unpaid > 0 ? "text-nd-warning-text" : "text-nd-success-text", tab: "revenue" },
    {
      k: "예상 이익",
      v: summary.profitActual,
      s: `이익률 ${formatMargin(summary.marginActual)} · 원가 ${won(summary.actual)}원`,
      tone: summary.profitActual < 0 ? "text-nd-expense-text" : "text-nd-income-text",
      tab: "expense",
    },
  ];
  const quotes = docs.filter((d) => d.kind === "quote").sort((a, b) => (b.kind === "quote" ? b.date : "").localeCompare(a.kind === "quote" ? a.date : ""));
  const contracts = docs.filter((d) => d.kind === "contract");

  return (
    <>
      <MoneyTiles className="mb-5" tiles={tiles.map((t) => ({ ...t, onClick: () => goTab(t.tab) }))} />

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        {memo && (
          <Card as="section" aria-label="메모" className="px-7 py-6">
            <h2 className="mb-3 text-[22px] font-extrabold">메모</h2>
            {memo}
          </Card>
        )}

        <div className="flex flex-col gap-5">
          <Card as="section" aria-label="남은 일" className="px-7 py-6">
            <h2 className="text-[22px] font-extrabold">
              남은 일 <span className={left.length ? "text-nd-warning-text" : "text-nd-fg-3"}>{left.length}</span>
            </h2>
            <ul className="mt-2">
              {shownTodos.map((t) => (
                <li key={t.id} className="flex items-start gap-3 border-t border-nd-line py-2.5 first:border-t-0 [&>input]:mt-2.5 [&>button]:mt-1.5">
                  <Checkbox checked={!!t.done} onChange={(e) => onTodo(t.id, { done: e.target.checked || undefined })} aria-label={`${t.text} 끝냄`} className="h-6 w-6" />
                  <TodoText
                    value={t.text}
                    onChange={(text) => onTodo(t.id, { text })}
                    className={cn("border-transparent bg-transparent !py-2 !text-[18px] shadow-none hover:border-nd-border focus:border-nd-border", t.done && "text-nd-fg-3 line-through")}
                    aria-label="남은 일"
                  />
                  <IconButton icon={X} label="지우기" size="sm" onClick={() => onTodoRemove(t.id)} className="text-nd-fg-3 hover:text-nd-danger-text" />
                </li>
              ))}
              {todos.length === 0 && <li className="py-3 text-[17px] text-nd-fg-3">아직 적은 일이 없습니다.</li>}
            </ul>
            {ordered.length > shownTodos.length && (
              <button type="button" onClick={() => setAllTodos(true)} className="pb-2 pt-1 text-[17px] font-bold text-nd-accent-strong hover:underline">
                {ordered.length - shownTodos.length}개 더 보기 ↓
              </button>
            )}
            <TodoAdd onAdd={onTodoAdd} />
          </Card>

          <Card as="section" aria-label="장비" className="px-7 py-6">
            <h2 className="mb-3 text-[22px] font-extrabold">장비</h2>
            <EquipmentStepper value={equipment} onChange={onEquipment} />
            <p className="mt-3 text-[15px] text-nd-fg-2">
              {range ? `쓰는 날 ${rangeLabel(range)} — 설치 첫날부터 행사 끝날까지` : "진행 기간 · 납기를 적으면 다른 프로젝트와 겹치는지 셉니다."}
            </p>
            {conflicts.length > 0 ? (
              <EquipmentConflictList className="mt-2" conflicts={conflicts} me={id} name={calName} />
            ) : hasEquipment(equipment) && range ? (
              <p className="mt-2 text-[16px] font-semibold text-nd-success-text">겹쳐서 모자라는 날이 없습니다.</p>
            ) : null}
          </Card>

          <Card as="section" aria-label="견적 · 계약" className="px-7 py-6">
            <div className="flex items-center justify-between">
              <h2 className="text-[22px] font-extrabold">견적 · 계약</h2>
              <button type="button" onClick={() => goTab("docs")} className="text-[16px] font-bold text-nd-accent-strong hover:underline">
                자료 탭으로 →
              </button>
            </div>
            {quotes.length === 0 && contracts.length === 0 && <p className="pt-3 text-[17px] text-nd-fg-3">아직 견적서 · 계약서가 없습니다.</p>}
            {quotes.map((d) =>
              d.kind === "quote" ? (
                <button key={d.id} type="button" onClick={() => goTab("docs")} className="flex w-full items-center justify-between gap-4 border-t border-nd-line py-3.5 text-left first-of-type:border-t-0 hover:bg-nd-sunken">
                  <div className="min-w-0">
                    <div className="text-[18px] font-extrabold">견적서 {d.quoteNo || ""}</div>
                    <div className="truncate text-[15px] text-nd-fg-3">
                      {d.date ? `${Number(d.date.slice(5, 7))}/${Number(d.date.slice(8, 10))} · ` : ""}
                      {d.title}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="nd-num text-[18px] font-extrabold">{won(quoteTotals(d).total)}원</div>
                    <div className="text-[14px] font-semibold text-nd-fg-2">{QUOTE_STATUS_LABEL[d.status]}</div>
                  </div>
                </button>
              ) : null,
            )}
            {contracts.map((d) =>
              d.kind === "contract" ? (
                <button key={d.id} type="button" onClick={() => goTab("docs")} className="flex w-full items-center justify-between gap-4 border-t border-nd-line py-3.5 text-left hover:bg-nd-sunken">
                  <div className="min-w-0">
                    <div className="text-[18px] font-extrabold">계약서</div>
                    <div className="truncate text-[15px] text-nd-fg-3">{d.title}</div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="nd-num text-[18px] font-extrabold">{won(d.amount)}원</div>
                    <div className="text-[14px] font-semibold text-nd-fg-2">{CONTRACT_STATUS_LABEL[d.status]}</div>
                  </div>
                </button>
              ) : null,
            )}
          </Card>
        </div>
      </div>
    </>
  );
}

function TodoAdd({ onAdd }: { onAdd: (text: string) => void }) {
  const [text, setText] = useState("");
  return (
    <form
      className="mt-3 flex flex-wrap items-center gap-2 sm:flex-nowrap"
      onSubmit={(e) => {
        e.preventDefault();
        const t = text.trim();
        if (!t) return;
        onAdd(t);
        setText("");
      }}
    >
      <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="할 일 더하기 — 예: 잔금 세금계산서 발행" aria-label="남은 일 더하기" size="lg" className="min-w-0 flex-1 basis-[14rem] !text-[17px]" />
      <Button type="submit" variant="secondary" size="lg" icon={Plus} disabled={!text.trim()} className="max-sm:w-full">
        더하기
      </Button>
    </form>
  );
}
