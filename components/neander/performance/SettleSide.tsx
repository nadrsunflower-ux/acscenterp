"use client";

// ============================================================
//  정산 화면 오른쪽 — 내가 할 일 · 확정까지 · 방금 있었던 일
// ============================================================
import { useState, type ReactNode } from "react";
import { Check, ChevronRight, CircleDashed, Lock } from "lucide-react";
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
import { Dot, KEEP, Who, hourText, monthName, useAct, useAsk, when, won } from "./parts";
import { useGuard } from "./place";

/** 어림한 금액 — 여러 건을 더한 값은 사람마다 100원 단위로 맞추기 전이라, 끝자리까지 적으면 정산 표와 어긋나 보인다 */
const about = (n: number) => {
  const unit = 10 ** Math.max(2, Math.floor(Math.log10(Math.max(1, n))) - 2);
  return `약\u00a0${won(Math.round(n / unit) * unit)}`;
};
/** 아직 심사하지 않았으면 0원이라 적지 않는다 */
const worth = (n: number) => (n >= 100 ? ` · ${about(n)}` : "");

function Row({ title, sub, onClick }: { title: string; sub?: string; onClick: () => void }) {
  return (
    <li>
      <button type="button" onClick={onClick} className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-2 rounded-nd-sm px-2 py-2 text-left hover:bg-nd-fg/[.04]">
        <span className="min-w-0 flex-1">
          <span className="block text-[14px] text-nd-fg">{title}</span>
          {sub && <span className="line-clamp-2 block text-[13px] text-nd-fg-3">{sub}</span>}
        </span>
        <Icon icon={ChevronRight} size={15} className="shrink-0 text-nd-fg-4" />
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
  const unseen = items.filter((i) => toSee(i, me.id, month)).map((i) => ({ i, won: moneyOf(s, [i]) })).sort((a, b) => b.won - a.won);
  const found = books.found ?? [];
  const nothing = books.found && ![dropped, toCheck, asks, flags, votes, going, unseen, found].some((x) => x.length);
  return (
    <Card>
      <SectionHeader size="lg" title={`${me.name} 님이 할 일`} />
      {nothing && <p className="flex items-center gap-2 text-[14px] text-nd-fg-2"><Icon icon={Check} size={16} className="text-nd-success" />지금 할 일이 없습니다.</p>}
      <ul className="flex flex-col divide-y divide-nd-line">
        {dropped.map((i) => <Row key={`d${i.id}`} title={`「${i.title}」에서 이름이 빠졌습니다`} sub="함께 했으면 다시 들어오고, 아니면 맞다고 눌러 주세요." onClick={() => openItem(i.id)} />)}
        {toCheck.length > 0 && <Row title={`내 이름이 있는 성과 ${toCheck.length}건 확인하기`} sub={`${held >= 100 ? `${about(held)}이 걸려 있습니다. ` : ""}함께 한 사람이 모두 확인하면 서로 합의한 몫으로 나눕니다.`} onClick={() => goItems("mine")} />}
        {solo.length > 1 && <Row title={`그 가운데 혼자 적힌 ${solo.length}건 한꺼번에 확인하기`} sub="적힌 내용을 훑어보고 맞는 것만 골라 확인합니다." onClick={() => setBulk(true)} />}
        {asks.length > 0 && <Row title={`물음 ${asks.length}건에 답하기`} sub={asks[0].ask} onClick={() => (asks.length > 1 ? goItems("ask") : openItem(asks[0].id))} />}
        {going.length > 0 && <Row title={`이어지는 계약 ${going.length}건에 ${monthName(month)} 일 덧붙이기`} sub={`납품하거나 운영한 만큼 ${monthName(month)} 점수에 더해집니다. 입금은 장부에서 저절로 읽습니다.`} onClick={() => (going.length > 1 ? goItems("going") : openItem(going[0].id))} />}
        {flags.slice(0, 4).map((f) => <Row key={f.id} title="감사가 물었습니다" sub={f.ask} onClick={() => openItem(f.itemIds.find((id) => mine.some((i) => i.id === id)) ?? f.itemIds[0])} />)}
        {votes.map(({ i, r }) => <Row key={r.id} title={`조정안 ×${r.factor}에 답하기`} sub={`「${i.title}」 — ${r.reason}`} onClick={() => openItem(i.id)} />)}
        {unseen.length > 0 && <Row title={`다른 사람이 혼자 올린 성과 ${unseen.length}건 보기`} sub={unseen[0].won >= 100 ? `가장 큰 것은 「${unseen[0].i.title}」 ${about(unseen[0].won)}입니다. 사실과 다르면 이의를 남겨 주세요.` : "사실과 다르면 이의를 남겨 주세요."} onClick={() => goItems("unseen")} />}
        {found.slice(0, 4).map((c) => <Row key={c.projectId} title={`「${c.name}」 성과로 올리기`} sub={`장부에는 있는데 성과에는 없습니다 · ${c.code.replace(/-/g, "-\u2060")} · ${won(c.supply)}`} onClick={() => openAdd({ projectId: c.projectId })} />)}
      </ul>
      {found.length > 4 && <p className="mt-2 text-[13px] text-nd-fg-3">장부에만 있는 계약이 {found.length - 4}건 더 있습니다. 「성과 추가」에서 고를 수 있습니다.</p>}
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
    <Dialog open size="lg" className={KEEP} onClose={close} closeOnOverlay={false} title="혼자 적힌 성과 확인하기" description="적힌 내용이 맞는 것만 골라 확인합니다. 다른 것이 있으면 빼 두고, 열어서 고쳐 주세요."
      footer={<><Button variant="secondary" disabled={!!busy} onClick={close}>취소</Button><Button loading={!!busy} disabled={!picked.length} onClick={() => void act("all", () => confirmItems(data.month, picked), `${picked.length}건의 내용을 확인했습니다.`, onClose)}>고른 {picked.length}건의 내용이 맞습니다</Button></>}>
      <ul className="flex flex-col divide-y divide-nd-line" data-nd-text="comfortable">
        {items.map((i) => (
          <li key={i.id} className="flex items-start gap-3 py-3 first:pt-0">
            <Checkbox className="mt-0.5" aria-label={`「${i.title}」 고르기`} checked={!off.includes(i.id)} disabled={!!busy} onChange={() => setOff((x) => (x.includes(i.id) ? x.filter((y) => y !== i.id) : [...x, i.id]))} />
            <span className="min-w-0 flex-1 text-[14px] leading-relaxed">
              <span className="block font-medium text-nd-fg">{i.title}</span>
              <span className="line-clamp-3 block text-nd-fg-2">{i.people[0].did || i.summary}</span>
              <span className="block text-[13px] text-nd-fg-3">근거 {i.evidence.length}개{worth(moneyOf(data.settlement, [i]))}</span>
            </span>
            <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => { onClose(); openItem(i.id); }}>열기</Button>
          </li>
        ))}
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
  const mineOk = consents[me.id]?.digest === data.digest;
  const takeBack = () => act("off", () => consentMonth(month, data.digest, false), "동의를 거뒀습니다.");
  const judged = Object.keys(s.items).length;
  const early = month >= data.today.slice(0, 7);
  const first = data.openBefore;
  const left = data.items.filter((i) => toConfirm(i, me.id, month));
  const unseen = data.items.filter((i) => toSee(i, me.id, month));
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
    const ok = await confirm({
      title: `${m} 결과에 동의할까요?`,
      message: (
        <span className="flex flex-col gap-2">
          <span>{data.execs.map((e) => `${e.name} ${won(s.people[e.id]?.won ?? 0)}`).join(" · ")}</span>
          {trial && <span>연습 달이라 계산만 하고 지급하지 않습니다. 그래도 {m}에 센 일은 다음 달에 다시 세지 않습니다.</span>}
          {early && <span>{m}이 아직 끝나지 않았습니다. 네 사람이 모두 동의하면 이대로 확정되고, 확정한 다음 날부터 한 일은 다음 달에 셉니다.</span>}
          {unread > 0 && <span>함께 한 사람이 아직 다 확인하지 않은 성과가 {unread}건 있습니다.</span>}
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
      <SectionHeader size="lg" title={closed ? "확정했습니다" : "확정까지"} hint={closed && data.doc.closed ? when(data.doc.closed.at) : undefined} />
      <ul className="flex flex-col gap-2.5">
        {data.execs.map((e) => {
          const c = consents[e.id];
          const ok = c && (closed || c.digest === data.digest);
          return (
            <li key={e.id} className="flex items-center justify-between gap-3 text-[14px]">
              <Who exec={e} className="text-nd-fg" />
              <span className={cn("inline-flex items-center gap-1.5 text-[13px]", ok ? "text-nd-success-text" : "text-nd-fg-3")}>
                <Icon icon={ok ? Check : CircleDashed} size={14} />
                {ok ? `동의 · ${when(c.at)}` : c ? "숫자가 바뀌어 다시 확인 필요" : "아직"}
              </span>
            </li>
          );
        })}
      </ul>
      {closed ? (
        <p className="mt-4 flex items-start gap-2 text-[13px] leading-relaxed text-nd-fg-3"><Icon icon={Lock} size={14} className="mt-0.5 shrink-0" />{trial && "연습 달이라 지급하지 않았습니다. "}확정한 달은 아무도 고칠 수 없습니다. 이때 센 일은 다음 달에 다시 세지 않습니다.</p>
      ) : (
        <>
          {!mineOk && (left.length > 0 || unseen.length > 0 || gone > 0) && (
            <div className="mt-4 rounded-nd-md bg-nd-sunken px-3.5 py-2.5">
              <p className="text-[13px] text-nd-fg-3">동의하기 전에 봐 주세요</p>
              <ul className="mt-1 flex flex-col">
                {left.length > 0 && <Before onClick={() => goItems("mine")}>내 이름이 있는데 확인하지 않은 {left.length}건{worth(moneyOf(s, left, me.id))}</Before>}
                {unseen.length > 0 && <Before onClick={() => goItems("unseen")}>다른 사람이 혼자 올려 내가 안 본 {unseen.length}건{worth(moneyOf(s, unseen))}</Before>}
                {gone > 0 && <Before onClick={() => goItems("void")}>내 이름이 있었는데 다른 사람이 뺀 {gone}건</Before>}
              </ul>
            </div>
          )}
          <div className="mt-4">
            {mineOk ? (
              <Button variant="secondary" className="w-full" loading={busy === "off"} disabled={!!busy} onClick={() => void takeBack()}>동의 거두기</Button>
            ) : (
              <Button className="w-full" loading={busy === "agree"} disabled={!!why || !!busy} onClick={() => void agree()}>이 결과에 동의하기</Button>
            )}
            {!mineOk && consents[me.id] && <Button variant="ghost" className="mt-2 w-full" loading={busy === "off"} disabled={!!busy} onClick={() => void takeBack()}>앞서 한 동의 거두기</Button>}
            {first && <Button variant="secondary" className="mt-2 w-full" onClick={() => goMonth(first)}>{monthName(first)} 확정하러 가기</Button>}
          </div>
          <p className="mt-2.5 text-[13px] leading-relaxed text-nd-fg-3">{why ?? "점수나 금액이 바뀌면 다시 동의해야 합니다. 동의했던 숫자로 되돌아오면 그 동의가 다시 살아납니다. 네 사람이 같은 숫자에 동의하면 확정됩니다."}</p>
          <div className="mt-3 flex items-center justify-between gap-3 border-t border-nd-line pt-3">
            <span className="text-[13px] text-nd-fg-2">{trial ? "연습 달 · 계산만 하고 지급하지 않습니다" : "확정하면 실제로 지급하는 달입니다"}</span>
            <Button size="sm" variant="ghost" className="shrink-0" loading={busy === "trial"} disabled={!!busy} onClick={() => void turn()}>{trial ? "실제 지급으로" : "연습 달로 하기"}</Button>
          </div>
        </>
      )}
    </Card>
  );
}
const Before = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => (
  <li><button type="button" onClick={onClick} className="flex w-full items-center justify-between gap-2 py-1 text-left text-[13px] leading-snug text-nd-fg hover:underline"><span>{children}</span><Icon icon={ChevronRight} size={14} className="shrink-0 text-nd-fg-4" /></button></li>
);

export function FeedCard({ goRecord }: { goRecord: () => void }) {
  const { data, openItem, itemOf } = usePerf();
  const rows = data.log.slice(0, 6);
  if (!rows.length) return null;
  return (
    <Card>
      <SectionHeader size="lg" title="방금 있었던 일" action={<Button size="sm" variant="ghost" onClick={goRecord}>전부 보기</Button>} />
      <ol className="flex flex-col gap-3">
        {rows.map((r) => {
          const who = data.execs.find((e) => (r.by ? e.id === r.by : e.name === r.actor));
          const can = r.itemId && itemOf(r.itemId);
          return (
            <li key={r.seq} className="flex gap-2.5 text-[13px]">
              <span className="mt-[5px]"><Dot color={who?.color ?? "#94a3b8"} size={8} /></span>
              <span className="min-w-0">
                <span className="text-nd-fg-3">{r.actor} · {when(r.at)}</span>
                {can ? <button type="button" onClick={() => openItem(r.itemId!)} className="line-clamp-2 block text-left text-nd-fg hover:underline">{r.text}</button> : <span className="line-clamp-2 block text-nd-fg">{r.text}</span>}
              </span>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
