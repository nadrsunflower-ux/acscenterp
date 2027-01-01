import "server-only";

// ============================================================
//  성과 · 점수 · 할 일을 글로 — 클로드 코드가 읽고 사람에게 옮겨 말할 수 있게
// ------------------------------------------------------------
//  적힌 내용은 올릴 때와 같은 칸 이름(JSON)으로 돌려준다. 읽은 것을 그대로 고쳐 다시 보낼 수 있게.
//  점수와 금액은 화면과 같은 식(engine.ts)과 같은 말(steps.ts)이다. 여기서 새로 계산하는 것은 없다.
// ============================================================
import { bodyPrint, contentMonth, linksAt, wroteIn } from "../../content";
import { rulingOf } from "../../engine";
import { OBJECTION_LABEL, isUnknown, itemNo, type PerfItem } from "../../model";
import { JUDGES, judgeOf } from "../../panel";
import { stopOf } from "../../pcs";
import { BIZ, BIZ_LABEL, BIZ_SHORT, FULL_POINTS, TYPE_RULE } from "../../rules";
import { moneyOf, moneyThrough, monthName, num, pts, stepsOf, won } from "../../steps";
import { askLeft, isGoing, isHere, isIn, toConfirm, toSee, wasDropped } from "../../todo";
import type { JudgementDoc } from "../judge";
import type { Computed } from "../service";
import { pendingOf } from "../state";
import { pcsNow, refs } from "../store";
import { codesOf, itemsIn, nameOf, type World } from "./world";

export const linkTo = (w: Pick<World, "site">, i: Pick<PerfItem, "id">, month: string) => `${w.site}/neander/performance?month=${month}&item=${i.id}`;
const drop = <T extends object>(o: T): Partial<T> => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== "" && !(Array.isArray(v) && !v.length))) as Partial<T>;

/** 사람이 적은 글을 한 줄로 — 줄을 바꿔 적은 글이 다른 성과나 안내처럼 보이지 않게 */
const flat = (t = "") => t.replace(/\s+/g, " ").trim();

/** 올리고 고칠 때와 같은 칸 */
export const fieldsOf = (w: Pick<World, "gate">, i: PerfItem, code?: string) => drop({
  title: i.title, summary: i.summary, biz: i.biz, type: i.type, group: i.rootLabel, start: i.start, end: i.end,
  people: i.people.map((p) => ({ name: nameOf(w, p.id), did: p.did, share: p.claim })),
  other: i.other ? drop({ share: i.other, who: i.otherWho }) : undefined,
  qty: i.qty.map((q) => drop({ ...q })),
  money: i.money && (i.money.amount || i.money.note) ? drop({ amount: i.money.amount || undefined, note: i.money.note }) : undefined,
  contract: code,
  baseline: i.baseline,
  evidence: i.evidence.map(({ label, url, note }) => drop({ label, url, note })),
});

const teamText = (w: World, i: PerfItem) => [...i.people.map((p) => `${nameOf(w, p.id)} ${p.claim}%`), ...(i.other ? [`네 사람 밖 ${i.other}%`] : [])].join(" · ");
/** 지금 심사가 어디까지 왔나 */
function stateOf(w: World, i: PerfItem, month: string, c?: Computed): string {
  const s = i.months[month];
  const job = i.job;
  const wait = job && job.step !== "failed" ? (job.until && job.until > Date.now() && !job.need ? "다음 차례를 기다림" : job.step === "queued" ? (job.need && s ? "" : "심사를 기다림") : "심사하는 중") : job?.step === "failed" ? "심사가 끊김" : "";
  const score = c?.settlement.items[i.id];
  return [score && s ? pts(score.points) : "", wait || (!s && wroteIn(i, month) ? "심사 전" : ""), i.objections.some((o) => o.status === "open") ? "이의를 심사하는 중" : ""].filter(Boolean).join(", ");
}
/** 목록의 한 줄 */
export const lineOf = (w: World, i: PerfItem, month: string, c?: Computed) =>
  [`성과 ${i.no} 「${i.title}」`, BIZ_SHORT[i.biz], TYPE_RULE[i.type].label, i.rootLabel !== i.title ? `묶음 「${i.rootLabel}」` : "", teamText(w, i), contentMonth(i) !== month ? `${monthName(contentMonth(i))}에 적음` : "", stateOf(w, i, month, c)].filter(Boolean).join(" | ");

