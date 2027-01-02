"use client";

// ============================================================
//  정산표 옆 — 내가 할 일 · 확정까지, 그리고 표 아래의 방금 있었던 일
// ------------------------------------------------------------
//  할 일은 한 줄에 하나, 몇 건인지는 오른쪽 끝에 큰 숫자로. 설명은 그 줄만 보고 알 수 없을 때 한 문장만 적는다.
// ============================================================
import { useState } from "react";
import { Check, ChevronRight, Lock } from "lucide-react";
import { Button, Card, Checkbox, Dialog, Icon, SectionHeader, cn } from "@/components/neander/ui";
import { confirmItems, consentMonth, setTrial } from "@/lib/neander/performance/client";
import { rulingOf } from "@/lib/neander/performance/engine";
import { allConfirmed } from "@/lib/neander/performance/model";
import type { ItemView } from "@/lib/neander/performance/server/service";
import { moneyOf } from "@/lib/neander/performance/steps";
import { askLeft, isGoing, isHere, isIn, toConfirm, toSee, wasDropped } from "@/lib/neander/performance/todo";
import { BooksNote, useBooks } from "./Books";
import { inMonth, restsUntil, usePerf } from "./ctx";
import type { StateFilter } from "./ItemsTab";
import { Dot, WIN, Who, hourText, monthName, useAct, useAsk, when, won } from "./parts";
import { useGuard } from "./place";

function Row({ title, count, sub, onClick }: { title: string; count?: number; sub?: string; onClick: () => void }) {
  return (
    <li>
      <button type="button" onClick={onClick} className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-2 rounded-nd-sm px-2 py-3 text-left hover:bg-nd-fg/[.04]">
        <span className="min-w-0 flex-1">
          <span className="block text-[16px] font-semibold leading-snug text-nd-fg">{title}</span>
          {sub && <span className="mt-0.5 line-clamp-2 block text-[15px] leading-snug text-nd-fg-2">{sub}</span>}
        </span>
        {count !== undefined && <span className="nd-num shrink-0 text-[17px] font-extrabold text-nd-fg">{count}건</span>}
        <Icon icon={ChevronRight} size={18} className="shrink-0 text-nd-fg-4" />
      </button>
    </li>
  );
}

