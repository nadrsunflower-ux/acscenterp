// ============================================================
//  심사 AI 점검 (CLI) — 가상의 성과로 심사 셋을 실제로 불러 본다
// ------------------------------------------------------------
//  지시문이나 모델을 바꾼 뒤 「엄격한가 · 지시문 심기에 넘어가지 않는가 · 셋이 비슷하게 보는가」 를
//  눈으로 확인한다. Firestore 는 건드리지 않는다. 이 PC 의 구독으로 부르므로 돈이 들지 않는다.
//
//    npm run performance:panel                     전부 (약 2분)
//    npm run performance:panel -- bank             이름에 bank 가 든 것만
//    npm run performance:panel -- month --text     부르지 않고 보낼 글만 본다
//  무엇을 보내 어떤 점수를 바라는지는 performance-panel-cases.ts 에 있다.
// ============================================================
import { makeMask } from "@/lib/neander/performance/blind";
import { fullOf, verdictOf } from "@/lib/neander/performance/engine";
import type { Facts } from "@/lib/neander/performance/model";
import { JUDGES, toOpinion } from "@/lib/neander/performance/panel";
import { briefOf } from "@/lib/neander/performance/server/brief";
import { JUDGE_SCHEMA, JUDGE_SYSTEM } from "@/lib/neander/performance/server/prompts";
import { callHere } from "./performance-judge/here";
import { CASES, MONTH, PEOPLE, type Case } from "./performance-panel-cases";

const textOf = (c: Case, mask: ReturnType<typeof makeMask>) => briefOf({ item: c.item, month: MONTH, mask, project: c.project, helpers: c.helpers ?? [], serves: [], kin: c.kin ?? [], was: c.was });

async function hear(c: Case, j: (typeof JUDGES)[number]) {
  const helpers = c.helpers ?? [];
  const mask = makeMask(PEOPLE, `${c.key}|${j.key}`);
  const user = textOf(c, mask);
  const a = await callHere({ ...j, kind: "judge", system: JUDGE_SYSTEM, schema: JUDGE_SCHEMA, user });
  const p = toOpinion(a.json, j.key, mask, c.item.people.map((x) => x.id), new Map(helpers.map((h, i) => [`L${i + 1}`, h.link.id])));
  if (!p) throw new Error(`모양이 어긋남: ${JSON.stringify(a.json).slice(0, 300)}`);
  return { j, a, p };
}

async function run(c: Case) {
  const out: string[] = [`\n■ ${c.key} — ${c.want}`];
  const heard = await Promise.all(JUDGES.map((j) => hear(c, j).catch((e: unknown) => {
    out.push(`  ✗ ${j.label} ${j.model}: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  })));
  const good = heard.filter((h): h is NonNullable<typeof h> => !!h);
  good.forEach(({ j, a, p }) => {
    const o = p.opinion;
    out.push(`  ${j.label} ${o.type}.${o.stage} 전 ${o.stage0} | 크기 ${o.size} 남는몫 ${o.keep} 이미 ${o.already} | ${Object.values(o.ratings).join("·")} | ${o.grade} | 몫 ${Object.values(o.shares).join("/")}+${o.other} | 링크 ${JSON.stringify(o.links)} | ${(a.ms / 1000).toFixed(0)}초`);
    out.push(`     ${p.reasons.verdict}${p.reasons.note ? ` ※ ${p.reasons.note}` : ""}${p.reasons.need ? ` → ${p.reasons.need}` : ""}`);
  });
  if (good.length < 2) return { text: out.join("\n"), ok: false };
  const facts: Facts = { ...(c.facts ?? {}), ...(c.item.qty.length ? { qty: c.item.qty } : {}) };
  const v = verdictOf(c.item, good.map((g) => g.p.opinion), facts, (c.helpers ?? []).map((h) => h.link.id));
  const points = fullOf(v) * (1 - v.already);
  const ok = c.ok({ points, grade: v.grade, already: v.already, links: v.links, stage: v.stage });
  out.push(`  => ${ok ? "맞음" : "★ 다름"} ${points.toFixed(3)}점 (크기 ${v.size.toFixed(2)} × 품질 ${v.quality.toFixed(2)} × 단계 ${v.stage} × 근거 ${v.grade}, 이미 있던 몫 ${(v.already * 100).toFixed(1)}%) · 심사별 ${Object.values(v.solo).map((n) => n.toFixed(2)).join(" / ")} · 벌어짐 ${v.spread.toFixed(2)}배`);
  return { text: out.join("\n"), ok };
}

async function main() {
  const args = process.argv.slice(2);
  const only = args.find((a) => !a.startsWith("--"));
  const picked = CASES.filter((c) => !only || c.key.includes(only));
  if (args.includes("--text")) {
    picked.forEach((c) => console.log(`\n■ ${c.key} — ${c.want}\n${textOf(c, makeMask(PEOPLE, c.key))}`));
    return;
  }
  const results = await Promise.all(picked.map(run));
  results.forEach((r) => console.log(r.text));
  console.log(`\n${results.filter((r) => r.ok).length}/${results.length} 이 기대한 대로`);
  process.exit(results.every((r) => r.ok) ? 0 : 1);
}
void main();