// ---- 하나를 자세히 --------------------------------------------------
/** 점수가 나온 계산과 나뉜 돈 */
function scoreText(w: World, i: PerfItem, month: string, c: Computed, stop?: string): string[] {
  const v = i.months[month]?.verdict;
  const s = c.settlement.items[i.id];
  if (!v || !s) return [`아직 점수가 없습니다 (${stateOf(w, i, month, c) || `${monthName(month)}에 적은 것이 없음`}).${stop ? ` ${stop}` : ""}`];
  const title = (id: string) => c.items.find((x) => x.id === id)?.title ?? "다른 성과";
  const steps = stepsOf(v, s, { m: monthName(month), nameOf: title, whoOf: (id) => nameOf(w, id), booked: !!i.money?.projectId, counted: (id) => !!c.carry[id]?.root });
  const m = moneyThrough(i.id, c.settlement);
  return [
    ...steps.map((x) => `- ${x.label}${x.op ? ` ${x.op}` : ""} → ${num(x.after)}${x.note ? ` (${x.note})` : ""}`),
    `이 성과를 거쳐 나뉜 돈: ${won(m.total)}${m.total >= 1 ? ` — ${Object.entries(m.by).filter(([, n]) => n >= 1).map(([id, n]) => `${nameOf(w, id)} ${won(n)}`).join(", ")}` : ""}. ${c.doc.status === "closed" ? "확정한 금액입니다." : "확정 전이라 움직입니다."}${c.doc.trial ? " 연습 달이라 지급하지 않습니다." : ""}`,
  ];
}
/** 심사 셋이 적은 말 — 왜 이만큼인지와, 무엇을 더 보이면 판단이 달라지는지 */
async function voicesText(w: World, i: PerfItem, month: string): Promise<string[]> {
  const id = i.months[month]?.judgementId;
  const doc = id ? ((await refs(w.db).judgements.doc(id).get()).data() as JudgementDoc | undefined) : undefined;
  if (!doc) return [];
  // 다른 심사의 이유를 읽고 다시 매겼으면 그 답이 점수에 쓰인 것이다
  const last = JUDGES.flatMap((j) => doc.voices.filter((v) => v.judge === j.key).slice(-1));
  return last.map((v) => `- ${judgeOf(v.judge)?.label}: ${flat(v.reasons.verdict)}${v.reasons.need ? ` 더 보면 좋은 것: ${flat(v.reasons.need)}` : ""}`);
}
/** 지금 심사를 시작하지 못하는 까닭 — 시작할 수 있으면 비어 있다 */
export const stopNow = async (w: World) => stopOf(await pcsNow(w.db), JUDGES, (id) => nameOf(w, id));
export async function detailOf(w: World, i: PerfItem, month: string, c: Computed): Promise<string> {
  const [codes, voices, stop] = await Promise.all([codesOf(w, [i.money?.projectId ?? ""]), voicesText(w, i, month), i.months[month]?.verdict ? undefined : stopNow(w)]);
  const titleOf = (id?: string) => {
    const x = w.items.find((y) => y.id === id);
    return x ? `성과 ${x.no} 「${x.title}」` : "";
  };
  const links = linksAt(w.links, month);
  const ties = [
    ...links.filter((l) => l.from === i.id).map((l) => `- 도운 것 → ${titleOf(l.to) || flat(l.toText)}: ${flat(l.how)}${l.via ? ` (사이: ${flat(l.via)})` : ""}${l.proof ? ` [근거: ${flat(l.proof)}]` : ""} (link ${l.id})`),
    ...links.filter((l) => l.to === i.id).map((l) => `- 도움받은 것 ← ${titleOf(l.from)}: ${flat(l.how)}${l.via ? ` (사이: ${flat(l.via)})` : ""} (link ${l.id})`),
  ];
  const list = (title: string, rows: string[]) => (rows.length ? [`\n## ${title}`, ...rows] : []);
  const agreed = i.people.filter((p) => i.confirms[p.id]).map((p) => nameOf(w, p.id));
  const me = w.gate.me.id;
  return [
    `# 성과 ${i.no} 「${i.title}」`,
    `${monthName(contentMonth(i))}에 적음 · ${i.source === "survey" ? "올린 사람 없음 (파일 · 장부 · 회의록을 보고 대신 적은 초안)" : `올린 사람 ${nameOf(w, i.createdBy)}`} · 내용과 몫을 확인한 사람: ${agreed.join(", ") || "없음"}`,
    `화면: ${linkTo(w, i, month)}`,
    `print: ${bodyPrint(i)} · month: ${contentMonth(i)}  (고치거나 확인할 때 둘을 그대로 함께 보냅니다)`,
    isIn(i, me) || i.createdBy === me ? "" : "내 이름이 없는 성과입니다. 고칠 수는 없고, 함께 했으면 performance_reply 의 join, 다르게 생각하면 object 입니다.",
    `\n## 적힌 내용`,
    JSON.stringify(fieldsOf(w, i, codes.get(i.money?.projectId ?? "")), null, 1),
    ...list("덧붙인 기록", i.entries.map((e) => `- ${monthName(e.month)} ${nameOf(w, e.by)}${e.who?.length && e.who.join() !== e.by ? ` (한 사람: ${e.who.map((x) => nameOf(w, x)).join(", ")})` : ""}: ${flat(e.text)}`)),
    ...list("이어진 일", ties),
    ...list("이의", i.objections.map((o) => `- ${nameOf(w, o.by)} 「${OBJECTION_LABEL[o.kind]}」: ${flat(o.text)} (${o.status === "open" ? "심사 전" : "심사함"})`)),
    ...list("감사가 짚은 것", c.doc.flags.filter((f) => f.itemIds.includes(i.id)).map((f) => `- ${flat(f.reason)}${f.ask ? ` 물음: ${flat(f.ask)}` : ""}`)),
    ...(i.ask && !i.void ? list("조사한 쪽이 묻는 것", [`- ${flat(i.ask)}${askLeft(i, w.gate.execs).includes(me) ? " (나는 아직 답하지 않음)" : ""}`]) : []),
    ...list(`${monthName(month)} 점수`, scoreText(w, i, month, c, stop)),
    ...list("심사가 적은 말", voices),
  ].filter(Boolean).join("\n");
}

