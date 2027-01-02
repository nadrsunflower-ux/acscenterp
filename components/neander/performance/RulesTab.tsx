"use client";

// ============================================================
//  채점 기준 — 무엇으로 점수를 매기는지 네 사람이 똑같이 볼 수 있게
// ------------------------------------------------------------
//  숫자는 전부 rules.ts 에서 읽는다(여기 적은 말과 실제 계산이 어긋나지 않게).
//  AI 에게 준 지시문도 서버가 쓰는 글 그대로 보여 준다.
// ============================================================
import { useEffect, useState, type ReactNode } from "react";
import { Card, Disclosure, DisclosureGroup, ErrorState, LoadingState, SectionHeader, Table, TableScroll, Td, Th, Tr } from "@/components/neander/ui";
import { fetchPrompts } from "@/lib/neander/performance/client";
import { AUDITORS, JUDGES, RECORDER } from "@/lib/neander/performance/panel";
import {
  AUDIT_MAX_CUT, CRITERIA, CRITERION_HINT, CRITERION_LABEL, FULL_POINTS, GRADES, GRADE_FACTOR, GRADE_HINT, GRADE_LABEL, LINK_CAP, LINK_HINT, LINK_LABEL, LINK_SHARE,
  MONEY_BASE, MONEY_MAX, NO_AMOUNT_CAP, NO_MONEY_CAP, RULE_LOG, SALES_PARTS, SIZE_CAPS, SIZE_POINTS, SIZE_STEPS, SPREAD_GAP, SPREAD_LIMIT, TYPES, TYPE_RULE, capOf,
} from "@/lib/neander/performance/rules";
import { usePerf } from "./ctx";
import { FOLD, pct } from "./parts";
import { RuleCases } from "./RuleCases";
import { Simulator } from "./Simulator";

const FACTORS: [string, string][] = [
  ["크기", "다시 만들 때 드는 시간과 값, 또는 회사에 남는 돈"],
  ["품질", "결과 · 직접 해낸 정도 · 어려움 · 이어지는 값 · 노력"],
  ["단계", "지금 근거로 확인되는 곳까지만"],
  ["근거", "누구나 열어 볼 수 있으면 그대로, 말뿐이면 깎음"],
  ["새로 한 몫", "이번 달 전부터 있던 것은 뺌"],
  ["감사", "쪼개기 · 겹침 · 부풀리기를 되돌림"],
];

const ROLES: [string, string, string][] = [
  ["네 사람", "한 일을 적고, 서로 확인하고, 이의를 냅니다", "점수나 금액을 직접 고칠 수 없습니다"],
  [`기록 AI (${RECORDER.maker})`, "이름을 가린 글을 받아 칸에 맞춰 정리합니다", "점수를 보지도 매기지도 않습니다"],
  [`심사 AI 셋 (${JUDGES.map((j) => j.maker).join(" · ")})`, "따로 읽고 크기 · 단계 · 품질 · 근거를 판단합니다", "이름, 나눌 금액, 서로의 답을 모릅니다"],
  ["계산식", "세 판단의 가운데 값으로 점수와 금액을 냅니다", "판단을 바꿀 수 없습니다. 누가 돌려도 같은 답이 나옵니다"],
  [`감사 AI 셋 (${AUDITORS.map((a) => a.maker).join(" · ")})`, "저마다 한 달 치를 모아 놓고 쪼개기 · 겹침 · 부풀리기를 찾습니다. 둘 이상이 함께 짚은 것만 점수에 넣습니다", `점수를 올릴 수 없습니다. 묶거나, 겹친 것을 빼거나, 최대 ${pct(AUDIT_MAX_CUT, 0)} 깎습니다`],
  ["ERP 장부", "계약 · 원가 · 입금을 알려 줍니다", "사람이나 AI가 적은 말로 바뀌지 않습니다"],
];

