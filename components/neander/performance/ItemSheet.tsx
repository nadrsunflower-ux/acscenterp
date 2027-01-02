"use client";

// ============================================================
//  성과 상세 — 무엇을 했고, 몇 점이고, 누구에게 얼마가 갔고, 왜 그런가
// ------------------------------------------------------------
//  주소 끝 ?item= 으로 열린다. 위에서부터 결론(점수 · 금액) → 사람과 몫(ItemPeople) → 계산 → 심사 이유 →
//  근거 → 이어진 일 → 기록 순서로 읽힌다.
// ============================================================
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ChevronLeft, ChevronRight, ExternalLink, Trash2 } from "lucide-react";
import { Button, Disclosure, Icon, IconButton, LoadingState, Sheet, cn } from "@/components/neander/ui";
import { fitJosa } from "@/lib/neander/performance/blind";
import { answerItem, deleteLink, fetchItemLog, voteRuling } from "@/lib/neander/performance/client";
import { isLate } from "@/lib/neander/performance/content";
import { isIdle, isTogether, rulingOf } from "@/lib/neander/performance/engine";
import { OBJECTION_LABEL, itemNo, type Entry, type LogRow, type PerfLink, type Ruling } from "@/lib/neander/performance/model";
import { judgeOf } from "@/lib/neander/performance/panel";
import { FLAG_LABEL, LINK_LABEL, LINK_SHARE, TYPE_RULE } from "@/lib/neander/performance/rules";
import type { ItemView } from "@/lib/neander/performance/server/service";
import { moneyThrough } from "@/lib/neander/performance/steps";
import { askLeft } from "@/lib/neander/performance/todo";
import { isActive, isShort, restsUntil, usePerf, writtenIn } from "./ctx";
import { ItemActions } from "./ItemActions";
import { ItemJudges } from "./ItemJudges";
import { People } from "./ItemPeople";
import { ScoreSteps } from "./ItemScore";
import { BizName, Dot, FOLD, GradeBadge, IDLE, JobState, KEEP, Note, Section, ShareBar, lateText, monthName, num, pct, periodText, pts, useAct, useAsk, when, won } from "./parts";
import type { Turn } from "./place";

/** onBack 은 이어진 일을 눌러 옮겨 왔을 때만, turn 은 목록에서 열었을 때만 온다 */
export function ItemSheet({ id, onClose, onBack, turn }: { id: string | null; onClose: () => void; onBack?: () => void; turn?: Turn }) {
  const { itemOf, data } = usePerf();
  const item = id ? itemOf(id) : undefined;
  return (
    <Sheet open={!!item} text="large" onClose={onClose} width={880} title={item ? (
      <span className="flex flex-wrap items-center gap-x-3 text-[16px] font-medium text-nd-fg-2 sm:pl-3">
        {onBack && <IconButton icon={ArrowLeft} size="sm" label="앞서 보던 성과로 돌아가기" className="-ml-1.5 -mr-1.5" onClick={onBack} />}
        {itemNo(item)}<BizName biz={data.settlement.items[item.id]?.biz ?? item.biz} />
        {turn && (
          <span className="inline-flex items-center gap-0.5 text-[15px] font-normal text-nd-fg-2">
            <IconButton icon={ChevronLeft} size="sm" label="앞 성과" disabled={!turn.prev} onClick={turn.prev} />
            <span className="nd-num">{turn.at} / {turn.of}</span>
            <IconButton icon={ChevronRight} size="sm" label="다음 성과" disabled={!turn.next} onClick={turn.next} />
          </span>
        )}
      </span>
    ) : undefined}>
      {item && <Body key={item.id} item={item} />}
    </Sheet>
  );
}

