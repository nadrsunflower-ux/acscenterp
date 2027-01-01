import "server-only";

// ============================================================
//  심사 한 번 — 셋을 동시에 부르고, 갈리면 이유만 돌려 보고 다시, 코드가 합친다
// ------------------------------------------------------------
//  네 사람의 PC 에서 도는 심사기가 시작하고, AI 의 답도 심사기가 가져온다(desk.ts · ai.ts). 가리기 · 답 검사 · 계산 · 저장은
//  모두 여기 서버가 한다. 자리를 먼저 잡고(jobs.ts) 그 뒤에 자료를 읽는다. 자리를 잡은 뒤에 사람이 바꾼 것은 끝난 다음 다시 심사한다.
//  서버 함수는 300초에 끊기므로 270초 안에 저장까지 마치고, 25초마다 살아 있다고 적는다. 90초 동안 소식이 없으면 다시 시작할 수 있다.
//
//  셋 가운데 하나가 답하지 못하면 둘로 먼저 점수를 내고, 1분 뒤 그 심사만 다시 부른다(세 번까지).
//  부를 수 있는 PC 가 없어서 못 부른 것이면 횟수로 세지 않고, 부를 수 있게 될 때까지 기다린다.
//
//  장부만 움직여 지난 판단을 이어 쓰는 달에 새로 이은 도움이 있으면 그 세기만 묻는다. 나머지는 지난 판단 그대로다.
// ============================================================
import type { Firestore } from "firebase-admin/firestore";
import { makeMask, type Mask } from "../blind";
import { canonical } from "../chain";
import { itemAt, itemsAt, linksAt, sinceOf } from "../content";
import { fullOf, verdictOf } from "../engine";
import { nextTurn, prevMonth, sameStory, type CarriedItem, type Job, type MonthDoc, type MonthState, type Opinion, type PerfItem, type PerfLink } from "../model";
import { JUDGES, toOpinion, type PanelMember, type Reasons } from "../panel";
import { LEAST } from "../pcs";
import { CRITERIA, REJUDGE_LIMIT, RETRY_LIMIT, RETRY_REST_MS, RULE_VERSION, SPREAD_GAP, SPREAD_LIMIT } from "../rules";
import { AiError, AiOut, ask } from "./ai";
import { bondsOf, briefOf, changedLines, flat, inputHash, sidesOf, type BriefArgs } from "./brief";
import { afterCounted, factsOf, readProjects } from "./facts";
import { broken, queued, short, takeSeat } from "./jobs";
import { AGAIN, RETHINK, TWIN } from "./prompts";
import { lacks, ledgerMoved, newHelps, refresh, touchedIn, turnOf } from "./state";
import { JUDGE_AI, asItem, bump, change, clean, openMonthIn, refs, sha256, type Gate } from "./store";

const BEAT_MS = 25_000;
/** 부른 때부터 — 첫 답을 기다리는 시간과, 다시 보기까지 마치는 시간 */
const FIRST_MS = 165_000;
const WHOLE_MS = 270_000;
/** 서로의 이유를 읽고 다시 매기려면 이만큼은 남아 있어야 한다 */
const TALK_MS = 60_000;

export interface Voice {
  judge: string;
  round: number;
  opinion: Opinion;
  reasons: Reasons;
  /** 답한 모델과, 그 답을 만든 PC 를 쓰는 임원 */
  model?: string;
  by?: string;
  ms: number;
}
/** 심사할 때의 내용 — 빼기 직전에 글을 바꿔 놓아도, 다시 올린 것이 그 일인지 알아본다 */
interface Told {
  title: string;
  summary: string;
  root: string;
  urls: string[];
  people: string[];
}
export interface JudgementDoc {
  itemId: string;
  no: number;
  month: string;
  at: number;
  rule: string;
  voices: Voice[];
  /** 답하지 못한 심사 — by 는 맡았다가 답하지 못한 PC 를 쓰는 임원 */
  failed: { judge: string; error: string; by?: string }[];
  /** 심사가 읽은 글 (이름을 가린 채로) */
  brief: string;
  told?: Told;
  /** 새로 이은 도움의 세기만 물은 심사면 그 연결들 — 나머지 답은 앞선 심사(base)의 것이다 */
  helps?: string[];
  base?: string;
  points: number;
}
/** quiet 는 다른 PC 가 먼저 집어 갔거나 더 할 것이 없는 것 — 심사기가 오래 쉬지 않고, 그 사이 사람이 고친 것을 곧 다시 부른다 */
export type JudgeResult = { ok: true; points: number; rounds: number } | { ok: false; reason: string; quiet?: true };