/** 유형과 단계마다 받을 수 있는 가장 큰 크기 — 천장이 같은 단계는 한 줄로 모은다 */
const CAPS: string[][] = [
  ["매출 · 자금 · 절감", "금액이 장부나 상대 쪽 문서로 확인됨", `${MONEY_MAX}점`],
  ["매출 · 자금 · 절감", "금액이 확인되지 않음", `${NO_MONEY_CAP}점`],
  ["매출 · 자금 · 절감", "금액을 적지 않음", `${NO_AMOUNT_CAP}점`],
  ...TYPES.filter((t) => SIZE_CAPS[t]).flatMap((t) => {
    const steps = TYPE_RULE[t].stages.map((s) => ({ label: s.label, cap: capOf(t, s.pct / 100) }));
    return [...new Set(steps.map((s) => s.cap))].map((cap) => [TYPE_RULE[t].label, t === "ops" ? "한 사람의 한 달 치를 모두 합쳐" : steps.filter((s) => s.cap === cap).map((s) => s.label).join(", "), `${cap}점`]);
  }),
];

export function RulesTab() {
  const { data } = usePerf();
  const [prompts, setPrompts] = useState<Awaited<ReturnType<typeof fetchPrompts>> | null>(null);
  const [want, setWant] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!want || prompts) return;
    fetchPrompts().then(setPrompts).catch((e) => setError(e instanceof Error ? e.message : "지시문을 불러오지 못했습니다."));
  }, [want, prompts]);

  return (
    <div className="flex flex-col gap-4">
      <Card className="sm:px-7">
        <SectionHeader title="점수는 여섯 가지를 곱한 값입니다" hint={`규칙 ${data.rule}`} />
        <ol className="grid gap-x-6 gap-y-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 xl:gap-x-5">
          {FACTORS.map(([name, text], i) => (
            <li key={name} className="relative">
              <span className="flex items-baseline gap-2 text-[20px] font-extrabold text-nd-fg">{i > 0 && <span aria-hidden className="text-[17px] font-normal text-nd-fg-3">×</span>}{name}</span>
              <span className="mt-1 block text-[16px] leading-relaxed text-nd-fg-2">{text}</span>
            </li>
          ))}
        </ol>
        <p className="mt-5 border-t border-nd-line pt-4 text-[17px] font-bold leading-relaxed text-nd-fg">사업마다 걸린 50만 원을 그 사업에서 얻은 점수의 비율대로 나눕니다.</p>
        <p className="mt-1 text-[16px] leading-relaxed text-nd-fg-2">한 사업의 점수가 아무리 커도 다른 사업의 돈은 줄지 않습니다. 한 달 동안 모인 점수가 {FULL_POINTS}점이 안 되는 사업은 모인 만큼만 나눕니다.</p>
      </Card>

      <Card className="sm:px-7">
        <SectionHeader title="누가 무엇을 하고, 무엇은 못 하나" />
        <ul className="divide-y divide-nd-line sm:hidden">
          {ROLES.map(([who, does, not]) => (
            <li key={who} className="py-3 text-[16px] leading-relaxed first:pt-0">
              <p className="text-[17px] font-bold text-nd-fg">{who}</p>
              <p className="mt-0.5 text-nd-fg">{does}.</p>
              <p className="mt-0.5 text-nd-fg-2">{not}.</p>
            </li>
          ))}
        </ul>
        <TableScroll className="max-sm:hidden">
          <Table>
            <thead><tr><Th>맡은 곳</Th><Th>하는 일</Th><Th>할 수 없는 일</Th></tr></thead>
            <tbody>{ROLES.map(([who, does, not]) => <Tr key={who}><Td className="min-w-[10rem] font-bold">{who}</Td><Td className="min-w-[14rem]">{does}</Td><Td className="min-w-[14rem]">{not}</Td></Tr>)}</tbody>
          </Table>
        </TableScroll>
        <ul className="mt-4 flex max-w-[92ch] list-disc flex-col gap-1.5 pl-5 text-[16px] leading-relaxed text-nd-fg-2 marker:text-nd-fg-3">
          <li>심사 셋의 점수가 {SPREAD_LIMIT}배 넘게, {SPREAD_GAP}점 넘게 벌어지면 누구의 말인지 모른 채 서로의 이유를 읽고 한 번 더 매깁니다.</li>
          <li>심사 AI는 네 사람이 이미 내고 있는 구독으로, 그 사람의 PC에서 부릅니다.</li>
          <li>세 사람 이상의 PC가 켜져 있고 저마다 셋을 모두 부를 수 있으면 세 심사를 서로 다른 사람의 PC에 나눠 맡깁니다. 모자라면 한 사람이 둘이나 셋을 맡습니다. 감사도 똑같이 나눕니다.</li>
          <li>누구의 PC가 답했는지는 성과마다 남습니다.</li>
        </ul>
      </Card>

      <Simulator />

      <RuleCases />

      <section>
        <h2 className="mb-3 mt-3 text-[22px] font-extrabold leading-snug text-nd-fg">규칙표와 지시문</h2>
        <DisclosureGroup>
          <Disclosure className={FOLD} title="유형마다 무엇을 더 무겁게 보나" description="일곱 유형 · 다섯 관점"><TypeTable /></Disclosure>
          <Disclosure className={FOLD} title="어디까지 왔으면 그 단계인가" description="심사 셋도 이 글을 보고 고릅니다">
            <Rows head={["단계", "뜻", "인정하는 몫"]} rows={TYPES.flatMap((t) => TYPE_RULE[t].stages.map((s) => [`${TYPE_RULE[t].label} · ${s.label}`, s.hint, t === "sales" ? `계약 ${SALES_PARTS.deal} + 수행 ${SALES_PARTS.deliver} + 입금 ${SALES_PARTS.paid}` : `${s.pct}%`]))} />
            <Note>매출은 계약을 맺으면 절반, 맡은 일을 해낸 만큼 {SALES_PARTS.deliver}%, 돈을 받은 만큼 {SALES_PARTS.paid}%가 더해집니다.</Note>
          </Disclosure>
          <Disclosure className={FOLD} title="크기 눈금과 천장" description={`${SIZE_POINTS[0]}점에서 ${SIZE_POINTS[SIZE_POINTS.length - 1]}점까지 ${SIZE_POINTS.length}칸`}>
            <Rows head={["크기", "다시 만들 때 걸리는 시간", "밖에 맡기면"]} rows={SIZE_STEPS.map((s, i) => [`${SIZE_POINTS[i]}점 · ${s.label}`, s.time, s.money])} />
            <Note>능숙한 한 사람이 요즘 도구로 다시 만드는 것을 기준으로, 둘이 다르면 낮은 쪽을 봅니다. 고객 응대와 운영은 밖에 맡기는 값이 아니라 실제로 쓴 날로 잽니다.</Note>
            <Note>금액이 확인된 매출 · 자금 · 절감은 회사에 남는 돈으로 잽니다. 남는 돈 {MONEY_BASE / 10_000}만 원이 크기 3점이고, 돈이 네 배면 크기는 두 배입니다. 원가가 장부에 없거나 일이 끝나기 전이면 심사 셋의 어림과 장부 가운데 덜 남는 쪽을 쓰고, ERP 프로젝트가 「완료」되면 장부의 원가 그대로 셉니다.</Note>
            <h4 className="mb-2 mt-6 text-[17px] font-bold text-nd-fg">유형과 단계마다 받을 수 있는 가장 큰 크기</h4>
            <Rows head={["유형", "어디까지 왔나", "가장 큰 크기"]} rows={CAPS} />
          </Disclosure>
          <Disclosure className={FOLD} title="근거 등급" description="네 등급">
            <Rows head={["등급", "뜻", "점수에 곱하는 값"]} rows={GRADES.map((g) => [`${g} · ${GRADE_LABEL[g]}`, GRADE_HINT[g], pct(GRADE_FACTOR[g], 0)])} />
          </Disclosure>
          <Disclosure className={FOLD} title="이어진 일로 옮기는 몫" description="결과가 난 성과에서 도운 일로">
            <Rows head={["도움의 세기", "뜻", "옮기는 몫"]} rows={LINK_LABEL.map((l, i) => [l, LINK_HINT[i], pct(LINK_SHARE[i], 0)])} />
            <Note>한 성과에서 모두 합해 {pct(LINK_CAP, 0)}를 넘지 않습니다. 점수를 새로 만드는 것이 아니라 옮기는 것이라 합계는 그대로입니다.</Note>
          </Disclosure>
          <Disclosure className={FOLD} title="AI에게 준 지시문 전문" description="심사 · 감사 · 기록" onOpenChange={(v) => v && setWant(true)}>
            {error ? <ErrorState description={error} /> : !prompts ? <LoadingState size="inline" /> : (
              <div className="flex flex-col gap-6">
                {([["심사 셋에게", prompts.judge], ["점수가 크게 갈렸을 때", prompts.rethink], ["같은 성과를 다시 심사할 때", prompts.again], ["뺐다가 비슷한 성과를 다시 올렸을 때", prompts.twin], ["감사에게", prompts.audit], ["기록 AI에게", prompts.record]] as const).map(([t, body]) => (
                  <section key={t}><h4 className="mb-2 text-[17px] font-bold text-nd-fg">{t}</h4><pre className="nd-scroll max-h-[420px] overflow-auto whitespace-pre-wrap break-words rounded-nd-md bg-nd-sunken p-4 font-sans text-[15px] leading-relaxed text-nd-fg-2">{body}</pre></section>
                ))}
              </div>
            )}
          </Disclosure>
          <Disclosure className={FOLD} title="규칙이 바뀐 기록" description="숫자 하나를 바꿔도 여기에 적습니다" meta={`${RULE_LOG.length}번`}>
            <ul className="divide-y divide-nd-line text-[16px] leading-relaxed">
              {RULE_LOG.map((r) => <li key={r.date + r.text} className="flex flex-wrap gap-x-4 gap-y-0.5 py-2.5 first:pt-0"><span className="nd-num shrink-0 text-nd-fg-2">{r.date} · {r.version}</span><span className="min-w-0 text-nd-fg">{r.text}</span></li>)}
            </ul>
          </Disclosure>
        </DisclosureGroup>
      </section>
    </div>
  );
}

