"use client";

// ============================================================
//  탭 위에 늘 보이는 줄 — 지금 무엇이 도는가, 무엇을 눌러야 하는가
// ============================================================
import { useEffect, useState } from "react";
import { ChevronDown, ChevronUp, Gavel, LockOpen } from "lucide-react";
import { Button, Card, Collapse, Icon, Spinner, cn } from "@/components/neander/ui";
import { openToAll } from "@/lib/neander/performance/client";
import { itemNo } from "@/lib/neander/performance/model";
import { JUDGES } from "@/lib/neander/performance/panel";
import { ableOf, haltText } from "@/lib/neander/performance/pcs";
import { inMonth, restsUntil, useBeat, usePerf } from "./ctx";
import { AddPcButton } from "./JudgePcs";
import { Lamps, Note, hourText, jobText, useAsk } from "./parts";

/** 서버와 방금 맞춰 봤다는 표시 */
export function Beat() {
  const at = useBeat();
  const [, tick] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => window.clearInterval(t);
  }, []);
  if (!at) return null;
  const ago = Math.max(0, Math.round((Date.now() - Math.abs(at)) / 1000));
  const off = at < 0;
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap text-[15px] text-nd-fg-2">
      <span aria-hidden className="relative flex h-2 w-2">
        {!off && <span className="absolute inset-0 animate-ping rounded-full bg-nd-success/60 motion-reduce:hidden" />}
        <span className={cn("relative h-2 w-2 rounded-full", off ? "bg-nd-warning" : "bg-nd-success")} />
      </span>
      {off ? "연결이 끊겨 다시 잇는 중" : `실시간 · ${ago < 2 ? "방금" : ago < 60 ? `${ago}초 전` : `${Math.floor(ago / 60)}분 전`} 확인`}
    </span>
  );
}