const kst = (at = Date.now()) => new Date(at + 9 * 3600_000).toISOString();
const clock = (at: number) => {
  const d = kst(at);
  return `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일 ${Number(d.slice(11, 13))}시 ${d.slice(14, 16)}분`;
};
type BriefBody = Omit<BriefArgs, "mask">;

/** 심사할 성과와 그 둘레 — 모두 그 달에 본 내용으로 읽는다. 다음 달에 이어 적은 것이 이 달 심사에 섞이지 않게 */
async function gather(db: Firestore, itemId: string, month: string, carry: Record<string, CarriedItem>) {
  const r = refs(db);
  const [all, links, before] = await Promise.all([r.items.get(), r.links.get(), r.months.doc(prevMonth(month)).get()]);
  const raw = all.docs.map((d) => asItem(d.id, d.data()));
  const every = itemsAt(raw, month);
  const items = every.filter((i) => !i.void);
  const item = items.find((i) => i.id === itemId);
  if (!item) return undefined;
  const deal = item.money?.projectId;
  const projects = afterCounted(await readProjects(db, [deal ?? ""], month), [item], carry);
  const project = deal ? projects.get(deal) : undefined;
  const args: BriefBody = {
    item, month, project, ...bondsOf(itemId, items, linksAt(links.docs.map((d) => ({ id: d.id, ...d.data() }) as PerfLink), month)),
    kin: items.filter((i) => i.id !== itemId && (i.root === item.root || (!!deal && i.money?.projectId === deal))),
    was: item.month < month ? itemAt(raw.find((i) => i.id === itemId)!, prevMonth(month)) : undefined,
    since: sinceOf(month, before.data() as MonthDoc | undefined),
  };
  // 장부만 움직여 지난 판단을 이어 쓰는 달이면 그 판단
  const now = refresh([item], args.helpers.map((h) => h.link), month, projects, carry)[0].months[month];
  return { item, every, projects, args, moved: ledgerMoved(item, month, project), held: now?.from ? now : undefined };
}

const toldBy = (i: PerfItem): Told => ({ title: i.title, summary: i.summary, root: i.root, urls: i.evidence.flatMap((e) => (e.url ? [e.url] : [])), people: i.people.map((p) => p.id).sort() });
/** 글이 비슷하거나, 같은 묶음을 같은 사람들이 올렸거나, 같은 근거를 댔다 */
const isTwin = (a: Told, b: Told) => sameStory(a, b) > 0.6 || (a.root === b.root && a.people.join("+") === b.people.join("+")) || a.urls.some((u) => b.urls.includes(u));
/** 뺐다가 다시 올린 것 같은 성과 — 앞 심사를 이어받는다. 새로 올리거나 이름을 바꾸는 것으로 점수를 다시 뽑지 못하게 */
async function twinOf(db: Firestore, item: PerfItem, every: PerfItem[], month: string): Promise<PerfItem | undefined> {
  const gone = every.filter((i) => i.void && i.months[month]?.judgementId).sort((a, b) => b.months[month].judgedAt - a.months[month].judgedAt);
  if (!gone.length) return undefined;
  const then = await db.getAll(...gone.map((i) => refs(db).judgements.doc(i.months[month].judgementId)));
  const now = toldBy(item);
  return gone.find((i, n) => [toldBy(i), (then[n].data() as JudgementDoc | undefined)?.told].some((x) => !!x && isTwin(now, x)));
}