const Note = ({ children }: { children: ReactNode }) => <p className="mt-3 max-w-[92ch] text-[16px] leading-relaxed text-nd-fg-2">{children}</p>;
/** 세 칸짜리 표 — 휴대폰에서는 옆으로 밀지 않게 한 줄씩 쌓는다 */
const Rows = ({ head, rows }: { head: string[]; rows: string[][] }) => (
  <>
  <ul className="divide-y divide-nd-line sm:hidden">
    {rows.map(([name, text, value]) => (
      <li key={name + text} className="py-2.5 first:pt-0">
        <p className="flex items-baseline justify-between gap-4 text-[16px] text-nd-fg"><span className="min-w-0 font-medium">{name}</span><span className="text-right text-nd-fg-2"><span className="sr-only">{head[2]} </span>{value}</span></p>
        <p className="mt-0.5 text-[15px] leading-relaxed text-nd-fg-2">{text}</p>
      </li>
    ))}
  </ul>
  <TableScroll className="max-sm:hidden"><Table><thead><tr>{head.map((h) => <Th key={h}>{h}</Th>)}</tr></thead><tbody>{rows.map((r) => <Tr key={r[0] + r[1]}>{r.map((c, i) => <Td key={i} className={i === 0 ? "whitespace-nowrap font-medium" : "min-w-[8rem]"}>{c}</Td>)}</Tr>)}</tbody></Table></TableScroll>
  </>
);