export function LiveStrip() {
  const { data, active, waiting, resting, short, stop, auditStop, audit, judge, openItem, closed } = usePerf();
  const { auditing, auditError } = data;
  const auditLeft = data.needsAudit && !active.length && !waiting.length;
  // 바로 심사하는 횟수를 다 써서 내일 다시 심사하는 것 — 답하지 못한 심사를 잠깐 쉬었다 부르는 것은 저절로 끝나므로 말하지 않는다. 그때가 지난 것은 곧 새 자료가 온다
  const later = resting.filter((i) => i.dirty && restsUntil(i));
  if (closed || (!active.length && !waiting.length && !auditing && !auditLeft && !later.length && !short.length)) return null;
  const all = data.items.filter((i) => inMonth(i, data.month));
  const done = all.filter((i) => i.months[data.month] && !i.dirty && !active.includes(i)).length;
  const now = active.filter((i) => i.job!.step !== "queued");
  /** 부를 PC 가 없어 줄에 서 있기만 하다 */
  const held = active.length > 0 && !now.length && !!stop;
  // 끊긴 심사가 있으면 가장 많은 까닭 하나를 보인다
  const whys = waiting.flatMap((i) => (i.job?.step === "failed" && i.job.error ? [i.job.error] : []));
  const why = [...new Set(whys)].sort((a, b) => whys.filter((x) => x === b).length - whys.filter((x) => x === a).length)[0];
  // 답하지 못한 심사 가운데 지금도 부를 수 없는 것 — 부를 수 있게 됐으면 곧 저절로 돈다
  const out = JUDGES.filter((j) => short.some((i) => i.job!.need!.includes(j.key)) && !ableOf(data.pcs, j.tool).length);
  return (
    <Card className="mb-4" padding="sm">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <p role="status" className="flex min-w-0 items-center gap-2.5 text-[17px] font-medium text-nd-fg">
          {((active.length > 0 && !held) || auditing) && <Spinner size={16} className="shrink-0 text-nd-accent" />}
          {held ? `심사할 성과 ${active.length}건이 줄에서 기다립니다.`
            : active.length ? `심사 셋이 읽고 있습니다. ${all.length}건 가운데 ${done}건을 마쳤습니다.`
              : auditing ? "심사가 끝나 감사 셋이 한 달 치 전체를 훑고 있습니다. 1분쯤 걸립니다."
                : waiting.length ? `심사가 필요한 성과가 ${waiting.length}건 있습니다.`
                  : auditLeft ? (auditError ? "감사를 마치지 못했습니다." : auditStop ? "심사가 끝났고 감사가 기다립니다." : "심사가 끝나 곧 감사를 시작합니다.")
                    : later.length ? `내용이 바뀐 성과 ${later.length}건이 다시 심사받을 때를 기다립니다.`
                      : `${short.length}건은 심사 둘의 답으로 먼저 점수를 냈습니다.`}
        </p>
        <div className="flex flex-wrap gap-2">
          {stop && !data.pcs.some((p) => p.judge) && <AddPcButton variant="primary" />}
          {waiting.length > 0 && <Button size="sm" icon={Gavel} variant={active.length || stop ? "secondary" : "primary"} onClick={() => void judge(waiting.map((i) => i.id))}>{active.length ? `나머지 ${waiting.length}건도 심사하기` : `${waiting.length}건 심사하기`}</Button>}
          {auditLeft && !auditing && auditError && <Button size="sm" icon={Gavel} onClick={() => void audit()}>감사 다시 하기</Button>}
        </div>
      </div>
      {held && <p className="mt-2 text-[15px] leading-relaxed text-nd-fg-2">{stop} 지금 점수와 금액은 그대로 볼 수 있습니다.</p>}
      {auditLeft && !auditing && !auditError && auditStop && <p className="mt-2 text-[15px] leading-relaxed text-nd-fg-2">{auditStop}</p>}
      {(why || (auditLeft && auditError)) && <p className="mt-2 text-[15px] leading-relaxed text-nd-warning-text">{why ? `${whys.length}건은 심사가 끊겼습니다. ${why}` : auditError}</p>}
      {later.length > 0 && <p className="mt-2 text-[15px] leading-relaxed text-nd-fg-2">{later.length}건은 바로 심사하는 횟수를 다 써서 {hourText(Math.min(...later.map(restsUntil)))}부터 다시 심사합니다. 그때까지는 지금 점수로 가고, 확정은 심사가 끝난 뒤에 할 수 있습니다.</p>}
      {short.length > 0 && out.length > 0 && <p className="mt-2 text-[15px] leading-relaxed text-nd-fg-2">{short.length}건은 {out.map((j) => `${j.label}(${haltText(data.pcs, j.tool)})`).join(", ")}의 답을 기다립니다. 부를 수 있게 되면 그 심사만 불러 점수를 다시 내고, 기다리는 동안에도 확정할 수 있습니다.</p>}
      {active.length > 0 && !held && (
        <>
          <div aria-hidden className="mt-3 h-1.5 overflow-hidden rounded-full bg-nd-fg/[.08]"><span className="block h-full rounded-full bg-nd-accent transition-[width] duration-700 ease-nd motion-reduce:transition-none" style={{ width: `${(done / Math.max(1, all.length)) * 100}%` }} /></div>
          {now.length > 0 && (
            <ul className="mt-3 grid gap-x-6 gap-y-1.5 lg:grid-cols-3">
              {now.slice(0, 6).map((i) => (
                <li key={i.id} className="min-w-0">
                  <button type="button" onClick={() => openItem(i.id)} className="flex w-full min-w-0 items-center gap-2.5 rounded-nd-sm py-0.5 text-left text-[15px] hover:underline">
                    <Lamps job={i.job!} />
                    <span className="min-w-0 flex-1 truncate text-nd-fg"><span className="text-nd-fg-2">{itemNo(i)}</span> {i.title}</span>
                    <span className="sr-only">{jobText(i.job!)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Card>
  );
}

/** 그 달을 시작하며 남긴 안내 — 첫 문장만 보이고, 나머지는 눌러서 한 문장에 한 줄씩 읽는다. 금액이 화면 아래로 밀리지 않게 */
export function MonthNotice() {
  const { data, closed } = usePerf();
  const [open, setOpen] = useState(false);
  if (!data.doc.notice || closed) return null;
  const [first, ...rest] = data.doc.notice.replace(/([.?!])\s+/g, "$1\n").split("\n").filter(Boolean);
  return (
    <div className="mb-4 rounded-nd-lg border border-nd-border bg-nd-content px-5 py-3.5">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-1">
        <p className="min-w-0 text-[16px] font-semibold leading-relaxed text-nd-fg">{first}</p>
        {rest.length > 0 && <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="inline-flex shrink-0 items-center gap-1 text-[16px] font-semibold leading-relaxed text-nd-accent-strong hover:underline">{open ? "접기" : "자세히"}<Icon icon={open ? ChevronUp : ChevronDown} size={18} /></button>}
      </div>
      <Collapse open={open}>
        <ul className="mt-1.5 flex max-w-[86ch] list-disc flex-col gap-1 pl-5 text-[16px] leading-relaxed text-nd-fg-2 marker:text-nd-fg-4">{rest.map((x) => <li key={x}>{x}</li>)}</ul>
      </Collapse>
    </div>
  );
}

/** 아직 네 사람에게 열지 않았을 때 — 먼저 보는 사람만 들어와 있다 */
export function PreviewBar() {
  const { data, me, run } = usePerf();
  const confirm = useAsk();
  if (!data.preview) return null;
  const rest = data.execs.filter((e) => e.id !== me.id).map((e) => e.name).join(" · ");
  const open = async () => {
    const ok = await confirm({ title: "네 사람에게 열까요?", message: `${rest} 님도 성과와 점수, 나뉘는 금액, 심사 이유를 모두 보게 됩니다. 다시 닫을 수는 없습니다.`, confirmLabel: "네 사람에게 열기" });
    if (ok) await run(() => openToAll(), "네 사람 모두에게 열었습니다.");
  };
  return (
    <Note tone="accent" className="mb-4 items-center" action={<Button size="sm" icon={LockOpen} onClick={() => void open()}>네 사람에게 열기</Button>}>
      지금은 {me.name} 님만 볼 수 있습니다. 적힌 내용이 맞는지 먼저 보고 열어 주세요.
    </Note>
  );
}