export async function runJudge(db: Firestore, gate: Gate, itemId: string, month: string, carry: Record<string, CarriedItem>, start = Date.now()): Promise<JudgeResult> {
  const r = refs(db);
  const seat = await takeSeat(db, itemId, month);
  if ("reason" in seat) {
    if (!seat.quiet) await bump(db);
    return { ok: false, ...seat };
  }
  const beat = setInterval(() => void seat.tell({}).catch(() => undefined), BEAT_MS);
  /** 점수를 내지 않고 자리를 비운다. 그 사이 사람이 무엇을 바꿨으면 줄에 다시 선다 */
  const pass = async (reason: string, job: Job | null, more?: Record<string, number>): Promise<JudgeResult> => {
    await seat.leave((cur) => (cur.again ? queued(month) : job), more);
    await bump(db);
    return { ok: false, reason, ...(job ? {} : { quiet: true as const }) };
  };
  const lost: JudgeResult = { ok: false, reason: "다른 PC에서 이 성과를 다시 심사하고 있습니다.", quiet: true };
  try {
    const c = await gather(db, itemId, month, carry);
    if (!c) return await pass("성과가 없습니다.", null);
    const { item, args, projects, moved, held } = c;
    const stored = item.months[month];
    const last = stored?.from ? undefined : stored;
    const plain = !last && !moved && !touchedIn(item, month);
    /** 지난 판단을 이어 쓰는 달에 새로 이은 도움 — 그 세기만 묻는다 */
    const helps = plain && held ? newHelps(args.helpers, held).map((h) => h.link.id) : [];
    // 이 말은 심사를 맡은 PC 의 기록에 남는다 — 이름을 가리지 않은 제목은 넣지 않는다
    if (plain && !helps.length) return await pass(!held && args.helpers.length ? "이 성과에는 이 달에 더한 일도 장부에서 바뀐 것도 없습니다. 이은 도움은 이 성과에 이 달 점수가 생기면 심사합니다." : "이 성과에는 이 달에 더한 일이 없어 심사할 것이 없습니다.", null);
    const twin = last || helps.length ? undefined : await twinOf(db, item, c.every, month);
    const old = last ? item : twin;
    const was = old?.months[month];
    const seen = was?.rule === RULE_VERSION ? was : undefined;
    const turn = turnOf(item, month, args, moved);
    // 바뀐 것은 없는데 답하지 못한 심사가 있으면 그 심사만 부른다
    const fill = !turn && lacks(last);
    if (!turn && !fill) return await pass("바뀐 내용이 없어 점수도 그대로입니다.", null);
    const until = !turn ? 0 : last ? turn.until : helps.length ? nextTurn(stored, "rest") : was ? nextTurn(was, "own") : 0;
    if (until > Date.now()) return await pass(`이 달에 바로 심사하는 ${REJUDGE_LIMIT}번을 다 써서, 다음 심사는 ${clock(until)}부터 할 수 있습니다. 그때까지는 지금 점수로 갑니다.`, queued(month, until));

    const recordOf = async (s?: MonthState) => (s ? ((await r.judgements.doc(s.judgementId).get()).data() as JudgementDoc | undefined) : undefined);
    const record = await recordOf(helps.length ? held : seen);
    const kept = fill && record ? record.voices.filter((v) => !last!.missing!.includes(v.judge)) : [];
    const prior: Prior | undefined = seen && record && !fill ? { opinions: seen.opinions, brief: record.brief, keep: maskFor(gate, old!, month, "보관", 0), twin: !last } : undefined;
    /** 나머지 하나를 채울 때 이미 답했거나 답하지 못한 사람 — 다른 사람의 PC 가 있으면 그쪽에 묻는다 */
    const sat = kept.length ? [...new Set([...kept, ...record!.failed].flatMap((v) => v.by || []))] : [];
    const done: string[] = kept.map((v) => v.judge);
    if (!(await seat.tell({ step: "judge", done }))) return lost;

    const failed: JudgementDoc["failed"] = [];
    /** 부를 수 있는 PC 가 없어 묻지 못한 심사 */
    const out: string[] = [];
    const heardNow = await Promise.all(JUDGES.filter((j) => !kept.some((v) => v.judge === j.key)).map((j) => hear(db, gate, j, 1, args, { prior, sat }, `${seat.run}|1`, start + FIRST_MS).then(async (v) => {
      done.push(j.key);
      // 진행을 적지 못했다고 받은 답을 버리지 않는다
      await seat.tell({ done: [...done] }).catch(() => undefined);
      return v;
    }, (e) => {
      if (e instanceof AiOut) out.push(j.key);
      failed.push({ judge: j.key, error: e instanceof Error ? e.message.slice(0, 300) : "알 수 없는 오류", ...(e instanceof AiError && e.by ? { by: e.by } : {}) });
      return null;
    })));
    const answered = [...kept, ...heardNow.filter((v): v is Voice => !!v)];
    const first = JUDGES.flatMap((j) => answered.find((v) => v.judge === j.key) ?? []);
    if (first.length < LEAST) {
      const why = [...new Set(failed.map((f) => f.error))].join(" / ");
      // 부를 PC 가 없어서면 실패가 아니다 — 줄로 돌아가 PC 가 켜지기를 기다린다. 불렀는데 답하지 못한 것이 섞였으면 되풀이하지 않고 사람에게 맡긴다
      if (out.length === failed.length) return await pass(why, queued(month));
      throw new Error(`${first.length ? "심사 셋 가운데 하나만 답했습니다." : "심사 셋이 모두 답하지 못했습니다."} ${why}`);
    }

    const missing = helps.length ? [] : JUDGES.filter((j) => !first.some((v) => v.judge === j.key)).map((j) => j.key);
    // 부르지도 못한 것은 부른 횟수로 세지 않는다
    const asks = fill ? (last!.asks ?? 0) + (failed.length > out.length ? 1 : 0) : 0;
    const later = (): Job | null => (!missing.length ? null : out.length ? short(month, out) : asks < RETRY_LIMIT ? short(month, missing, Date.now() + RETRY_REST_MS) : null);
    // 이번에도 답하지 못했다 — 점수는 그대로 두고 부른 횟수만 적는다
    if (fill && first.length === kept.length) return await pass(`아직 답하지 않은 심사가 있습니다. ${failed[0]?.error ?? ""}`.trim(), later(), { [`months.${month}.asks`]: asks });

    const facts = factsOf(item, projects, carry, month);
    const linkIds = args.helpers.map((h) => h.link.id);
    const opening = helps.length ? onlyHelps(held!.opinions, record?.voices ?? [], first, helps) : first;
    let voices = opening;
    let verdict = verdictOf(item, voices.map((v) => v.opinion), facts, linkIds);
    const alone = Object.values(verdict.solo);
    const split = !helps.length && verdict.spread > SPREAD_LIMIT && Math.max(...alone) - Math.min(...alone) > SPREAD_GAP && voices.length === JUDGES.length;
    if (split && start + WHOLE_MS - Date.now() > TALK_MS) {
      if (!(await seat.tell({ step: "talk", done: [] }).catch(() => true))) return lost;
      voices = await Promise.all(first.map((me) => {
        // 한 줄로 편다 — 다른 심사의 이유 속에 줄을 나눠 지시문처럼 꾸민 글이 섞여도 자료의 한 줄로만 보이게
        const others = first.filter((v) => v !== me).map((v, i) => `다른 심사 ${i + 1}: ${flat([v.reasons.verdict, ...reasonsOf(v)].filter(Boolean).join("\n"))}`).join("\n");
        return hear(db, gate, JUDGES.find((j) => j.key === me.judge)!, 2, args, { prior, others, me }, `${seat.run}|2`, start + WHOLE_MS).catch(() => ({ ...me, round: 2 }));
      }));
      verdict = verdictOf(item, voices.map((v) => v.opinion), facts, linkIds);
    }
    if (!(await seat.tell({ step: "count" }).catch(() => true))) return lost;
    const heard = voices === opening ? opening : [...opening, ...voices];
    const points = fullOf(verdict) * (1 - verdict.already);
    const at = Date.now();
    const doc: JudgementDoc = clean({
      itemId, no: item.no, month, at, rule: RULE_VERSION, voices: heard, failed,
      brief: briefOf({ ...args, mask: maskFor(gate, item, month, "보관", 0) }), told: toldBy(item), points,
      ...(helps.length ? { helps, base: held!.judgementId } : {}),
    });
    const ref = r.judgements.doc();
    const used = (was ?? stored)?.turns ?? { own: was?.judgeCount ?? 0, rest: 0 };
    const turns = fill ? used : helps.length ? { ...used, rest: used.rest + 1 } : { own: used.own + (turn!.own ? 1 : 0), rest: used.rest + (turn!.rest ? 1 : 0) };
    const rounds = voices === opening ? 1 : 2;
    const saved = await change(db, JUDGE_AI, async (t) => {
      await openMonthIn(t.tx, db, month);
      const cur = asItem(itemId, (await t.tx.get(r.items.doc(itemId))).data() ?? {});
      const mine = seat.own(cur);
      // 소식이 끊긴 줄 알고 다시 시작했거나 그 사이에 뺀 성과다 — 뒤늦은 답은 버린다
      if (!mine) return false;
      const state: MonthState = clean({
        verdict, opinions: voices.map((v) => v.opinion), judgedAt: at, seq: t.head.rev + 1, input: inputHash(item, month, args), ...sidesOf(item, month, args), judgementId: ref.id, rounds, rule: RULE_VERSION,
        judgeCount: helps.length ? held!.judgeCount : (was?.judgeCount ?? 0) + (fill ? 0 : 1), turns, ...(missing.length ? { missing, asks } : {}), signed: facts.signed, done: facts.done,
        ...(helps.length ? { from: held!.from } : {}),
      });
      const had = last ? fullOf(last.verdict) * (1 - last.verdict.already) : undefined;
      t.tx.create(ref, doc);
      t.tx.update(r.items.doc(itemId), clean({
        [`months.${month}`]: state,
        objections: (cur.objections ?? []).map((o) => (o.status === "open" && o.month === month && item.objections.some((x) => x.id === o.id) ? { ...o, status: "judged", before: had ?? 0, after: points } : o)),
      }));
      seat.put(t.tx, mine.again ? queued(month) : later());
      t.log({
        kind: "judge", month, itemId, text: `「${item.title}」 심사 — ${points.toFixed(2)}점${had !== undefined ? ` (전 ${had.toFixed(2)}점)` : ""}${helps.length ? ` · 새로 이은 도움 ${helps.length}건의 세기만 봄` : ""}${missing.length ? " · 심사 둘만 답함" : ""}`,
        // 두 지문은 심사 기록과 성과 문서에 적힌 판단이 나중에 바뀌지 않았는지 브라우저가 견주어 볼 때 쓴다
        data: { points: round(points), solo: Object.fromEntries(Object.entries(verdict.solo).map(([k, v]) => [k, round(v)])), size: verdict.size, quality: round(verdict.quality), stage: verdict.stage, grade: verdict.grade, already: round(verdict.already), rounds, judgement: ref.id, record: sha256(canonical(doc)), opinions: sha256(canonical(state.opinions)) },
      });
      return true;
    });
    return saved ? { ok: true, points, rounds } : lost;
  } catch (e) {
    const error = e instanceof Error ? e.message.slice(0, 500) : "알 수 없는 오류";
    console.error("[performance] 심사", itemId, e);
    await seat.leave((cur) => (cur.again ? queued(month) : broken(month, error))).catch(() => undefined);
    await bump(db);
    return { ok: false, reason: error };
  } finally {
    clearInterval(beat);
  }
}
const round = (n: number) => Math.round(n * 1000) / 1000;

