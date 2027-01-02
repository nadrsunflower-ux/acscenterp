"use client";

// ============================================================
//  함께 한 사람과 몫 — 누가 무엇을 했고, 그 몫이 맞다고 누가 말했나
// ------------------------------------------------------------
//  확인 단추는 몫 바로 아래에 둔다. 큰 글씨의 몫이 아니라 「적어 낸 몫」 에 동의하는 것이라 숫자를 단추에 적는다.
//  함께 하지 않은 임원은 「보았습니다」 를 남기고, 이름이 빠졌으면 스스로 들어온다.
// ============================================================
import { useState } from "react";
import { Check, CircleDashed, Eye, UserPlus } from "lucide-react";
import { Button, Dialog, Field, Icon, Textarea, cn } from "@/components/neander/ui";
import { confirmItems, joinItem, notMine, seeItem } from "@/lib/neander/performance/client";
import { otherOf, sharesOf } from "@/lib/neander/performance/engine";
import { allConfirmed } from "@/lib/neander/performance/model";
import type { ItemView } from "@/lib/neander/performance/server/service";
import { LONGEST, tooLong } from "@/lib/neander/performance/tidy";
import { hasSeen, isIn, wasDropped } from "@/lib/neander/performance/todo";
import { usePerf, writtenIn } from "./ctx";
import { Dot, Note, OUTSIDE, Section, WIN, Who, Why, monthName, pct, shutWhy, useAct, when } from "./parts";
import { useGuard } from "./place";

export function People({ item }: { item: ItemView }) {
  const { data, execOf } = usePerf();
  const score = data.settlement.items[item.id];
  const v = item.months[data.month]?.verdict;
  const out = Math.round(v ? otherOf(item, v) : item.other);
  /** 운영은 사람마다 따로 재므로, 한 사람의 점수가 그 사람의 몫보다 적을 수 있다 */
  const lessOf = (id: string) =>
    score?.monthFull?.includes(id) ? `${monthName(data.month)} 운영이 한 달 치를 넘어, 이 사람의 점수는 몫보다 적습니다`
      : score?.paid && score.merged * score.paid[id] < score.full * (score.shares[id] ?? 0) - 0.005 ? "같은 이름으로 올린 이 사람의 다른 운영과 한 번에 재어, 이 사람의 점수는 몫보다 적습니다" : "";
  const hint = !v ? (writtenIn(item) === data.month ? "심사가 끝나면 심사가 본 몫이 함께 나옵니다." : undefined)
    : item.people.length < 2 ? undefined
      : !allConfirmed(item) ? "아직 모두 확인하지 않아 심사가 본 몫으로 나눴습니다. 모두 확인하면 적어 낸 비율을 씁니다."
        : out > item.other ? `심사가 네 사람 밖의 몫을 ${out}%로 보아, 남은 ${100 - out}%를 적어 낸 비율로 나눴습니다.` : "함께 한 사람이 모두 확인해, 적어 낸 비율 그대로 나눴습니다.";
  return (
    <Section title="함께 한 사람과 몫" flush={!!score && !item.void} hint={hint}>
      <ul className="flex flex-col divide-y divide-nd-line border-t border-nd-line">
        {item.people.map((p) => {
          const ok = item.confirms[p.id];
          return (
            <li key={p.id} className={ROW}>
              <Who exec={execOf(p.id)} className="self-start text-[17px] font-bold text-nd-fg" />
              <span className="text-[16px] leading-relaxed text-nd-fg max-sm:order-3 max-sm:col-span-2">
                {p.did || "한 일을 적지 않았습니다"}
                {p.joined && <span className="mt-1 block text-[15px] text-nd-fg-2">본인이 직접 이름을 적고 들어왔습니다</span>}
                {lessOf(p.id) && <span className="mt-1 block text-[15px] text-nd-fg-2">{lessOf(p.id)}</span>}
                <span className={cn("mt-1 flex items-center gap-1 text-[15px]", ok ? "text-nd-success-text" : "text-nd-fg-2")}><Icon icon={ok ? Check : CircleDashed} size={16} />{ok ? `본인이 확인함 · ${when(ok)}` : "본인 확인 전"}</span>
              </span>
              <Share now={score && pct(score.shares[p.id] ?? 0, 0)} told={p.claim} seen={v && Math.round(v.shares[p.id] ?? 0)} />
            </li>
          );
        })}
        {(out > 0 || item.other > 0) && (
          <li className={ROW}>
            <span className="inline-flex items-center gap-1.5 self-start text-[17px] font-bold text-nd-fg"><Dot color={OUTSIDE} />네 사람 밖</span>
            <span className="text-[16px] leading-relaxed text-nd-fg max-sm:order-3 max-sm:col-span-2">
              {item.otherWho || "직원이나 협력사가 한 몫입니다"}
              <span className="mt-1 block text-[15px] text-nd-fg-2">네 사람에게 나누지 않습니다{v && item.other > out && `. 적어 낸 ${item.other}%는 함께 한 사람이 모두 확인하면 씁니다`}</span>
            </span>
            <Share now={`${out}%`} told={item.other} seen={v && Math.round(v.other)} />
          </li>
        )}
      </ul>
      <Answer item={item} />
    </Section>
  );
}

