"use client";

// ============================================================
//  심사 셋의 판단 — 누가 몇 점을 줬고 왜 그랬는지
// ------------------------------------------------------------
//  점수에 쓰는 것은 셋의 가운데 값이고, 둘만 답했으면 점수가 낮은 쪽의 답이다. 이유 원문과 심사가 읽은 글은 열 때 따로 받고,
//  심사한 뒤에 누가 고치지 않았는지 이 브라우저가 지문을 내어 기록에 적힌 것과 견준다.
// ============================================================
import { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { Disclosure, ErrorState, Icon, LoadingState, SegmentedControl } from "@/components/neander/ui";
import { canonical } from "@/lib/neander/performance/chain";
import { fetchItemLog, fetchJudgement, sha256 } from "@/lib/neander/performance/client";
import { JUDGES, judgeOf } from "@/lib/neander/performance/panel";
import { BIZ_LABEL, CRITERIA, CRITERION_HINT, CRITERION_LABEL, GRADE_LABEL, LINK_LABEL, SIZE_STEPS, TYPE_RULE, stageText } from "@/lib/neander/performance/rules";
import type { JudgementDoc, Voice } from "@/lib/neander/performance/server/judge";
import type { ItemView } from "@/lib/neander/performance/server/service";
import { usePerf } from "./ctx";
import { FOLD, Note, monthName, pts, when } from "./parts";

/** 이유를 적은 칸의 차례와 이름 */
const WHY: [string, string][] = [["stage", "단계"], ["already", "이미 있던 몫"], ["size", "크기"], ["keep", "남는 몫"], ...CRITERIA.map((c) => [c, CRITERION_LABEL[c]] as [string, string]), ["grade", "근거"], ["shares", "사람마다의 몫"], ["biz", "사업"]];

/** 관점마다 심사 셋이 준 점수와 계산에 쓴 값. 맨 아래 줄은 그 심사 혼자 매겼다면 나왔을 점수 */
function Ratings({ item }: { item: ItemView }) {
  const { data } = usePerf();
  const { opinions, verdict: v } = item.months[data.month];
  const line = "border-t border-nd-line [&>*]:px-0 [&>*]:py-2.5";
  return (
    <table className="w-full table-fixed text-right text-[16px] text-nd-fg">
      <thead>
        <tr className="align-bottom text-[15px] leading-snug text-nd-fg-2 [&>th]:px-0 [&>th]:pb-2 [&>th]:font-normal">
          <th className="w-[30%]"><span className="sr-only">관점</span></th>
          {JUDGES.map((j) => <th key={j.key}><span className="block text-[16px] font-semibold text-nd-fg">{j.label}</span><span className="max-sm:hidden">{j.maker}</span></th>)}
          <th className="text-[16px] !font-bold text-nd-fg"><span className="max-sm:hidden">점수에 </span>쓴 값</th>
        </tr>
      </thead>
      <tbody>
        {CRITERIA.map((c) => (
          <tr key={c} className={line}>
            <th scope="row" title={CRITERION_HINT[c]} className="pr-2 text-left font-medium leading-snug">{CRITERION_LABEL[c]}</th>
            {JUDGES.map((j) => <td key={j.key} className="nd-num text-nd-fg-2">{opinions.find((o) => o.judge === j.key)?.ratings[c] ?? "–"}</td>)}
            <td className="nd-num text-[17px] font-extrabold">{v.ratings[c]}</td>
          </tr>
        ))}
        <tr className={line}>
          <th scope="row" className="pr-2 text-left font-medium leading-snug">혼자 매겼다면</th>
          {JUDGES.map((j) => <td key={j.key} className="nd-num text-nd-fg-2">{v.solo[j.key] === undefined ? "–" : pts(v.solo[j.key])}</td>)}
          <td />
        </tr>
      </tbody>
    </table>
  );
}

/** 답하지 못한 심사 — 까닭과, 맡았던 PC */
function Missed({ failed }: { failed?: JudgementDoc["failed"][number] }) {
  const { execOf } = usePerf();
  const owner = failed?.by ? execOf(failed.by) : undefined;
  return <p className="text-[16px] leading-relaxed text-nd-fg-2">이 심사는 답하지 못했습니다. {failed?.error}{owner && <span className="block text-[15px]">{owner.name} 님의 PC가 맡았습니다.</span>}</p>;
}
/** 심사 하나의 답 — 결론 아래로, 판단한 것마다 「무엇으로 보았나」 를 굵게 적고 그 까닭을 잇는다 */
function VoiceView({ v, item }: { v: Voice; item: ItemView }) {
  const { data, itemOf, execOf } = usePerf();
  const judge = judgeOf(v.judge);
  const o = v.opinion;
  const before = o.stage0 === "none" ? undefined : TYPE_RULE[o.type].stages.find((s) => s.key === o.stage0)?.label;
  const counts = item.qty[0]?.before > 0 && !["sales", "fund", "trust", "ops"].includes(o.type);
  const said: Record<string, string | undefined> = {
    stage: `${stageText({ type: o.type, stageKey: o.stage, ...(o.type === "sales" && o.stage === "won" ? { deliver: o.deliver, paid: o.paid } : {}) })}${before ? ` (${monthName(data.month)} 전에는 ${before})` : ""}`,
    size: `${o.size}/7 · ${SIZE_STEPS[o.size]?.label ?? ""}${counts ? ` · 맨 위 수량은 한 일의 양${o.counted === false ? "과 다름" : "을 나타냄"}` : ""}`,
    keep: TYPE_RULE[o.type].money ? `${o.keep}%` : undefined,
    grade: `${o.grade} · ${GRADE_LABEL[o.grade]}`,
    shares: item.people.length > 1 ? item.people.map((p) => `${execOf(p.id)?.name ?? "알 수 없음"} ${Math.round(o.shares[p.id] ?? 0)}%`).join(" · ") : undefined,
    biz: o.biz === item.biz ? BIZ_LABEL[o.biz] : `${BIZ_LABEL[o.biz]} (적은 것은 ${BIZ_LABEL[item.biz]})`,
    ...Object.fromEntries(CRITERIA.map((c) => [c, `${o.ratings[c]}점`])),
  };
  const rows = [
    ...WHY.map(([k, label]) => ({ key: k, label, said: said[k], why: v.reasons.why[k] })),
    ...Object.entries(v.reasons.links ?? {}).map(([id, why]) => {
      const from = data.links.find((l) => l.id === id)?.from;
      return { key: id, label: "이어진 일", said: `「${from ? itemOf(from)?.title : "지운 연결"}」 ${LINK_LABEL[o.links[id] ?? 0]}`, why };
    }),
  ].filter((r) => r.said || r.why);
  return (
    <div>
      <p className="text-[15px] text-nd-fg-2">{judge?.maker} · {v.model ?? judge?.model}{v.by && execOf(v.by) ? ` · ${execOf(v.by)!.name} 님의 PC에서 답함` : ""}{v.round > 1 ? " · 다른 심사의 이유를 읽고 다시 매긴 답" : ""}</p>
      <p className="mt-1.5 text-[17px] font-semibold leading-relaxed text-nd-fg">{v.reasons.verdict}</p>
      <dl className="mt-3 text-[16px] leading-relaxed">
        {rows.map((r) => (
          <div key={r.key} className="grid gap-x-4 border-t border-nd-line py-2.5 sm:grid-cols-[132px_minmax(0,1fr)]">
            <dt className="text-nd-fg-2">{r.label}</dt>
            <dd className="text-nd-fg">{r.said && <b className="mr-2 font-bold">{r.said}</b>}{r.why}</dd>
          </div>
        ))}
      </dl>
      {v.reasons.need && <p className="mt-2 rounded-nd-md bg-nd-sunken px-4 py-3 text-[16px] leading-relaxed text-nd-fg"><b className="font-bold">이런 근거가 더 있으면</b> {v.reasons.need}</p>}
      {v.reasons.note && <p className="mt-3 text-[16px] leading-relaxed text-nd-fg-2">{v.reasons.note}</p>}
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
  const last = doc ? Math.max(...doc.voices.map((x) => x.round)) : 1;
  const voice = doc?.voices.find((x) => x.judge === pick && x.round === last);
  const first = doc?.voices.filter((x) => x.round === 1) ?? [];
  return (
    <div className="flex flex-col gap-7">
      <div>
        <p className="mb-4 text-[16px] leading-relaxed text-nd-fg-2">
          관점마다 5점 만점입니다. {state.opinions.length < JUDGES.length ? "심사 하나가 답하지 못해, 답한 둘 가운데 점수가 낮은 쪽의 답을 썼습니다." : "셋이 준 점수의 가운데 값을 씁니다."}
          {state.rounds > 1 && " 처음에 의견이 크게 갈려, 누구인지 모르는 채로 서로의 이유를 읽고 한 번 더 매겼습니다."}
        </p>
        <Ratings item={item} />
      </div>
      {error ? <ErrorState description={error} /> : !doc ? <LoadingState size="block" label="심사 이유를 불러오는 중…" /> : (
        <>
          {!!doc.helps?.length && <Note tone="neutral">{monthName(data.month)}에는 새로 이은 도움 {doc.helps.length}건의 세기만 심사에 물었습니다. 나머지는 {monthName(state.from ?? data.month)}에 한 판단 그대로입니다.</Note>}
          {sealed === false && <Note tone="danger">이 심사 글이 기록에 남은 지문과 다릅니다. 심사한 뒤에 누가 고쳤을 수 있으니, 네 사람에게 알리고 확정을 멈춰 주세요.</Note>}
          <div>
            <SegmentedControl ariaLabel="심사 고르기" value={pick} onChange={setPick} options={JUDGES.map((j) => ({ value: j.key, label: <>{j.label}<span className="max-sm:hidden"> · {j.maker}</span></> }))} className="mb-4 max-w-full overflow-x-auto" />
            {voice ? <VoiceView v={voice} item={item} /> : <Missed failed={doc.failed.find((f) => f.judge === pick)} />}
          </div>
          {last > 1 && (
            <Disclosure className={FOLD} title="다시 매기기 전의 답" description="의견이 갈렸던 첫 번째 답입니다">
              <ul className="flex flex-col gap-2 text-[16px] leading-relaxed text-nd-fg">{first.map((x) => <li key={x.judge}><b className="font-medium">{judgeOf(x.judge)?.label}</b> {x.reasons.verdict}</li>)}</ul>
            </Disclosure>
          )}
          <Disclosure className={FOLD} title="심사가 읽은 글" description="이름을 가린 채 이 글만 보고 매겼습니다" meta={when(doc.at)}>
            <pre className="nd-scroll max-h-[420px] overflow-auto whitespace-pre-wrap break-words font-sans text-[15px] leading-relaxed text-nd-fg-2">{doc.brief}</pre>
          </Disclosure>
          {sealed && <p className="flex items-center gap-1.5 text-[15px] text-nd-fg-2"><Icon icon={ShieldCheck} size={17} className="shrink-0 text-nd-success" />심사한 뒤에 바뀌지 않았습니다. 이 브라우저가 낸 지문이 기록에 적힌 것과 같습니다.</p>}
        </>
      )}
    </div>
  );
}