export function TodoCard({ goItems }: { goItems: (state: StateFilter) => void }) {
  const { data, me, closed, openItem, openAdd } = usePerf();
  const { month, execs, settlement: s } = data;
  // 계약을 잇거나 풀거나 성과를 빼면 장부에만 있는 계약도 달라진다
  const books = useBooks(month, data.items.flatMap((i) => (i.void ? [] : i.money?.projectId ?? [])).sort().join(), closed);
  const [bulk, setBulk] = useState(false);
  if (closed) return null;

  const items = data.items.filter((i) => inMonth(i, month));
  const mine = items.filter((i) => isIn(i, me.id));
  const dropped = items.filter((i) => wasDropped(i, me.id, month));
  const toCheck = items.filter((i) => toConfirm(i, me.id, month));
  const held = moneyOf(s, toCheck, me.id);
  const asks = items.filter((i) => isHere(i, month) && askLeft(i, execs).includes(me.id));
  // 물음이 남은 것은 한꺼번에 넘기지 않고 하나씩 열어 보게 한다
  const solo = toCheck.filter((i) => i.people.length === 1 && !asks.includes(i));
  const flags = data.doc.flags.filter((f) => f.ask && f.itemIds.some((id) => mine.some((i) => i.id === id)));
  // 이미 적용한 조정이 있어도 그 뒤에 새로 낸 안은 답을 기다린다
  const votes = items.flatMap((i) => {
    const now = rulingOf(i, month, execs.map((e) => e.id));
    return (i.rulings ?? []).filter((r) => r.month === month && !r.approvals[me.id] && !(now?.month === month && r.at < now.at)).map((r) => ({ i, r }));
  });
  const going = data.items.filter((i) => isGoing(i, me.id, month, data.projects[i.money?.projectId ?? ""]?.done));
  const unseen = items.filter((i) => toSee(i, me.id, month));
  const found = books.found ?? [];
  const nothing = books.found && ![dropped, toCheck, asks, flags, votes, going, unseen, found].some((x) => x.length);
  return (
    <Card>
      <SectionHeader title={`${me.name} 님이 할 일`} className="mb-1" />
      {nothing && <p className="flex items-center gap-2 pt-1 text-[16px] text-nd-fg-2"><Icon icon={Check} size={18} className="text-nd-success" />지금 할 일이 없습니다.</p>}
      <ul className="flex flex-col divide-y divide-nd-line">
        {dropped.map((i) => <Row key={`d${i.id}`} title={`「${i.title}」에서 이름이 빠졌습니다`} sub="함께 했으면 다시 들어오고, 아니면 맞다고 눌러 주세요." onClick={() => openItem(i.id)} />)}
        {toCheck.length > 0 && <Row title="내 성과 확인하기" count={toCheck.length} sub={held > 0 ? `${won(held)}이 걸려 있습니다` : undefined} onClick={() => goItems("mine")} />}
        {solo.length > 1 && <Row title="혼자 한 것은 한꺼번에 확인하기" count={solo.length} onClick={() => setBulk(true)} />}
        {asks.length > 0 && <Row title="물음에 답하기" count={asks.length} sub={asks.length > 1 ? undefined : asks[0].ask} onClick={() => (asks.length > 1 ? goItems("ask") : openItem(asks[0].id))} />}
        {going.length > 0 && <Row title={`이어지는 계약에 ${monthName(month)} 일 덧붙이기`} count={going.length} sub="납품하거나 운영한 만큼 점수가 오릅니다" onClick={() => (going.length > 1 ? goItems("going") : openItem(going[0].id))} />}
        {flags.slice(0, 4).map((f) => <Row key={f.id} title="감사의 물음에 답하기" sub={f.ask} onClick={() => openItem(f.itemIds.find((id) => mine.some((i) => i.id === id)) ?? f.itemIds[0])} />)}
        {votes.map(({ i, r }) => <Row key={r.id} title={`조정안 ×${r.factor}에 답하기`} sub={`「${i.title}」 — ${r.reason}`} onClick={() => openItem(i.id)} />)}
        {unseen.length > 0 && <Row title="다른 사람이 혼자 올린 성과 보기" count={unseen.length} sub="사실과 다르면 이의를 남깁니다" onClick={() => goItems("unseen")} />}
        {found.length === 1 && <Row title={`「${found[0].name}」 성과로 올리기`} sub={`장부에는 있고 성과에는 없는 계약 · ${won(found[0].supply)}`} onClick={() => openAdd({ projectId: found[0].projectId })} />}
        {found.length > 1 && (
          <li className="py-3">
            <p className="flex items-baseline justify-between gap-3 text-[16px] font-semibold leading-snug text-nd-fg">장부에만 있는 계약 올리기<span className="nd-num shrink-0 pr-[26px] text-[17px] font-extrabold">{found.length}건</span></p>
            <ul className="mt-1">
              {found.slice(0, 4).map((c) => (
                <li key={c.projectId}>
                  <button type="button" onClick={() => openAdd({ projectId: c.projectId })} className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-2 rounded-nd-sm px-2 py-1.5 text-left text-[15px] hover:bg-nd-fg/[.04]">
                    <span className="min-w-0 flex-1 leading-snug text-nd-fg">{c.name}</span>
                    <span className="nd-num shrink-0 text-nd-fg-2">{won(c.supply)}</span>
                    <Icon icon={ChevronRight} size={18} className="shrink-0 text-nd-fg-4" />
                  </button>
                </li>
              ))}
            </ul>
            {found.length > 4 && <p className="mt-1 text-[15px] text-nd-fg-2">나머지 {found.length - 4}건은 「성과 추가」에서 고릅니다.</p>}
          </li>
        )}
      </ul>
      <div className="mt-2 empty:hidden"><BooksNote books={books} month={month} /></div>
      {bulk && <BulkConfirm items={solo.slice(0, 80)} onClose={() => setBulk(false)} />}
    </Card>
  );
}