/** 이름 · 한 일 · 몫. 휴대폰에서는 이름과 몫이 한 줄에 서고 한 일이 그 아래로 온다 */
const ROW = "grid grid-cols-[minmax(0,1fr)_auto] gap-x-5 gap-y-1.5 py-4 sm:grid-cols-[104px_minmax(0,1fr)_132px]";
/** 지금 쓰는 몫을 크게, 적어 낸 몫과 심사가 본 몫은 그 아래에 */
const Share = ({ now, told, seen }: { now?: string; told: number; seen?: number }) => (
  <span className="text-[15px] leading-relaxed text-nd-fg-2 max-sm:contents sm:text-right">
    {now && <span className="nd-num block text-[22px] font-extrabold leading-tight text-nd-fg max-sm:order-2">{now}</span>}
    <span className="block max-sm:order-4 max-sm:col-span-2"><span className="sm:block">적어 낸 몫 {told}%</span>{seen !== undefined && <span className="sm:block"><span className="sm:hidden"> · </span>심사가 본 몫 {seen}%</span>}</span>
  </span>
);

/** 적는 창은 단추와 따로 둔다 — 열어 둔 사이에 확정되거나 빠져 단추가 사라져도 적던 글은 남게 */
function Answer({ item }: { item: ItemView }) {
  const [joining, setJoining] = useState(false);
  return (
    <>
      <Buttons item={item} onJoin={() => setJoining(true)} />
      {joining && <JoinDialog item={item} onClose={() => setJoining(false)} />}
    </>
  );
}