function TypeTable() {
  return (
    <>
      <TableScroll>
        <Table>
          <thead><tr><Th>유형</Th>{CRITERIA.map((c) => <Th key={c} align="right"><span title={CRITERION_HINT[c]}>{CRITERION_LABEL[c]}</span></Th>)}<Th>단계마다 인정하는 몫</Th></tr></thead>
          <tbody>
            {TYPES.map((t) => {
              const r = TYPE_RULE[t];
              const top = Math.max(...CRITERIA.map((c) => r.weights[c]));
              return (
                <Tr key={t}>
                  <Td className="min-w-[12rem]"><span className="block font-medium">{r.label}</span><span className="block text-[15px] text-nd-fg-2">{r.desc}</span></Td>
                  {CRITERIA.map((c) => <Td key={c} align="right" className={r.weights[c] === top ? "nd-num font-semibold" : "nd-num text-nd-fg-2"}>{r.weights[c]}</Td>)}
                  <Td className="min-w-[15rem] text-[15px]">{t === "sales" ? `계약 ${SALES_PARTS.deal} + 수행 ${SALES_PARTS.deliver} + 입금 ${SALES_PARTS.paid}` : r.stages.map((s) => `${s.label} ${s.pct}`).join(" → ")}</Td>
                </Tr>
              );
            })}
          </tbody>
        </Table>
      </TableScroll>
      <ul className="mt-4 grid gap-x-8 gap-y-1.5 text-[15px] leading-relaxed text-nd-fg-2 sm:grid-cols-2">{CRITERIA.map((c) => <li key={c}><span className="font-medium text-nd-fg">{CRITERION_LABEL[c]}</span> {CRITERION_HINT[c]}</li>)}</ul>
    </>
  );
}