/** 혼자 적힌 것 여러 건을 한 번에 — 내용을 한눈에 훑고, 다른 것은 빼고 확인한다 */
function BulkConfirm({ items, onClose }: { items: ItemView[]; onClose: () => void }) {
  const { data, openItem } = usePerf();
  const { busy, act } = useAct();
  const [off, setOff] = useState<string[]>([]);
  const close = useGuard(false, onClose, !!busy);
  const picked = items.filter((i) => !off.includes(i.id));
  return (
    <Dialog open size="lg" text="large" className={WIN} onClose={close} closeOnOverlay={false} title="혼자 적힌 성과 확인하기" description="적힌 내용이 맞는 것만 골라 확인합니다. 다른 것이 있으면 빼 두고, 열어서 고쳐 주세요."
      footer={<><Button variant="secondary" disabled={!!busy} onClick={close}>취소</Button><Button loading={!!busy} disabled={!picked.length} onClick={() => void act("all", () => confirmItems(data.month, picked), `${picked.length}건의 내용을 확인했습니다.`, onClose)}>고른 {picked.length}건의 내용이 맞습니다</Button></>}>
      <ul className="flex flex-col divide-y divide-nd-line">
        {items.map((i) => {
          const held = moneyOf(data.settlement, [i]);
          return (
            <li key={i.id} className="flex items-start gap-3 py-4 first:pt-0">
              <Checkbox className="mt-1" aria-label={`「${i.title}」 고르기`} checked={!off.includes(i.id)} disabled={!!busy} onChange={() => setOff((x) => (x.includes(i.id) ? x.filter((y) => y !== i.id) : [...x, i.id]))} />
              <span className="min-w-0 flex-1 text-[16px] leading-relaxed">
                <span className="block text-[17px] font-bold leading-snug text-nd-fg">{i.title}</span>
                <span className="mt-1 line-clamp-3 block text-nd-fg-2">{i.people[0].did || i.summary}</span>
                <span className="mt-1 block text-[15px] text-nd-fg-2">근거 {i.evidence.length}개{held > 0 && <> · <b className="nd-num font-bold text-nd-fg">{won(held)}</b></>}</span>
              </span>
              <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => { onClose(); openItem(i.id); }}>열기</Button>
            </li>
          );
        })}
      </ul>
    </Dialog>
  );
}