// ---- 내가 할 일 -----------------------------------------------------
/** full 은 하나씩 모두 — 아니면 몇 건인지만. 시작할 때마다 읽히는 글이라 짧게 둔다 */
export function todoOf(w: World, month: string, c: Computed, full = false): string[] {
  const me = w.gate.me.id;
  const { execs } = w.gate;
  const items = itemsIn(w, month);
  const on = (i: PerfItem) => `성과 ${i.no} 「${i.title}」`;
  const check = items.filter((i) => toConfirm(i, me, month));
  const asks = items.filter((i) => isHere(i, month) && askLeft(i, execs).includes(me));
  const gone = items.filter((i) => wasDropped(i, me, month));
  const going = items.filter((i) => isGoing(i, me, month, c.projects.get(i.money?.projectId ?? "")?.done));
  const see = items.filter((i) => toSee(i, me, month));
  const held = moneyOf(c.settlement, check, me);
  const names = (rows: PerfItem[]) => `${rows.slice(0, 12).map(on).join(", ")}${rows.length > 12 ? ` 밖에 ${rows.length - 12}건` : ""}`;
  const mine = (i: PerfItem) => i.people.find((p) => p.id === me);
  const at = `month ${month}`;
  return [
    ...(gone.length ? [`- 내 이름이 빠진 성과 ${gone.length}건: ${names(gone)}. 함께 했으면 join, 아니면 not_me 로 답합니다 (${at}).`] : []),
    ...(check.length ? [
      `- 내 이름이 있는데 아직 확인하지 않은 성과 ${check.length}건${held >= 1000 ? ` (${won(held)}쯤 걸려 있음)` : ""}. 함께 한 사람이 모두 확인하면 적힌 몫대로 나눕니다.`,
      ...(full ? check.map((i) => `  · ${on(i)} — 내 몫 ${mine(i)?.claim}%, 내가 한 일: ${flat(mine(i)?.did) || "(비어 있음)"} / ${teamText(w, i)}${isUnknown(i.otherWho) ? ` / 확인 중: ${flat(i.otherWho)}` : ""} (print ${bodyPrint(i)}, ${at})`) : []),
    ] : []),
    ...(asks.length ? [`- 답할 물음 ${asks.length}건`, ...(full ? asks.map((i) => `  · ${on(i)}: ${flat(i.ask)} (${at})`) : [])] : []),
    ...(going.length ? [`- 앞 달부터 이어지는 계약 ${going.length}건에 ${monthName(month)}에 한 일을 덧붙이기: ${names(going)}`] : []),
    ...(see.length ? [`- 다른 사람이 혼자 올린 성과 ${see.length}건을 아직 보지 않음${full ? ". 하나씩 performance_read 로 내용과 근거를 보여 준 뒤, 사용자가 보았다고 하면 seen 으로 남깁니다." : ""}`, ...(full ? see.map((i) => `  · ${on(i)} — ${teamText(w, i)}`) : [])] : []),
  ];
}

