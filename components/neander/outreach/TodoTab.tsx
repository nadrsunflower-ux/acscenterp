"use client";

// 할 일 — 우선순위 A 먼저, 나머지 캠페인은 접어 둔다. 기한이 있는 것은 모두 여기로 모인다
import { useMemo, useState } from "react";
import { MailCheck, Plus, X } from "lucide-react";
import { Badge, Button, Card, Checkbox, Disclosure, IconButton, Input, SectionHeader, cn, useStickyState } from "@/components/neander/ui";
import { relDay } from "@/components/neander/clients/parts";
import { useAppData } from "@/components/neander/app-data";
import { addDays, kstDate } from "@/lib/neander/clients/model";
import { CONSENT_KIND_LABEL, METHOD_LABEL, campaignsDue, consentTodos, followUps, placeKey, wasSent, type CampaignDue, type CheckItem } from "@/lib/neander/outreach/model";
import { addConsent, addSends, deleteCheck, saveCheck } from "@/lib/neander/outreach/client";
import { SendLine } from "./SendLine";
import { CampaignStatusBadge, Legal, PriorityBadge, VerdictBadge, dayText, personOf, placeVerdict, useOutreach } from "./parts";

const DEADLINE_DAYS = 30;

const Block = ({ title, count, hint, empty, children }: { title: string; count: number; hint?: string; empty: string; children: React.ReactNode }) => (
  <Card padding="none" as="section" aria-label={title}>
    <div className="px-5 pt-4"><SectionHeader size="lg" title={<>{title} <span className="text-nd-fg-3">{count}</span></>} hint={hint} /></div>
    {count ? <ul className="divide-y divide-nd-line border-t border-nd-line">{children}</ul> : <p className="px-5 pb-4 text-[14px] text-nd-fg-3">{empty}</p>}
  </Card>
);