/**
 * 지난 판단(told 는 그 심사 기록)에, 이번에 들은 답에서 새로 이은 도움의 세기만 넣는다.
 * 답하지 못한 심사의 칸은 답한 쪽의 낮은 값으로 둔다. 물은 연결은 모두 적어 두어야 다시 묻지 않는다.
 */
export function onlyHelps(opinions: Opinion[], told: Voice[], heard: Voice[], ids: string[]): Voice[] {
  const rows = <T,>(f: (id: string) => T | undefined) => Object.fromEntries(ids.flatMap((id) => { const x = f(id); return x === undefined ? [] : [[id, x] as const]; }));
  return opinions.map((o) => {
    const was = told.filter((v) => v.judge === o.judge).sort((a, b) => b.round - a.round)[0]?.reasons;
    const now = heard.find((v) => v.judge === o.judge);
    return {
      judge: o.judge, round: 1, ms: now?.ms ?? 0, ...(now ? { model: now.model, by: now.by } : {}),
      opinion: { ...o, links: { ...o.links, ...rows((id) => now?.opinion.links[id] ?? Math.min(...heard.map((v) => v.opinion.links[id] ?? 0))) } },
      reasons: { ...(was ?? { why: {}, verdict: "", need: "", note: "" }), links: { ...was?.links, ...rows((id) => now?.reasons.links[id]) } },
    };
  });
}