/** 조사한 쪽이 물은 것 — 물음을 받은 사람이 모두 답할 때까지 보인다 */
function Ask({ item }: { item: ItemView }) {
  const { data, me, execOf } = usePerf();
  const { busy, act } = useAct();
  const left = askLeft(item, data.execs);
  if (!left.length) return null;
  const mine = left.includes(me.id);
  return (
    <Note tone={mine ? "info" : "neutral"} action={mine ? <Button size="sm" variant="secondary" loading={busy === "answer"} onClick={() => act("answer", () => answerItem(data.month, item.id), "답했다고 남겼습니다.")}>답했습니다</Button> : undefined}>
      <b className="font-bold">{mine ? "확인해 주세요." : `${left.map((id) => execOf(id)?.name).join(" · ")} 님이 확인할 것입니다.`}</b> {item.ask}
      {mine && <span className="mt-1 block text-[15px] text-nd-fg-2">다른 것이 있으면 고치기나 이의로 남긴 뒤 눌러 주세요.</span>}
    </Note>
  );
}

/** 심사 하나가 끝내 답하지 못해 둘의 답으로 잰 것 — 저절로 다시 부르는 횟수를 다 썼을 때 */
function TwoOnly({ item }: { item: ItemView }) {
  const { data, judge } = usePerf();
  const lost = item.months[data.month]?.missing ?? [];
  if (!lost.length || item.dirty || item.job) return null;
  return (
    <Note tone="neutral" action={<Button size="sm" variant="secondary" onClick={() => void judge([item.id])}>다시 부르기</Button>}>
      심사 하나({lost.map((k) => judgeOf(k)?.label ?? k).join(" · ")})가 답하지 못해, 답한 둘 가운데 점수가 낮은 쪽으로 쟀습니다. 다시 부르면 그 심사만 새로 답합니다.
    </Note>
  );
}