export function TodoTab() {
  const o = useOutreach();
  const { data, year } = o;
  const { today } = data;
  const [restOpen, setRestOpen] = useStickyState("outreach.todo.rest", false, (v) => typeof v === "boolean");

  const due = useMemo(() => campaignsDue(data.campaigns, data.sends, today), [data, today]);
  const dueA = due.filter((d) => d.campaign.priority === "A");
  const dueRest = due.filter((d) => d.campaign.priority !== "A");
  const late = dueRest.filter((d) => d.late).length;
  const follow = useMemo(() => {
    const stopped = new Set(data.places.filter((p) => p.emails.some((e) => e.verdict.code === "refused")).map((p) => p.key));
    for (const s of data.sends) if (s.status === "refused") stopped.add(placeKey(s));
    return followUps(data.campaigns, data.sends, today, { answered: new Set(Object.keys(data.answered)), stopped });
  }, [data, today]);
  const answered = data.sends.filter((s) => data.answered[s.id]);
  const limit = addDays(today, DEADLINE_DAYS);
  const deadline = data.places.filter((p) => p.trade?.kind === "ended" && p.trade.until! <= limit && !p.emails.some((e) => ["consent", "refused"].includes(e.verdict.code))).sort((a, b) => a.trade!.until!.localeCompare(b.trade!.until!));
  const consents = consentTodos(data.consents, today);
  const topA = data.campaigns.filter((c) => c.year === year && c.priority === "A").sort((a, b) => (a.send1 ?? "9").localeCompare(b.send1 ?? "9"));

  return (
    <div className="flex flex-col gap-5">
      {topA.length > 0 && (
        <section aria-label={`${year}년 우선순위 A`}>
          <SectionHeader size="lg" title={`${year}년에 꼭 보낼 A ${topA.length}개`} hint="보내는 날 차례" />
          <ul className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(155px,1fr))]">
            {topA.map((c) => {
              const mine = data.sends.filter((s) => s.campaignId === c.id && s.step === 1);
              const closed = c.status === "done" || c.status === "skipped";
              return (
                <li key={c.id}>
                  <button type="button" onClick={() => o.openCampaign(c.id)} className={cn("nd-surface flex h-full w-full flex-col items-start gap-1.5 rounded-nd-lg px-4 py-3.5 text-left hover:bg-nd-sunken", closed && "opacity-60")}>
                    <span className="text-[14px] font-semibold text-nd-accent-strong">{dayText(c.send1, today)}{!closed && c.send1 && <span className="ml-1.5 font-normal text-nd-fg-2">{relDay(c.send1, today)}</span>}</span>
                    <span className="text-[15px] font-semibold leading-snug text-nd-fg">{c.season}</span>
                    <span className="mt-auto flex flex-wrap items-center gap-2 pt-1 text-[13px] text-nd-fg-2"><CampaignStatusBadge value={c.status} />{mine.length ? `받는 곳 ${mine.length} · 보냄 ${mine.filter(wasSent).length}` : "받는 곳 미정"}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <Block title="14일 안에 보낼 캠페인" hint="날짜가 지났는데 안 보낸 것도 함께" count={dueA.length} empty={dueRest.length ? "우선순위 A는 없습니다. B · C는 아래에 접어 두었습니다." : "14일 안에 보낼 캠페인이 없습니다."}>
        {dueA.map((d) => <DueLine key={d.campaign.id} due={d} />)}
      </Block>
      {dueRest.length > 0 && (
        <Disclosure title={`B · C 캠페인 ${dueRest.length}개`} description={late ? `${late}개는 날짜가 지났습니다` : "14일 안에 보낼 것"} open={restOpen} onOpenChange={setRestOpen} bodyClassName="px-0 py-0">
          <ul className="divide-y divide-nd-line">{dueRest.map((d) => <DueLine key={d.campaign.id} due={d} />)}</ul>
        </Disclosure>
      )}

      {answered.length > 0 && <Block title="연락이 온 곳" hint="상태를 바꿔 주세요" count={answered.length} empty="">{answered.map((s) => <SendLine key={s.id} send={s} />)}</Block>}

      <Block title="2차 연락할 곳" hint="1차를 보냈고 답이 없는 곳만 · 2차까지 보냈으면 더 권하지 않습니다" count={follow.length} empty="2차로 연락할 곳이 없습니다.">
        {follow.map((f) => f.second ? <SendLine key={f.first.id} send={f.second} /> : (
          <li key={f.first.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5 text-[14px]">
            <DayTag date={f.date} today={today} />
            <button type="button" className="font-medium hover:underline" onClick={() => o.openPlace(placeKey(f.first))}>{o.placeOf(placeKey(f.first))?.name ?? "지워진 곳"}</button>
            <span className="min-w-0 flex-1 basis-[14rem] text-nd-fg-2">{f.campaign.code} {f.campaign.season} · 1차 {dayText(f.first.sentDate, today)} {METHOD_LABEL[f.first.method]}</span>
            <Button size="sm" variant="soft" icon={Plus} onClick={() => o.run(() => addSends(f.campaign.id, [placeKey(f.first)], 2, f.first.method), "2차 기록을 「보낼 예정」으로 만들었습니다.")}>2차 준비</Button>
          </li>
        ))}
      </Block>

      <Block title="메일 가능 기한이 30일 안에 끝나는 거래처" hint="거래가 끝난 지 6개월" count={deadline.length} empty="30일 안에 기한이 끝나는 거래처가 없습니다.">
        {deadline.map((p) => {
          const v = placeVerdict(p);
          return (
            <li key={p.key} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5 text-[14px]">
              <DayTag date={p.trade!.until!} today={today} suffix="까지" />
              <button type="button" className="font-medium hover:underline" onClick={() => o.openPlace(p.key)}>{p.name}</button>
              <span className="min-w-0 flex-1 basis-[14rem] text-nd-fg-2">{p.trade!.code} {p.trade!.name} · {dayText(p.trade!.end, today)} 끝남</span>
              {v ? <VerdictBadge value={v} /> : <Badge size="lg">메일 주소 없음</Badge>}
            </li>
          );
        })}
      </Block>

      {consents.length > 0 && (
        <Block title="수신 동의 · 거부 처리" hint="처리 결과는 14일 안에 알리고, 동의는 2년마다 다시 확인합니다" count={consents.length} empty="">
          {consents.map((t) => (
            <li key={`${t.kind}-${t.event.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5 text-[14px]">
              <DayTag date={t.due} today={today} suffix="까지" />
              <span className="break-all font-medium">{t.event.address}</span>
              <span className="min-w-0 flex-1 basis-[14rem] text-nd-fg-2">{t.kind === "notice" ? `${t.event.date} ${CONSENT_KIND_LABEL[t.event.kind]} — 처리 결과를 알려 주세요` : `${t.event.date} 동의 — 다시 확인해 주세요`}</span>
              {t.kind === "notice"
                ? <Button size="sm" variant="soft" icon={MailCheck} onClick={() => o.run(() => addConsent({ kind: "notice", address: t.event.address, refId: t.event.id }), "알린 날을 남겼습니다.")}>알렸습니다</Button>
                : <Button size="sm" variant="soft" onClick={() => o.openConsent({ address: t.event.address, kind: "reconfirm" })}>재확인 기록</Button>}
            </li>
          ))}
        </Block>
      )}

      <Checklist />
      <Legal />
    </div>
  );
}

function DayTag({ date, today, suffix }: { date: string; today: string; suffix?: string }) {
  const tone = date < today ? "danger" : date === today ? "warning" : "info";
  return <Badge size="lg" dot tone={tone}>{dayText(date, today)}{suffix} · {relDay(date, today)}</Badge>;
}

function DueLine({ due: d }: { due: CampaignDue }) {
  const o = useOutreach();
  const { members } = useAppData();
  const c = d.campaign;
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5 text-[14px]">
      <DayTag date={d.date} today={o.data.today} />
      <PriorityBadge value={c.priority} />
      <button type="button" className="font-medium hover:underline" onClick={() => o.openCampaign(c.id)}>{c.season}</button>
      <span className="min-w-0 flex-1 basis-[14rem] text-nd-fg-2">
        {d.waiting + d.sent === 0 ? "받는 곳을 아직 고르지 않았습니다" : `남은 곳 ${d.waiting}${d.sent ? ` · 보낸 곳 ${d.sent}` : ""}`} · {c.methods.map((m) => METHOD_LABEL[m]).join(", ")}
        {c.assigneeId && ` · ${members.find((m) => m.id === c.assigneeId)?.name ?? ""}`}
      </span>
      <CampaignStatusBadge value={c.status} />
    </li>
  );
}

function Checklist() {
  const o = useOutreach();
  const [text, setText] = useState("");
  const [due, setDue] = useState("");
  const list = o.data.checklist;
  const open = list.filter((c) => !c.done);
  const done = list.filter((c) => c.done);
  const add = async () => {
    if (!text.trim()) return;
    if (await o.run(() => saveCheck(null, { text, due: due || undefined }, o.year))) {
      setText("");
      setDue("");
    }
  };
  return (
    <Card padding="none" as="section" aria-label="준비할 일">
      <div className="px-5 pt-4"><SectionHeader size="lg" title={<>준비할 일 <span className="text-nd-fg-3">{open.length}</span></>} hint="보내기 전에 갖춰야 할 것" /></div>
      <ul className="divide-y divide-nd-line border-t border-nd-line">{[...open, ...done].map((c) => <CheckLine key={c.id} item={c} />)}</ul>
      <form className="flex flex-wrap items-center gap-2 border-t border-nd-line px-5 py-3.5" onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <Input size="sm" className="min-w-[12rem] flex-1 basis-[16rem]" aria-label="새 준비할 일" placeholder="할 일 더하기" value={text} onChange={(e) => setText(e.target.value)} />
        <Input size="sm" type="date" className="w-[9.5rem]" aria-label="기한" value={due} onChange={(e) => setDue(e.target.value)} />
        <Button size="sm" variant="secondary" icon={Plus} type="submit" disabled={!text.trim()}>더하기</Button>
      </form>
    </Card>
  );
}

function CheckLine({ item: c }: { item: CheckItem }) {
  const o = useOutreach();
  const { members } = useAppData();
  const [text, setText] = useState<string | null>(null);
  const late = !c.done && !!c.due && c.due < o.data.today;
  return (
    <li className="flex flex-wrap items-start gap-x-3 gap-y-2 px-5 py-3.5 text-[14px]">
      <Checkbox className="mt-1" aria-label={`${c.text} 끝냄`} checked={c.done} onChange={(e) => o.run(() => saveCheck(c.id, { done: e.target.checked }))} />
      <div className="min-w-0 flex-1 basis-[16rem]">
        {text === null ? (
          <button type="button" className={cn("text-left leading-relaxed", c.done && "text-nd-fg-3 line-through")} title="눌러서 고치기" onClick={() => setText(c.text)}>{c.text}</button>
        ) : (
          <Input size="sm" className="w-full" autoFocus aria-label="할 일 고치기" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") setText(null); }}
            onBlur={() => { const t = text.trim(); setText(null); if (t && t !== c.text) void o.run(() => saveCheck(c.id, { text: t })); }} />
        )}
        {c.done && c.doneAt && <p className="text-[13px] text-nd-fg-3">{kstDate(c.doneAt)} {personOf(c.doneBy, members)} 끝냄</p>}
      </div>
      {!c.done && <Input size="sm" type="date" className={cn("w-[9.5rem]", late && "text-nd-danger-text")} aria-label="기한" value={c.due ?? ""} onChange={(e) => o.run(() => saveCheck(c.id, { due: e.target.value }))} />}
      <IconButton size="sm" icon={X} label="할 일 지우기" onClick={() => o.run(() => deleteCheck(c.id), "지웠습니다.")} />
    </li>
  );
}