const maskFor = (gate: Gate, item: PerfItem, month: string, judge: string, turn: number): Mask =>
  makeMask(gate.execs.map((e) => ({ id: e.id, name: e.name, aliases: gate.settings.aliases?.[e.id] })), `${item.id}|${month}|${judge}|${turn}`, gate.settings.staff);

interface Prior {
  opinions: Opinion[];
  /** 그때 심사가 읽은 글과, 그 글을 가렸던 이름표 */
  brief: string;
  keep: Mask;
  /** 이 성과가 아니라 앞서 뺀 비슷한 성과를 심사한 것인가 */
  twin: boolean;
}
/** 판단 한 벌을 글로 — 자기가 냈던 답을 다시 보여 줄 때 */
function toldOf(o: Opinion, args: BriefBody, mask: Mask): string[] {
  return [
    `단계 ${o.type}.${o.stage} (deliver ${o.deliver}, paid ${o.paid}) · 이번 달 전 ${o.stage0} (deliver0 ${o.deliver0}, paid0 ${o.paid0}), already ${o.already}, counted ${o.counted !== false}`,
    `크기 ${o.size} · keep ${o.keep} · 관점 ${CRITERIA.map((c) => `${c} ${o.ratings[c]}`).join(", ")} · 근거 ${o.grade} · 사업 ${o.biz}`,
    `몫 ${args.item.people.map((p) => `${mask.code(p.id)} ${o.shares[p.id] ?? "처음 봄"}`).join(", ")}, other ${o.other}`,
    ...(args.helpers.length ? [`이어진 일 ${args.helpers.map((h, i) => `L${i + 1} ${o.links[h.link.id] ?? "처음 봄"}`).join(", ")}`] : []),
  ];
}
/** 이 심사가 이번 달에 냈던 판단과 그 뒤 달라진 줄 */
function againOf(judge: string, args: BriefBody, mask: Mask, prior?: Prior): string {
  const o = prior?.opinions.find((x) => x.judge === judge);
  if (!prior || !o) return "";
  const { added, gone } = changedLines(prior.brief, briefOf({ ...args, mask: prior.keep }));
  const list = (rows: string[]) => (rows.length ? rows.slice(0, 40).map((x) => `- ${mask.hide(prior.keep.show(x)).slice(0, 600)}`).join("\n") : "- 없음");
  return [`\n\n# 다시 심사\n${prior.twin ? TWIN : AGAIN}`, "## 그때 당신의 판단", ...toldOf(o, args, mask), `## 그 뒤 더해진 줄\n${list(added)}`, `## 그 뒤 빠진 줄\n${list(gone)}`].join("\n");
}
/** 갈렸을 때 견주어 볼 까닭들 */
const TALK: [string, string][] = [["stage", "단계"], ["already", "이미 있던 몫"], ["size", "크기"], ["result", "결과"], ["grade", "근거"], ["shares", "사람의 몫"]];
const reasonsOf = (v: Voice) => TALK.flatMap(([k, label]) => (v.reasons.why[k] ? [`${label}: ${v.reasons.why[k]}`] : []));
/** 다시 매길 때 — 자기 첫 답과 다른 두 심사의 이유 */
const rethinkOf = (me: Voice, others: string, args: BriefBody, mask: Mask) =>
  `\n\n# 다시 보기\n${RETHINK}\n## 당신의 첫 답\n${[...toldOf(me.opinion, args, mask), mask.hide(reasonsOf(me).join(" / "))].join("\n")}\n## 다른 두 심사의 이유\n${mask.hide(others)}`;

async function hear(db: Firestore, gate: Gate, judge: PanelMember, turn: number, args: BriefBody, more: { others?: string; me?: Voice; prior?: Prior; sat?: string[] }, room: string, until: number): Promise<Voice> {
  const mask = maskFor(gate, args.item, args.month, judge.key, turn);
  const user = briefOf({ ...args, mask }) + againOf(judge.key, args, mask, more.prior) + (more.others && more.me ? rethinkOf(more.me, more.others, args, mask) : "");
  const a = await ask(db, { kind: "judge", to: judge, user, until, room, about: args.item.people.map((p) => p.id), sat: more.sat });
  const codes = new Map(args.helpers.map((h, i) => [`L${i + 1}`, h.link.id]));
  const parsed = toOpinion(a.json, judge.key, mask, args.item.people.map((p) => p.id), codes);
  if (!parsed) throw new AiError(`${judge.label}: 답이 정해진 모양이 아닙니다.`, a.who || undefined);
  return { judge: judge.key, round: turn, ...parsed, model: a.model, by: a.who, ms: a.ms };
}