function Body({ item }: { item: ItemView }) {
  const { data, closed, isOpen } = usePerf();
  const top = useRef<HTMLHeadingElement>(null);
  // 다른 성과로 옮겨 오면 맨 위부터 보인다. 누른 단추는 사라졌으므로 초점도 제목으로 가져온다
  useEffect(() => {
    const title = top.current!;
    title.closest(".overflow-y-auto")?.scrollTo(0, 0);
    const box = title.closest('[role="dialog"]');
    const raf = requestAnimationFrame(() => box && !box.contains(document.activeElement) && title.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(raf);
  }, []);
  const score = data.settlement.items[item.id];
  const v = item.months[data.month]?.verdict;
  const flags = data.doc.flags.filter((f) => f.itemIds.includes(item.id));
  const project = item.money?.projectId ? data.projects[item.money.projectId] : undefined;
  const more = item.month < data.month ? item.entries.filter((e) => e.month === data.month) : [];
  const m = monthName(data.month);
  return (
    <div className={cn("px-5 pb-10 sm:px-8", KEEP)}>
      <h2 ref={top} tabIndex={-1} className="text-[24px] font-extrabold leading-snug tracking-[-0.01em] text-nd-fg outline-none">{item.title}</h2>
      <p className="mt-2 text-[16px] leading-relaxed text-nd-fg-2">
        {[TYPE_RULE[score?.type ?? item.type].label, periodText(item)].filter(Boolean).join(" · ")} · <span title="이름이 같은 성과는 한 덩어리로 잽니다">묶음 「{item.rootLabel}」</span>
        {item.source === "survey" && <span className="block">파일 · 장부 · 회의록을 보고 대신 적은 기록입니다.</span>}
      </p>
      <p className="mt-3 whitespace-pre-wrap text-[17px] leading-relaxed text-nd-fg">{item.summary}</p>
      {more.length > 0 && (
        <div className="mt-4 rounded-nd-md bg-nd-sunken px-4 py-3">
          <p className="text-[16px] font-semibold text-nd-fg">{m}에 더한 일</p>
          <ul className="mt-1 flex flex-col gap-2">{more.map((e) => <EntryLine key={e.id} entry={e} />)}</ul>
        </div>
      )}

      <div className="mt-4 flex flex-col gap-2.5">
        {item.void && <Note tone="danger">뺀 성과입니다. {item.void.reason}</Note>}
        {!item.void && !closed && <Ask item={item} />}
        {flags.map((f) => (
          <Note key={f.id} tone="warning">
            <b className="font-bold">감사 · {FLAG_LABEL[f.kind]}{f.cut > 0 && ` ${pct(f.cut, 0)} 깎음`}</b> {f.reason} {f.ask}{isIdle(data.settlement.items, f) && ` ${IDLE}`}
            {f.ask && !closed && !item.void && <span className="mt-1 block text-[15px] text-nd-fg-2">「덧붙이기」나 「이의」로 답을 적으면 다시 심사하고 감사가 다시 봅니다. 답하지 않아도 결과에 동의할 수 있습니다.</span>}
          </Note>
        ))}
        {!item.void && !closed && isLate(item, data.month, data.since) && <Note tone="warning">{lateText(data, isOpen, true)}</Note>}
        {!item.void && !closed && <TwoOnly item={item} />}
        {!item.void && !v && writtenIn(item) < data.month && !item.dirty && !item.job && <Note tone="neutral">{m}에 한 일이 아직 적히지 않았습니다. 덧붙이면 {m}에 새로 한 만큼만 셉니다.</Note>}
        {!item.void && v && item.months[data.month].from && !item.dirty && <Note tone="neutral">{m}에는 장부에서 새로 바뀐 것(완료 · 입금 · 늘어난 금액)만 셌습니다. 더 한 일이 있으면 덧붙여 주세요.</Note>}
        {!item.void && (isActive(item.job) || isShort(item.job) || item.dirty || !!restsUntil(item) || item.job?.step === "failed") && <div className="rounded-nd-md bg-nd-sunken px-3.5 py-2.5"><JobState item={item} />{v && item.dirty && !isActive(item.job) && !restsUntil(item) && <span className="ml-2 text-[15px] text-nd-fg-2">{item.moved ? "장부에서 계약이나 요금이 바뀌었습니다. " : ""}{item.lack ? "지금 점수는 답한 둘 가운데 낮은 쪽의 것입니다." : "지금 점수는 앞선 심사의 것입니다."}</span>}</div>}
      </div>
      <div className="mt-4"><ItemActions item={item} /></div>

      <div className="mt-6">
        {score && v && !item.void && <Money item={item} />}
        <People item={item} />
        {score && v && !item.void && <Section title="점수가 나온 계산" hint="크기에서 시작해 한 칸씩 곱하고 뺍니다. 심사 AI는 판단만 하고, 이 계산은 정해진 식이 합니다."><ScoreSteps item={item} score={score} /></Section>}
        {v && !item.void && <Section title="심사 셋의 판단"><ItemJudges item={item} /></Section>}
        <Section title="근거" hint={v ? <GradeBadge value={v.grade} /> : undefined}>
          {item.evidence.length ? (
            <ul className="flex list-disc flex-col gap-2 pl-5 text-[16px] marker:text-nd-fg-3">
              {item.evidence.map((e) => (
                <li key={e.id} className="leading-relaxed text-nd-fg">
                  {e.url ? <a href={e.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-start gap-1.5 text-nd-accent-strong hover:underline">{e.label}<Icon icon={ExternalLink} size={15} className="mt-1.5 shrink-0" /></a> : e.label}
                  {e.note && <span className="block text-[15px] text-nd-fg-2">{e.note}</span>}
                </li>
              ))}
            </ul>
          ) : <p className="text-[16px] text-nd-fg-2">적힌 근거가 없습니다.{v?.grade !== "A" && " 주소나 자료를 덧붙이면 근거 등급이 올라갈 수 있습니다."}</p>}
          <dl className="mt-5 border-b border-nd-line text-[16px] empty:hidden">
            {item.qty.map((q, i) => <Fact key={q.label + i} label={q.label}><b className="nd-num font-bold">{q.before.toLocaleString("ko-KR")} → {q.after.toLocaleString("ko-KR")}{q.unit}</b>{q.source && <span className="text-nd-fg-2"> · {q.source}</span>}</Fact>)}
            {project && <Fact label="장부">{project.code} · {project.status} · 공급가 {won(project.supply)} · 받은 돈 {project.paidPct}%{project.cost > 0 && ` · 원가 ${won(project.cost)}`}</Fact>}
            {item.money && !project && item.money.amount > 0 && <Fact label="적어 낸 금액">{won(item.money.amount)}</Fact>}
            {item.money?.note && <Fact label="금액 메모">{item.money.note}</Fact>}
            {item.baseline && <Fact label="전부터 있던 것">{item.baseline}</Fact>}
          </dl>
        </Section>
        <Links item={item} />
        <History item={item} />
      </div>
    </div>
  );
}
const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="grid gap-x-4 border-t border-nd-line py-2.5 leading-relaxed sm:grid-cols-[132px_minmax(0,1fr)]"><dt className="text-nd-fg-2">{label}</dt><dd className="text-nd-fg">{children}</dd></div>
);

function Money({ item }: { item: ItemView }) {
  const { data } = usePerf();
  const score = data.settlement.items[item.id];
  const m = moneyThrough(item.id, data.settlement);
  const parts = data.execs.map((e) => ({ id: e.id, label: e.name, color: e.color, value: m.by[e.id] ?? 0 }));
  return (
    <section className="rounded-nd-lg bg-nd-sunken px-5 py-4">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div>
          <p className="text-[16px] text-nd-fg-2">{monthName(data.month)} 점수</p>
          <p className="text-[30px] font-extrabold leading-tight tracking-[-0.02em] text-nd-fg">{num(score.points)}<span className="ml-0.5 text-[17px] font-semibold">점</span></p>
        </div>
        <div className="text-right">
          <p className="text-[16px] text-nd-fg-2">이 성과로 나뉜 돈</p>
          <p className="nd-num text-[30px] font-extrabold leading-tight tracking-[-0.02em] text-nd-fg">{m.total.toLocaleString("ko-KR")}<span className="ml-0.5 text-[17px] font-semibold">원</span></p>
        </div>
      </div>
      <ShareBar parts={parts} height={12} className="mt-4" />
      <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-1.5 text-[16px] text-nd-fg">
        {parts.filter((p) => p.value > 0).map((p) => <li key={p.id} className="inline-flex items-center gap-1.5"><Dot color={p.color} size={11} />{p.label}<b className="nd-num font-bold">{won(p.value)}</b></li>)}
      </ul>
      {(m.biz.length > 1 || score.received > 0.0005) && <p className="mt-3 text-[15px] leading-relaxed text-nd-fg-2">{m.biz.map((b) => `${b.label} ${won(b.won)}`).join(" · ")}{score.received > 0.0005 && ` · 도운 결과에서 ${pts(score.received)}을 이어받았습니다`}</p>}
    </section>
  );
}

function Links({ item }: { item: ItemView }) {
  const { data, itemOf, openItem, closed, me, run } = usePerf();
  const confirm = useAsk();
  const ins = data.links.filter((l) => l.to === item.id && itemOf(l.from) && !itemOf(l.from)!.void);
  const outs = data.links.filter((l) => l.from === item.id && (!l.to || (itemOf(l.to) && !itemOf(l.to)!.void)));
  if (!ins.length && !outs.length) return null;
  const mine = (i?: ItemView) => !!i && (i.createdBy === me.id || i.people.some((p) => p.id === me.id));
  const said = (l: PerfLink, k: number | undefined) =>
    l.to && isTogether(data.settlement.items, l.from, l.to) ? " · 이미 한 덩어리로 함께 쟀습니다"
      : k === undefined ? "" : ` · 심사: ${LINK_LABEL[k]}${k > 0 ? ` (${pct(LINK_SHARE[k as 0 | 1 | 2 | 3], 0)})` : ""}`;
  const line = (l: PerfLink, other: ItemView | undefined, strength: number | undefined) => (
    <li key={l.id} className="flex items-start gap-4 py-3">
            <div className="min-w-0 flex-1 text-[16px] leading-relaxed">
        {other ? <button type="button" onClick={() => openItem(other.id)} className="text-left text-[17px] font-bold leading-snug text-nd-fg hover:underline">{other.title}</button> : <span className="text-[17px] font-bold leading-snug text-nd-fg">{l.toText} <span className="font-normal text-nd-fg-2">(아직 결과 전)</span></span>}
        <span className="block text-nd-fg">{l.how}{l.via && ` (${l.via}${fitJosa(l.via, "를")} 거쳐)`}</span>
        <span className="block text-[15px] text-nd-fg-2">{l.proof ? `근거: ${l.proof}` : "근거가 적히지 않았습니다"}{said(l, strength)}</span>
      </div>
      {!closed && (mine(item) || mine(other)) && (
        <IconButton icon={Trash2} label="이어진 일 지우기" size="sm" onClick={async () => { if (await confirm({ title: "이 연결을 지울까요?", message: l.how, confirmLabel: "지우기", tone: "danger" })) await run(() => deleteLink(data.month, l.id), "연결을 지웠습니다."); }} />
      )}
    </li>
  );
  return (
    <Section title="이어진 일" hint="결과가 난 성과의 점수 일부가 도운 일로 넘어갑니다. 합계는 늘지 않습니다.">
      {ins.length > 0 && <><p className="pb-1 text-[16px] font-semibold text-nd-fg-2">이 성과를 도운 일</p><ul className="mb-6 divide-y divide-nd-line border-t border-nd-line">{ins.map((l) => line(l, itemOf(l.from), item.months[data.month]?.verdict.links[l.id]))}</ul></>}
      {outs.length > 0 && <><p className="pb-1 text-[16px] font-semibold text-nd-fg-2">이 성과가 도운 일</p><ul className="divide-y divide-nd-line border-t border-nd-line">{outs.map((l) => line(l, l.to ? itemOf(l.to) : undefined, l.to ? itemOf(l.to)?.months[data.month]?.verdict.links[l.id] : undefined))}</ul></>}
    </Section>
  );
}

function History({ item }: { item: ItemView }) {
  const { data, me, closed, run, execOf } = usePerf();
  const execs = data.execs.map((e) => e.id);
  const applied = rulingOf(item, data.month, execs);
  // 이 달에 새로 심사하지 않았으면 앞 달의 조정이 이어지므로, 앞 달 것이라도 지금 쓰는 것은 보인다
  const rulings = (item.rulings ?? []).filter((r) => r.month === data.month || r.id === applied?.id);
  const said = (r: Ruling) =>
    r.id === applied?.id ? (r.month === data.month ? "적용 중" : `${monthName(r.month)}에 정한 조정을 이어서 적용 중`)
      : execs.every((e) => r.approvals[e]) ? "나중에 정한 조정안이 대신 적용됩니다" : "네 사람이 모두 찬성해야 적용됩니다";
  // 이 달에 더한 일은 맨 위 상자에 이미 보인다
  const entries = item.entries.filter((e) => item.month === data.month || e.month !== data.month).reverse();
  const [log, setLog] = useState<{ rows?: LogRow[]; error?: string }>({});
  const [open, setOpen] = useState(false);
  const [turn, setTurn] = useState(0);
  const rev = data.head.rev;
  useEffect(() => {
    if (!open) return;
    let gone = false;
    // 받지 못한 것을 「기록이 없다」 고 보이지 않게 까닭을 따로 둔다. 앞서 받은 줄은 그대로 보인다
    fetchItemLog(item.id).then((r) => !gone && setLog({ rows: r.rows })).catch((e) => !gone && setLog((l) => ({ ...l, error: e instanceof Error ? e.message : "다시 시도해 주세요." })));
    return () => void (gone = true);
  }, [open, item.id, rev, turn]);
  return (
    <Section title="기록">
      <div className="flex flex-col gap-5">
        {entries.length > 0 && <List title={item.month === data.month ? "덧붙인 일" : "앞 달까지 덧붙인 일"}>{entries.map((e) => <EntryLine key={e.id} entry={e} className="py-2" />)}</List>}
        {item.objections.length > 0 && (
          <List title="이의">
            {[...item.objections].reverse().map((o) => (
              <li key={o.id} className="py-2 text-[16px] leading-relaxed text-nd-fg">
                <b className="font-medium">{OBJECTION_LABEL[o.kind]}</b> {o.text}
                <span className="block text-[15px] text-nd-fg-2">{execOf(o.by)?.name} · {when(o.at)} · {o.status === "open" ? "다시 심사하기를 기다립니다" : `다시 심사해 ${num(o.before ?? 0)} → ${num(o.after ?? 0)}점`}</span>
              </li>
            ))}
          </List>
        )}
        {rulings.length > 0 && (
          <List title="네 사람의 조정">
            {rulings.map((r) => {
              const yes = execs.filter((e) => r.approvals[e]);
              return (
                <li key={r.id} className="flex flex-wrap items-start justify-between gap-3 py-2 text-[16px] leading-relaxed">
                  <span className="min-w-0 flex-1 text-nd-fg"><b className="font-medium">점수 × {r.factor}</b> {r.reason}<span className="block text-[15px] text-nd-fg-2">{execOf(r.by)?.name} · {when(r.at)} · 찬성 {yes.length}/{execs.length} · {said(r)}</span></span>
                  {!closed && !item.void && r.month === data.month && <Button size="sm" variant="secondary" onClick={() => void run(() => voteRuling(data.month, item.id, r.id, !r.approvals[me.id]))}>{r.approvals[me.id] ? "찬성 거두기" : "찬성"}</Button>}
                </li>
              );
            })}
          </List>
        )}
        <Disclosure className={FOLD} title="바뀐 기록" description="누가 언제 무엇을 바꿨는지" onOpenChange={setOpen}>
          {log.error && <p className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[16px] text-nd-danger-text">기록을 불러오지 못했습니다. {log.error}<Button size="sm" variant="secondary" onClick={() => { setLog((l) => ({ rows: l.rows })); setTurn((n) => n + 1); }}>다시 받기</Button></p>}
          {!log.rows ? !log.error && <LoadingState size="inline" /> : log.rows.length ? <ol className="flex flex-col gap-2 text-[15px]">{log.rows.map((r) => <li key={r.seq}><span className="text-nd-fg-2">#{r.seq} · {when(r.at)} · {r.actor}</span><span className="block text-nd-fg">{r.text}</span></li>)}</ol> : <p className="text-[16px] text-nd-fg-2">기록이 없습니다.</p>}
        </Disclosure>
      </div>
    </Section>
  );
}
/** 덧붙인 일 한 줄 — 누가 했고 언제 적었나 */
function EntryLine({ entry: e, className }: { entry: Entry; className?: string }) {
  const { execOf } = usePerf();
  const who = (e.who?.length ? e.who : [e.by]).map((id) => execOf(id)?.name).filter(Boolean).join(" · ");
  return (
    <li className={cn("text-[16px] leading-relaxed text-nd-fg", className)}>
      {e.text}
      <span className="block text-[15px] text-nd-fg-2">{who} · {when(e.at)}{e.who?.length && !e.who.includes(e.by) ? ` · ${execOf(e.by)?.name ?? ""} 적음` : ""}</span>
    </li>
  );
}
const List = ({ title, children }: { title: string; children: ReactNode }) => (
  <div><p className="pb-1 text-[16px] font-semibold text-nd-fg-2">{title}</p><ul className="divide-y divide-nd-line border-t border-nd-line">{children}</ul></div>
);
