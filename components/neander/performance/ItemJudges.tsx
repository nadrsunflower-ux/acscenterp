"use client";

// ============================================================
//  심사 셋의 판단 — 누가 몇 점을 줬고 왜 그랬는지
// ------------------------------------------------------------
//  점수에 쓰는 것은 셋의 가운데 값이고, 둘만 답했으면 점수가 낮은 쪽의 답이다. 이유 원문과 심사가 읽은 글은 열 때 따로 받고,
//  심사한 뒤에 누가 고치지 않았는지 이 브라우저가 지문을 내어 기록에 적힌 것과 견준다.
// ============================================================
import { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { Disclosure, ErrorState, Icon, InlineNotice, LoadingState, SegmentedControl, cn } from "@/components/neander/ui";
import { canonical } from "@/lib/neander/performance/chain";
import { fetchItemLog, fetchJudgement, sha256 } from "@/lib/neander/performance/client";
import type { Opinion } from "@/lib/neander/performance/model";
import { JUDGES, judgeOf } from "@/lib/neander/performance/panel";
import { BIZ_LABEL, CRITERIA, CRITERION_HINT, CRITERION_LABEL, LINK_LABEL, SIZE_STEPS, TYPE_RULE, stageText } from "@/lib/neander/performance/rules";
import type { JudgementDoc, Voice } from "@/lib/neander/performance/server/judge";
import type { ItemView } from "@/lib/neander/performance/server/service";
import { usePerf } from "./ctx";
import { monthName, num, when } from "./parts";

const WHY: [string, string][] = [["stage", "단계"], ["already", "이미 있던 몫"], ["size", "크기"], ["keep", "남는 몫"], ...CRITERIA.map((c) => [c, CRITERION_LABEL[c]] as [string, string]), ["grade", "근거"], ["shares", "사람마다의 몫"], ["biz", "사업"]];
const numberOf = (key: string) => JUDGES.findIndex((j) => j.key === key) + 1;

/** 관점마다 누가 몇 점을 줬는지 — 칸 안의 숫자는 심사 번호 */
function Matrix({ opinions, median }: { opinions: Opinion[]; median: Record<string, number> }) {
  return (
    <div role="table" aria-label="관점마다 심사 셋이 준 점수">
      <div role="row" className="grid grid-cols-[minmax(92px,1.4fr)_repeat(5,minmax(34px,1fr))] text-center text-[13px] text-nd-fg-3">
        <span role="columnheader" />
        {[1, 2, 3, 4, 5].map((n) => <span role="columnheader" key={n} className="pb-1.5">{n}점</span>)}
      </div>
      {CRITERIA.map((c) => (
        <div role="row" key={c} className="grid grid-cols-[minmax(92px,1.4fr)_repeat(5,minmax(34px,1fr))] items-center border-t border-nd-line">
          <span role="rowheader" title={CRITERION_HINT[c]} className="py-2.5 pr-2 text-[14px] leading-snug text-nd-fg">{CRITERION_LABEL[c]}</span>
          {[1, 2, 3, 4, 5].map((n) => {
            const here = opinions.filter((o) => o.ratings[c] === n);
            return (
              <span role="cell" key={n} aria-label={here.length ? `${here.map((o) => judgeOf(o.judge)?.label).join(", ")} ${n}점` : undefined} className={cn("flex h-full min-h-[40px] flex-wrap items-center justify-center gap-1 px-0.5", median[c] === n && "bg-nd-accent-soft")}>
                {here.map((o) => <span key={o.judge} className="flex h-5 w-5 items-center justify-center rounded-full bg-nd-fg-2 text-[12px] font-semibold leading-none text-white">{numberOf(o.judge)}</span>)}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** 답하지 못한 심사 — 까닭과, 맡았던 PC */
function Missed({ failed }: { failed?: JudgementDoc["failed"][number] }) {
  const { execOf } = usePerf();
  const owner = failed?.by ? execOf(failed.by) : undefined;
  return <p className="text-[14px] leading-relaxed text-nd-fg-2">이 심사는 답하지 못했습니다. {failed?.error}{owner && <span className="block text-[13px] text-nd-fg-3">{owner.name} 님의 PC가 맡았습니다.</span>}</p>;
}
function VoiceView({ v, item }: { v: Voice; item: ItemView }) {
  const { data, itemOf, execOf } = usePerf();
  const judge = judgeOf(v.judge);
  const o = v.opinion;
  const stage = stageText({ type: o.type, stageKey: o.stage, ...(o.type === "sales" && o.stage === "won" ? { deliver: o.deliver, paid: o.paid } : {}) });
  const facts: [string, string][] = [
    ["단계", stage],
    [`${monthName(data.month)} 전 단계`, o.stage0 === "none" ? "없었음" : TYPE_RULE[o.type].stages.find((s) => s.key === o.stage0)?.label ?? "없었음"],
    ...(item.qty[0]?.before > 0 && !["sales", "fund", "trust", "ops"].includes(o.type) ? [["맨 위 수량", o.counted === false ? "한 일의 양과 다름" : "한 일의 양을 나타냄"] as [string, string]] : []),
    ["크기 눈금", `${o.size}/7 · ${SIZE_STEPS[o.size]?.label ?? ""}`],
    ["근거", o.grade],
    ["사업", o.biz === item.biz ? BIZ_LABEL[o.biz] : `${BIZ_LABEL[o.biz]} (적은 것은 ${BIZ_LABEL[item.biz]})`],
    ...(TYPE_RULE[o.type].money ? [["금액 가운데 남는 몫", `${o.keep}%`] as [string, string]] : []),
  ];
  const links = Object.entries(v.reasons.links ?? {});
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[13px] text-nd-fg-3">{judge?.maker} · {v.model ?? judge?.model}{v.by && execOf(v.by) ? ` · ${execOf(v.by)!.name} 님의 PC에서 답함` : ""}{v.round > 1 ? " · 다른 심사의 이유를 읽고 다시 매긴 답" : ""}</p>
      <p className="text-[15px] leading-relaxed text-nd-fg">{v.reasons.verdict}</p>
      <dl className="flex flex-wrap gap-x-5 gap-y-1 text-[13px]">
        {facts.map(([k, x]) => <div key={k} className="flex gap-1.5"><dt className="text-nd-fg-3">{k}</dt><dd className="text-nd-fg">{x}</dd></div>)}
      </dl>
      <dl className="grid gap-x-4 gap-y-2.5 text-[14px] sm:grid-cols-[112px_minmax(0,1fr)]">
        {WHY.filter(([k]) => v.reasons.why[k]).map(([k, label]) => (
          <div key={k} className="contents">
            <dt className="text-nd-fg-3">{label}{(CRITERIA as readonly string[]).includes(k) && ` ${o.ratings[k as keyof typeof o.ratings]}/5`}</dt>
            <dd className="leading-relaxed text-nd-fg">{v.reasons.why[k]}</dd>
          </div>
        ))}
        {links.map(([id, why]) => {
          const from = data.links.find((l) => l.id === id)?.from;
          return (
            <div key={id} className="contents">
              <dt className="text-nd-fg-3">이어진 일</dt>
              <dd className="leading-relaxed text-nd-fg">「{from ? itemOf(from)?.title : "지운 연결"}」 — {LINK_LABEL[o.links[id] ?? 0]}. {why}</dd>
            </div>
          );
        })}
      </dl>
      {v.reasons.need && <p className="rounded-nd-sm bg-nd-sunken px-3 py-2 text-[14px] leading-relaxed text-nd-fg-2"><b className="font-medium text-nd-fg">이런 근거가 더 있으면</b> {v.reasons.need}</p>}
      {v.reasons.note && <p className="text-[14px] leading-relaxed text-nd-fg-2">{v.reasons.note}</p>}
      <span className="sr-only">{item.title}</span>
    </div>
  );
}

export function ItemJudges({ item }: { item: ItemView }) {
  const { data } = usePerf();
  const state = item.months[data.month];
  const [doc, setDoc] = useState<JudgementDoc | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** 기록에 적힌 지문과 같은가 — 견줄 줄을 아직 찾지 못했으면 비어 있다 */
  const [sealed, setSealed] = useState<boolean>();
  const [pick, setPick] = useState<string>(JUDGES[0].key);
  useEffect(() => {
    let gone = false;
    setDoc(null);
    setError(null);
    setSealed(undefined);
    fetchJudgement(state.judgementId).then(async ({ judgement }) => {
      if (gone) return;
      setDoc(judgement);
      const [log, mine] = await Promise.all([fetchItemLog(item.id).catch(() => null), sha256(canonical(judgement))]);
      const kept = log?.rows.find((x) => x.data?.judgement === state.judgementId)?.data?.record;
      if (!gone && kept) setSealed(kept === mine);
    }).catch((e) => !gone && setError(e instanceof Error ? e.message : "불러오지 못했습니다."));
    return () => void (gone = true);
  }, [state.judgementId, item.id]);
  const v = state.verdict;
  const last = doc ? Math.max(...doc.voices.map((x) => x.round)) : 1;
  const voice = doc?.voices.find((x) => x.judge === pick && x.round === last);
  const first = doc?.voices.filter((x) => x.round === 1) ?? [];
  return (
    <div className="flex flex-col gap-5">
      <div>
        <p className="mb-3 text-[14px] leading-relaxed text-nd-fg-2">
          동그라미 안의 숫자가 심사 번호입니다. {state.opinions.length < JUDGES.length ? "심사 하나가 답하지 못해, 답한 둘 가운데 점수가 낮은 쪽의 답을 썼습니다. 파란 칸이 그 답입니다." : "파란 칸이 점수에 쓴 가운데 값입니다."} 심사마다 혼자 계산했다면 {JUDGES.filter((j) => v.solo[j.key] !== undefined).map((j) => `${j.label} ${num(v.solo[j.key])}점`).join(", ")}이었습니다.
          {state.rounds > 1 && " 처음에 의견이 크게 갈려, 누구인지 모르는 채로 서로의 이유를 읽고 한 번 더 매겼습니다."}
        </p>
        <Matrix opinions={state.opinions} median={v.ratings} />
      </div>
      {error ? <ErrorState description={error} /> : !doc ? <LoadingState size="block" label="심사 이유를 불러오는 중…" /> : (
        <>
          {!!doc.helps?.length && <InlineNotice tone="neutral">{monthName(data.month)}에는 새로 이은 도움 {doc.helps.length}건의 세기만 심사에 물었습니다. 나머지는 {monthName(state.from ?? data.month)}에 한 판단 그대로입니다.</InlineNotice>}
          {sealed === false && <InlineNotice tone="danger">이 심사 글이 기록에 남은 지문과 다릅니다. 심사한 뒤에 누가 고쳤을 수 있으니, 네 사람에게 알리고 확정을 멈춰 주세요.</InlineNotice>}
          <div>
            <SegmentedControl ariaLabel="심사 고르기" value={pick} onChange={setPick} options={JUDGES.map((j) => ({ value: j.key, label: `${j.label} · ${j.maker}` }))} className="mb-3 max-w-full overflow-x-auto" />
            {voice ? <VoiceView v={voice} item={item} /> : <Missed failed={doc.failed.find((f) => f.judge === pick)} />}
          </div>
          {last > 1 && (
            <Disclosure title="다시 매기기 전의 답" description="의견이 갈렸던 첫 번째 답입니다">
              <ul className="flex flex-col gap-2 text-[14px] leading-relaxed text-nd-fg">{first.map((x) => <li key={x.judge}><b className="font-medium">{judgeOf(x.judge)?.label}</b> {x.reasons.verdict}</li>)}</ul>
            </Disclosure>
          )}
          <Disclosure title="심사가 읽은 글" description="이름을 가린 채 이 글만 보고 매겼습니다" meta={when(doc.at)}>
            <pre className="nd-scroll max-h-[420px] overflow-auto whitespace-pre-wrap break-words font-sans text-[13px] leading-relaxed text-nd-fg-2">{doc.brief}</pre>
          </Disclosure>
          {sealed && <p className="flex items-center gap-1.5 text-[13px] text-nd-fg-3"><Icon icon={ShieldCheck} size={14} className="shrink-0 text-nd-success" />심사한 뒤에 바뀌지 않았습니다. 이 브라우저가 낸 지문이 기록에 적힌 것과 같습니다.</p>}
        </>
      )}
    </div>
  );
}