export function ConsentCard({ goItems }: { goItems: (state: StateFilter) => void }) {
  const { data, me, closed, active, waiting, resting, stop, auditStop, goMonth } = usePerf();
  const confirm = useAsk();
  const { busy, act } = useAct();
  const { month, settlement: s } = data;
  const { consents, trial } = data.doc;
  const m = monthName(month);
  const agreed = (id: string) => !!consents[id] && (closed || consents[id].digest === data.digest);
  const mineOk = agreed(me.id);
  const takeBack = () => act("off", () => consentMonth(month, data.digest, false), "동의를 거뒀습니다.");
  const judged = Object.keys(s.items).length;
  const early = month >= data.today.slice(0, 7);
  const first = data.openBefore;
  const toCheck = (id: string) => data.items.filter((i) => toConfirm(i, id, month)).length;
  const left = toCheck(me.id);
  const unseen = data.items.filter((i) => toSee(i, me.id, month)).length;
  // 이름만 빼면 할 일에 뜨는데, 성과를 통째로 빼면 뜰 자리가 없다
  const gone = data.items.filter((i) => i.void && i.void.by !== me.id && i.month === month && isIn(i, me.id)).length;
  const unread = data.items.filter((i) => isHere(i, month) && !allConfirmed(i)).length;
  const wait = active.length + waiting.length;
  const rests = resting.map(restsUntil).filter(Boolean);
  const why = first ? `${monthName(first)}이 아직 확정되지 않았습니다. 앞 달 숫자가 바뀌면 이 달 숫자도 바뀌어서, ${monthName(first)}부터 확정합니다.`
    : !judged && !wait ? "심사를 마친 성과가 있어야 동의할 수 있습니다."
      : active.length ? `심사가 ${wait}건 남아 있습니다. 끝난 뒤에 동의할 수 있습니다.${stop && active.every((i) => i.job!.step === "queued") ? ` ${stop}` : ""}`
        : waiting.length ? `아직 심사하지 않은 성과가 ${waiting.length}건 있습니다.`
          : resting.length ? `다시 심사받을 성과가 ${resting.length}건 있습니다. ${rests.length ? `${hourText(Math.min(...rests))}부터 심사하고, ` : ""}끝난 뒤에 동의할 수 있습니다.`
            : data.needsAudit ? `심사는 끝났고 감사가 ${data.auditing ? "돌고 있습니다" : "남았습니다"}. 끝난 뒤에 동의할 수 있습니다.${auditStop && !data.auditing ? ` ${auditStop}` : ""}` : null;
  const agree = async () => {
    const before = [left > 0 && `내 이름이 있는데 확인하지 않은 성과가 ${left}건`, unseen > 0 && `다른 사람이 혼자 올려 내가 안 본 성과가 ${unseen}건`].filter(Boolean).join(", ");
    const ok = await confirm({
      title: `${m} 결과에 동의할까요?`,
      message: (
        <span className="flex flex-col gap-3">
          <span className="flex flex-col gap-1 text-nd-fg">{data.execs.map((e) => <span key={e.id} className="flex items-baseline justify-between gap-4"><Who exec={e} /><span className="nd-num font-bold">{won(s.people[e.id]?.won ?? 0)}</span></span>)}</span>
          {before && <span className="text-nd-warning-text">{before} 있습니다.</span>}
          {unread > 0 && <span>함께 한 사람이 아직 다 확인하지 않은 성과가 {unread}건 있습니다.</span>}
          {trial && <span>연습 달이라 계산만 하고 지급하지 않습니다. 그래도 {m}에 센 일은 다음 달에 다시 세지 않습니다.</span>}
          {early && <span>{m}이 아직 끝나지 않았습니다. 네 사람이 모두 동의하면 이대로 확정되고, 확정한 다음 날부터 한 일은 다음 달에 셉니다.</span>}
          <span>확정한 달에는 빠뜨린 일을 나중에 올릴 수 없습니다. 적지 않은 일이 없는지 먼저 봐 주세요.</span>
        </span>
      ),
      confirmLabel: "동의합니다",
    });
    if (ok) await act("agree", () => consentMonth(month, data.digest, true, early), (r) => (r.closed ? `${m}을 확정했습니다.` : "동의를 남겼습니다. 숫자가 바뀌면 다시 확인을 부탁드립니다."));
  };
  const turn = async () => {
    const ok = await confirm({
      title: trial ? `${m} 보너스를 실제로 지급할까요?` : `${m}을 연습 달로 할까요?`,
      message: `${trial ? "네 사람이 동의해 확정하면 이 금액대로 지급합니다." : `심사와 계산은 똑같이 하고 지급만 하지 않습니다. ${m}에 센 일은 다음 달에 다시 세지 않습니다.`} 지금까지 받은 동의는 지워집니다. 네 사람 누구나 다시 바꿀 수 있고, 누가 바꿨는지 기록에 남습니다.`,
      confirmLabel: trial ? "실제로 지급하기" : "연습 달로 하기",
    });
    if (ok) await act("trial", () => setTrial(month, !trial), trial ? `${m}은 실제로 지급하는 달입니다.` : `${m}을 연습 달로 정했습니다.`);
  };
  return (
    <Card>
      <SectionHeader title={closed ? "확정했습니다" : "확정까지"} action={<span className="text-[15px] text-nd-fg-2">{closed ? data.doc.closed && when(data.doc.closed.at) : `${data.execs.length}명 중 ${data.execs.filter((e) => agreed(e.id)).length}명 동의`}</span>} />
      <ul className="flex flex-col gap-2.5">
        {data.execs.map((e) => {
          const ok = agreed(e.id);
          const n = closed ? 0 : toCheck(e.id);
          return (
            <li key={e.id} className="flex flex-wrap items-center justify-between gap-x-3">
              <Who exec={e} className="text-[16px] font-semibold text-nd-fg" />
              <span className={cn("inline-flex items-center gap-1 text-[15px]", ok ? "text-nd-success-text" : "text-nd-fg-2")}>
                {ok && <Icon icon={Check} size={16} />}
                {ok ? `동의 · ${when(consents[e.id].at)}` : consents[e.id] ? "숫자가 바뀌어 다시 동의 필요" : n ? `확인할 성과 ${n}건` : "동의 전"}
              </span>
            </li>
          );
        })}
      </ul>
      {closed ? (
        <p className="mt-4 flex items-start gap-2 text-[15px] leading-relaxed text-nd-fg-2"><Icon icon={Lock} size={16} className="mt-1 shrink-0" />{trial && "연습 달이라 지급하지 않았습니다. "}확정한 달은 아무도 고칠 수 없습니다. 이때 센 일은 다음 달에 다시 세지 않습니다.</p>
      ) : (
        <>
          <div className="mt-5">
            {mineOk ? (
              <Button variant="secondary" className="w-full" loading={busy === "off"} disabled={!!busy} onClick={() => void takeBack()}>동의 거두기</Button>
            ) : (
              <Button className="w-full" loading={busy === "agree"} disabled={!!why || !!busy} onClick={() => void agree()}>이 결과에 동의하기</Button>
            )}
            {!mineOk && consents[me.id] && <Button variant="ghost" className="mt-2 w-full" loading={busy === "off"} disabled={!!busy} onClick={() => void takeBack()}>앞서 한 동의 거두기</Button>}
            {first && <Button variant="secondary" className="mt-2 w-full" onClick={() => goMonth(first)}>{monthName(first)} 확정하러 가기</Button>}
          </div>
          <p className="mt-3 text-[15px] leading-relaxed text-nd-fg-2">{why ?? "네 사람이 같은 금액에 동의하면 확정됩니다. 금액이 바뀌면 다시 동의합니다."}</p>
          {gone > 0 && <button type="button" onClick={() => goItems("void")} className="mt-2 text-left text-[15px] text-nd-warning-text underline underline-offset-4">내 이름이 있던 성과 {gone}건을 다른 사람이 뺐습니다</button>}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-nd-line pt-3">
            <span className="text-[15px] text-nd-fg-2">{trial ? "연습 달 · 지급하지 않음" : "확정하면 실제로 지급"}</span>
            <Button size="sm" variant="ghost" className="-mr-2 shrink-0" loading={busy === "trial"} disabled={!!busy} onClick={() => void turn()}>{trial ? "실제 지급으로" : "연습 달로 하기"}</Button>
          </div>
        </>
      )}
    </Card>
  );
}