// ---- 한 달 -----------------------------------------------------------
export async function resultOf(w: World, month: string, c: Computed): Promise<string> {
  const { execs, me } = w.gate;
  const s = c.settlement;
  const m = monthName(month);
  const items = itemsIn(w, month);
  const judged = items.filter((i) => s.items[i.id]).length;
  const wait = c.doc.status === "open" ? items.filter((i) => pendingOf(c.items.find((x) => x.id === i.id) ?? i, month, c).dirty).length : 0;
  const stop = wait ? await stopNow(w) : undefined;
  const mine = items.map((i) => ({ i, won: moneyOf(s, [i], me.id) })).filter((x) => x.won >= 1).sort((a, b) => b.won - a.won);
  const ruled = items.filter((i) => rulingOf(i, month, execs.map((e) => e.id))).length;
  return [
    `# ${m} ${c.doc.status === "closed" ? "확정한 금액" : "지금까지의 예상 금액"}${c.doc.trial ? " (연습 달 — 지급하지 않음)" : ""}`,
    c.doc.status === "closed" ? "네 사람이 모두 동의해 확정했습니다." : `심사를 마친 성과 ${judged}건으로 계산했습니다. 확정 전이라 성과 · 입금 · 확인 · 이의에 따라 움직입니다.${wait ? ` 아직 심사할 것이 ${wait}건 있습니다.` : ""}${stop ? ` ${stop}` : ""}`,
    `\n| 사업 · 금액 (점수) | ${execs.map((e) => e.name).join(" | ")} | 모인 점수 |`,
    `|---|${execs.map(() => "---:|").join("")}---:|`,
    ...BIZ.map((b) => `| ${BIZ_LABEL[b]} | ${execs.map((e) => `${won(s.biz[b].won[e.id] ?? 0)} (${pts(s.biz[b].points[e.id] ?? 0)})`).join(" | ")} | ${pts(s.biz[b].total)} |`),
    `| 합계 | ${execs.map((e) => `${won(s.people[e.id]?.won ?? 0)} (${pts(s.people[e.id]?.points ?? 0)})`).join(" | ")} | |`,
    ...(BIZ.some((b) => s.biz[b].open < s.biz[b].pool) ? [`한 사업에 모인 점수가 ${FULL_POINTS}점보다 적으면 50만 원을 다 나누지 않고 모인 만큼만 나눕니다.`] : []),
    ...(ruled ? [`네 사람이 모두 찬성한 조정이 ${ruled}건 들어 있습니다.`] : []),
    `\n## ${me.name} 님이 받는 돈이 온 성과`,
    ...(mine.length ? mine.slice(0, 25).map(({ i, won: n }) => `- ${won(n)} — ${itemNo(i)} 「${i.title}」 (${BIZ_SHORT[s.items[i.id]?.biz ?? i.biz]}, ${s.items[i.id] ? pts(s.items[i.id].points) : ""})`) : ["- 아직 없습니다."]),
    ...(mine.length > 25 ? [`- 밖에 ${mine.length - 25}건, ${won(mine.slice(25).reduce((n, x) => n + x.won, 0))}`] : []),
    `\n화면: ${w.site}/neander/performance?month=${month}`,
  ].join("\n");
}