/** 「맞습니다」 · 「보았습니다」 · 「나도 함께 했습니다」 */
function Buttons({ item, onJoin }: { item: ItemView; onJoin: () => void }) {
  const { data, me, closed, execOf } = usePerf();
  const { busy, act } = useAct();
  const open = !closed && !item.void && writtenIn(item) === data.month;
  const others = data.execs.filter((e) => e.id !== me.id && !isIn(item, e.id) && item.seen?.[e.id]);
  const seen = others.length > 0 && (
    <p className="text-[15px] leading-relaxed text-nd-fg-2">
      {others.map((e) => `${e.name} 님이 ${when(item.seen![e.id].at)}에 ${hasSeen(item, e.id) ? "내용과 근거를 보았습니다" : "보았습니다 (그 뒤에 내용이 바뀜)"}`).join(" · ")}
    </p>
  );
  if (!open) return seen ? <div className="mt-3">{seen}</div> : null;

  if (isIn(item, me.id)) {
    const ok = item.confirms[me.id];
    const many = item.people.length > 1;
    return (
      <div className="mt-4 flex flex-col gap-2 rounded-nd-md bg-nd-sunken px-4 py-3.5">
        {ok ? (
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[16px] text-nd-success-text">
            <span className="inline-flex items-center gap-1.5"><Icon icon={Check} size={15} />{many ? "내용과 적어 낸 몫을 확인했습니다" : "내용을 확인했습니다"}</span>
            <Button size="sm" variant="ghost" loading={busy === "off"} disabled={!!busy} onClick={() => act("off", () => confirmItems(data.month, [item], false), "확인을 거뒀습니다.")}>거두기</Button>
          </p>
        ) : (
          <div><Button icon={Check} loading={busy === "ok"} disabled={!!busy} onClick={() => act("ok", () => confirmItems(data.month, [item]), many ? "내용과 몫을 확인했습니다." : "내용을 확인했습니다.")}>
            {many ? `적어 낸 몫 ${item.people.map((p) => p.claim).join(" : ")}${item.other ? ` (밖 ${item.other})` : ""}에 동의합니다` : "내용이 맞습니다"}
          </Button></div>
        )}
        {!allConfirmed(item) && <WhenAll item={item} />}
        {!ok && <p className="text-[15px] leading-relaxed text-nd-fg-2">다르면 「고치기」로 바로잡거나 「이의 남기기」로 까닭을 적어 주세요.</p>}
        {seen}
      </div>
    );
  }
  const out = wasDropped(item, me.id, data.month) ? item.dropped![me.id] : undefined;
  const saw = hasSeen(item, me.id);
  return (
    <div className="mt-4 flex flex-col gap-2.5 rounded-nd-md bg-nd-sunken px-4 py-3.5">
      {out && (
        <Note tone="warning">
          {execOf(out.by)?.name ?? "다른 사람"} 님이 {when(out.at)}에 이 성과에서 {me.name} 님의 이름을 뺐습니다.{out.did && ` 적혀 있던 일은 「${out.did}」입니다.`}
        </Note>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {!out && (saw
          ? <span className="inline-flex items-center gap-1.5 text-[16px] text-nd-success-text"><Icon icon={Check} size={15} />내용과 근거를 보았습니다<Button size="sm" variant="ghost" loading={busy === "unsee"} disabled={!!busy} onClick={() => act("unsee", () => seeItem(data.month, item, false), "보았다는 표시를 거뒀습니다.")}>거두기</Button></span>
          : <Button variant="secondary" icon={Eye} loading={busy === "see"} disabled={!!busy} onClick={() => act("see", () => seeItem(data.month, item, true), "보았다고 남겼습니다.")}>내용과 근거를 보았습니다</Button>)}
        <Button variant={out ? "primary" : "ghost"} icon={UserPlus} disabled={!!busy} onClick={onJoin}>나도 함께 했습니다</Button>
        {out && <Button variant="secondary" loading={busy === "out"} disabled={!!busy} onClick={() => act("out", () => notMine(data.month, item.id), "이름이 빠진 것이 맞다고 남겼습니다.")}>빠진 것이 맞습니다</Button>}
      </div>
      {!out && !saw && <p className="text-[15px] leading-relaxed text-nd-fg-2">보았다는 표시는 점수를 바꾸지 않습니다. 사실과 다르면 「이의 남기기」를 눌러 주세요.</p>}
      {seen}
    </div>
  );
}

/** 모두 확인하면 몫이 어떻게 바뀌나 — 지금 보이는 몫과 다를 때만 */
function WhenAll({ item }: { item: ItemView }) {
  const { data, execOf } = usePerf();
  const v = item.months[data.month]?.verdict;
  const now = data.settlement.items[item.id]?.shares;
  if (!v || !now) return null;
  const then = sharesOf({ ...item, confirms: Object.fromEntries(item.people.map((p) => [p.id, 1])) }, v);
  if (item.people.every((p) => Math.round((then[p.id] ?? 0) * 100) === Math.round((now[p.id] ?? 0) * 100))) return null;
  const say = (s: Record<string, number>) => item.people.map((p) => `${execOf(p.id)?.name} ${pct(s[p.id] ?? 0, 0)}`).join(" · ");
  return <p className="text-[15px] leading-relaxed text-nd-fg-2">{item.people.length > 1 ? "모두 확인하면" : "확인하면"} {say(then)}로 나눕니다. 지금은 심사가 본 {say(now)}입니다.</p>;
}

function JoinDialog({ item, onClose }: { item: ItemView; onClose: () => void }) {
  const { data, me, closed } = usePerf();
  const { busy, act } = useAct();
  const [did, setDid] = useState("");
  const close = useGuard(did.trim().length > 0, onClose, !!busy);
  const shut = busy ? null : shutWhy(closed, item) ?? (isIn(item, me.id) ? "그 사이 함께 한 사람으로 적혔습니다. 몫이 다르면 이의를 남겨 주세요." : null);
  const short = did.trim().length < 10;
  const why = shut ?? tooLong("한 일", did, LONGEST.did) ?? (short && did.length > 0 ? "한 일을 10자 이상 적어 주세요." : null);
  return (
    <Dialog open text="large" className={WIN} onClose={close} closeOnOverlay={false} title="나도 함께 했습니다"
      description="몫은 0%로 들어갑니다. 심사 셋이 적은 일을 읽고 몫을 다시 보고, 함께 한 사람들이 비율을 고쳐 정할 수도 있습니다. 한 번 들어오면 본인만 뺄 수 있습니다."
      footer={<>{why && <Why>{why}</Why>}<Button variant="secondary" disabled={!!busy} onClick={close}>{shut ? "닫기" : "취소"}</Button><Button loading={!!busy} disabled={short || !!why} onClick={() => act("join", () => joinItem(data.month, item.id, did), "함께 한 사람으로 들어갔습니다. 심사 줄에 세웠습니다.", onClose)}>들어가고 다시 심사받기</Button></>}>
      <Field label="무엇을 함께 했나요" required hint="날짜 · 숫자 · 한 일로 적어 주세요."><Textarea rows={4} data-autofocus value={did} onChange={(e) => setDid(e.target.value)} /></Field>
    </Dialog>
  );
}