export function FeedCard({ goRecord }: { goRecord: () => void }) {
  const { data, openItem, itemOf } = usePerf();
  const rows = data.log.slice(0, 6);
  if (!rows.length) return null;
  return (
    <Card className="min-w-0 sm:px-7">
      <SectionHeader title="방금 있었던 일" action={<Button size="sm" variant="ghost" className="-mr-2" onClick={goRecord}>전부 보기</Button>} />
      <ol className="flex flex-col divide-y divide-nd-line">
        {rows.map((r) => {
          const who = data.execs.find((e) => (r.by ? e.id === r.by : e.name === r.actor));
          const can = r.itemId && itemOf(r.itemId);
          return (
            <li key={r.seq} className="grid gap-x-5 py-2.5 sm:grid-cols-[210px_minmax(0,1fr)]">
              <span className="flex items-center gap-1.5 text-[15px] leading-[22px] text-nd-fg-2"><Dot color={who?.color ?? "#94a3b8"} />{r.actor} · {when(r.at)}</span>
              {can ? <button type="button" onClick={() => openItem(r.itemId!)} className="line-clamp-2 text-left text-[16px] leading-snug text-nd-fg hover:underline">{r.text}</button> : <span className="line-clamp-2 text-[16px] leading-snug text-nd-fg">{r.text}</span>}
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
