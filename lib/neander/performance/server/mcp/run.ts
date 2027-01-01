import "server-only";

// ============================================================
//  도구가 하는 일 — 읽기 · 고치기 · 잇기 · 답하기 (원고와 올리기는 draft.ts)
// ------------------------------------------------------------
//  바꾸는 일은 모두 화면과 같은 동작(actions.ts)을 부른다. 누가 고칠 수 있는지, 무엇이 겹치는지는 거기서 가린다.
//  사람이 보지 않은 내용을 확인하거나 덮어쓰지 않게, 고치기와 확인은 읽을 때 받은 print 를 함께 보내야 한다.
// ============================================================
import { NEANDER_COL } from "@/lib/neander/collections";
import type { FinProjectDoc } from "@/lib/neander/finance/project";
import { fitJosa } from "../../blind";
import { bodyPrint, contentMonth, itemAt } from "../../content";
import { itemNo, type ObjectionKind, type PerfItem } from "../../model";
import type { Biz } from "../../rules";
import { monthName, won } from "../../steps";
import { isIn, toConfirm, toSee } from "../../todo";
import { actionsOf } from "../actions";
import { readProjects } from "../facts";
import { candidatesOf, compute } from "../service";
import { asItem, refs } from "../store";
import { inputOf, makeDraft, uploadDraft, type SentAdd, type SentItem } from "./draft";
import { startText } from "./guide";
import { detailOf, fieldsOf, lineOf, linkTo, resultOf, todoOf } from "./say";
import { findItem, itemsIn, monthFor, monthIn, nameOf, personOf, type World } from "./world";

/** 도구 하나는 60초 안에 답해야 한다 — 올리기와 여러 건 답하기는 이만큼 하고 나머지를 남긴다 */
const WORK_MS = 40_000;
const named = (i: Pick<PerfItem, "no" | "title">, josa = "") => `${itemNo(i)} 「${i.title}」${josa && fitJosa(i.title, josa)}`;
/** 아직 확정하지 않은 달 — 먼저 볼 달부터 셋까지 */
const openMonths = (w: World) => [w.home, ...w.open.filter((m) => m !== w.home)].slice(0, 3);
const seenAll = (w: World, months: string[]) => Promise.all(months.map(async (month) => ({ month, c: await compute(w.db, w.gate, month) })));
const squash = (t: string) => t.replace(/\s/g, "").toLowerCase();
/**
 * 사용자가 본 내용이 적힌 달 — 달을 말하지 않았으면 print 가 맞는 열린 달을 찾는다. 12월 내용을 보고 한 답이 1월에 남지 않게.
 * 두 달의 내용이 같으면 아직 답하지 않은(left) 달부터.
 */
export function monthSeen(w: World, raw: PerfItem, a: { month?: string; print?: number }, left?: (i: PerfItem, month: string) => boolean): string {
  if (a.month) return monthIn(w, a.month);
  const last = contentMonth(raw);
  const same = a.print === undefined ? [] : [...w.open].sort().filter((m) => { const i = itemAt(raw, m); return i.at === m && bodyPrint(i) === a.print; });
  return same.find((m) => left?.(itemAt(raw, m), m)) ?? (same.includes(last) ? last : same[0] ?? last);
}

interface Reply { no: number; kind: "confirm" | "unconfirm" | "join" | "not_me" | "seen" | "answer" | "object"; print?: number; text?: string; objection?: ObjectionKind; month?: string }
async function reply(w: World, act: ReturnType<typeof actionsOf>, r: Reply): Promise<string> {
  const raw = findItem(w, r.no);
  const me = w.gate.me.id;
  const month = monthSeen(w, raw, r, r.kind === "confirm" ? (i, m) => toConfirm(i, me, m) : r.kind === "seen" ? (i, m) => toSee(i, me, m) : undefined);
  const cur = itemAt(raw, month);
  const to = { id: raw.id, month };
  const at = monthName(month);
  if ((r.kind === "confirm" || r.kind === "seen") && r.print === undefined) throw new Error("사용자가 본 내용의 print 를 함께 보내 주세요. performance_read 나 performance_list (todo: true) 에 나옵니다.");
  switch (r.kind) {
    case "confirm":
      await act["item.confirm"]({ month, list: [{ id: raw.id, seen: r.print }], on: true });
      return `${at}의 내용과 몫이 맞다고 확인했습니다.${cur.people.every((p) => p.id === me || cur.confirms[p.id]) ? " 함께 한 사람이 모두 확인해 적힌 몫대로 나눕니다." : ""}`;
    case "unconfirm":
      await act["item.confirm"]({ month, list: [{ id: raw.id }], on: false });
      return `${at}에 한 확인을 거뒀습니다.`;
    case "join":
      await act["item.join"]({ ...to, did: r.text });
      return `${at}에 함께 한 사람으로 들어갔습니다. 몫은 0%에서 시작하고, 심사와 함께 한 사람들의 확인으로 정해집니다.`;
    case "not_me":
      if (isIn(cur, me)) throw new Error("아직 함께 한 사람으로 적혀 있습니다. performance_edit 로 people 에서 본인을 빼고 나머지 몫을 더해 100으로 맞춰 주세요.");
      await act["item.join"]({ ...to, on: false });
      return "이름이 빠진 것이 맞다고 남겼습니다.";
    case "seen":
      await act["item.seen"]({ ...to, seen: r.print, on: true });
      return `${at}의 내용과 근거를 보았다고 남겼습니다.`;
    case "answer":
      // 물음에는 답했다는 표시만 남는다 — 적어 보낸 답을 말없이 버리지 않는다
      if (r.text?.trim()) throw new Error("답한 글은 여기에 저장되지 않아 표시도 남기지 않았습니다. 먼저 performance_edit 나 performance_draft 의 adds 로 그 성과에 적고, 그 뒤에 text 없이 answer 를 보내 주세요.");
      await act["item.answer"](to);
      return "물음을 확인했다고 남겼습니다.";
    case "object":
      if (!r.objection) throw new Error("어떤 이의인지 objection 에 적어 주세요 (fact · share · before · overlap · missing).");
      await act["item.object"]({ ...to, kind: r.objection, text: r.text });
      return `${at}에 이의를 남겼습니다. 심사 AI가 이의를 읽고 다시 심사합니다.`;
  }
}

type Tool = (w: World, a: never, start: number) => Promise<string>;
export const RUN = {
  async performance_start(w: World) {
    const [seen, books] = await Promise.all([seenAll(w, openMonths(w)), Promise.all(openMonths(w).slice(0, 2).map(async (month) => ({ month, ...(await candidatesOf(w.db, month)) })))]);
    return startText(w, seen, books);
  },
  performance_draft: (w: World, { items = [], adds = [] }: { items?: SentItem[]; adds?: SentAdd[] }) => makeDraft(w, items, adds),
  performance_upload: (w: World, { draft, only }: { draft: string; only?: number[] }, start: number) => uploadDraft(w, draft.trim(), only, start + WORK_MS),

  async performance_list(w: World, a: { month?: string; person?: string; biz?: Biz; query?: string; todo?: boolean }) {
    if (a.todo) {
      const rows = (await seenAll(w, a.month ? [monthIn(w, a.month)] : openMonths(w))).map(({ month, c }) => ({ month, todo: todoOf(w, month, c, true) })).filter((x) => x.todo.length);
      if (!rows.length) return `${w.gate.me.name} 님이 확인하거나 답할 것이 없습니다.`;
      return [...rows.flatMap((x) => [`# ${w.gate.me.name} 님이 할 일 (${monthName(x.month)})`, ...x.todo, ""]), "열 건쯤씩 나눠 번호 · 제목 · 내 몫과 「내가 한 일」로 적힌 글을 그대로 보여 줍니다. 그것을 본 사용자가 맞다고 한 번호만 performance_reply 로 남기고, print 와 month 는 적힌 그대로 함께 보냅니다. 내용을 고쳐 달라고 하면 performance_edit 입니다."].join("\n");
    }
    const month = monthIn(w, a.month);
    const who = a.person ? personOf(w, a.person) : undefined;
    const q = squash(a.query ?? "");
    const rows = itemsIn(w, month).filter((i) => (!who || isIn(i, who)) && (!a.biz || i.biz === a.biz) && (!q || squash([i.title, i.rootLabel, i.summary, ...i.people.map((p) => p.did)].join("|")).includes(q)));
    const c = await compute(w.db, w.gate, month);
    return [`# ${monthName(month)}에 있는 성과 ${rows.length}건${q ? ` (「${a.query}」)` : ""}`, ...rows.sort((x, y) => y.no - x.no).map((i) => lineOf(w, i, month, c)), ...(rows.length ? [] : ["다른 낱말이나 다른 달로 찾아 보세요."])].join("\n");
  },

  async performance_read(w: World, a: { no: number; month?: string }) {
    const raw = findItem(w, a.no);
    const month = a.month ? monthIn(w, a.month) : contentMonth(raw);
    if (raw.month > month) throw new Error(`${named(raw, "은")} ${monthName(raw.month)}에 처음 올린 성과입니다.`);
    const c = await compute(w.db, w.gate, month);
    return detailOf(w, c.items.find((i) => i.id === raw.id) ?? itemAt(raw, month), month, c);
  },

  async performance_edit(w: World, a: { no: number; print: number; set?: Partial<SentItem>; add_evidence?: NonNullable<SentItem["evidence"]>; month?: string }) {
    const raw = findItem(w, a.no);
    const month = monthSeen(w, raw, a);
    const cur = itemAt(raw, month);
    if (bodyPrint(cur) !== a.print) throw new Error("print 가 지금 내용과 다릅니다. 그 사이에 누가 고쳤을 수 있으니 performance_read 로 다시 읽고, 지금 내용을 보며 고쳐 주세요.");
    const set = a.set ?? {};
    const have = set.evidence ?? cur.evidence;
    const more = (a.add_evidence ?? []).filter((e) => !have.some((x) => x.label === e.label && (x.url ?? "") === (e.url ?? "")));
    if (!Object.keys(set).length && !more.length) throw new Error("고칠 것이 없습니다. set 에 바꿀 칸을, 또는 add_evidence 에 아직 없는 근거를 적어 주세요.");
    // other 와 money 는 안쪽 칸까지 보낸 것만 바뀐다 — 몫만 고치다 누가 했는지가 지워지지 않게
    const was = fieldsOf(w, cur) as unknown as SentItem;
    const fields = { ...was, ...set, ...(set.other ? { other: { ...was.other, ...set.other } } : {}), ...(set.money ? { money: { ...was.money, ...set.money } } : {}) };
    const ends = set.end && set.end !== cur.end ? monthFor(w, set.end, "끝난 날(end)") : month;
    await actionsOf(w.db, w.gate)["item.save"]({ id: raw.id, month, seen: a.print, input: await inputOf(w, { ...fields, evidence: [...(fields.evidence ?? []), ...more] }, cur) });
    const now = itemAt(asItem(raw.id, (await refs(w.db).items.doc(raw.id).get()).data()!), month);
    const me = w.gate.me;
    const again = now.people.filter((p) => p.id !== me.id && cur.confirms[p.id] && !now.confirms[p.id]).map((p) => nameOf(w, p.id));
    return [
      bodyPrint(now) === a.print ? `${named(now, "은")} 보낸 것이 이미 적힌 것과 같아 바뀐 것이 없습니다.` : `${named(now, "을")} 고쳤습니다 (${monthName(month)}). 심사는 저절로 다시 합니다.`,
      `print: ${bodyPrint(now)} · ${linkTo(w, now, month)}`,
      again.length ? `내용이 바뀌어 ${again.join(" · ")} 님의 확인이 지워졌습니다. 다시 확인해 달라고 알려 주세요.` : "",
      now.confirms[me.id] && now.confirms[me.id] !== cur.confirms[me.id] ? `이 내용과 몫에 ${me.name} 님이 확인한 것으로 함께 기록됐습니다. 본인이 한 일로 적힌 글까지 사용자에게 보여 주고, 아니라고 하면 performance_reply 의 unconfirm 으로 거둡니다.` : "",
      ends !== month ? `끝난 날은 ${monthName(ends)}이지만 이 성과는 ${monthName(month)}에 적은 것입니다. ${monthName(ends)}에 한 일은 performance_draft 의 adds 로 덧붙여 주세요.` : "",
    ].filter(Boolean).join("\n");
  },

  async performance_link(w: World, a: { from?: number; to?: number; to_text?: string; via?: string; how?: string; proof?: string; remove?: string }) {
    const act = actionsOf(w.db, w.gate);
    if (a.remove) {
      const l = w.links.find((x) => x.id === a.remove);
      if (!l) throw new Error("그 번호로 이어진 일이 없습니다. performance_read 에서 link 뒤에 적힌 번호를 보내 주세요.");
      await act["link.delete"]({ id: l.id, month: l.month && w.open.includes(l.month) ? l.month : w.home });
      return "이은 것을 지웠습니다.";
    }
    if (a.from === undefined) throw new Error("도운 성과의 번호를 from 에 적어 주세요.");
    const x = findItem(w, a.from);
    const z = a.to === undefined ? undefined : findItem(w, a.to);
    const first = [x.month, z?.month ?? ""].sort().pop()!;
    const month = [...w.open].sort().find((m) => m >= first);
    if (!month) throw new Error("두 성과가 있는 달이 모두 확정돼 더 이을 수 없습니다.");
    await act["link.save"]({ from: x.id, to: z?.id, toText: a.to_text, via: a.via, how: a.how, proof: a.proof, month });
    return `${named(x)} → ${z ? named(z, "으로") : `「${a.to_text}」로`} 이었습니다 (${monthName(month)}부터). 얼마나 도왔는지는 심사가 정합니다.`;
  },

  async performance_reply(w: World, { replies }: { replies: Reply[] }, start: number) {
    const act = actionsOf(w.db, w.gate);
    const out: string[] = [];
    for (const [n, r] of replies.entries()) {
      if (Date.now() > start + WORK_MS) {
        out.push(`시간이 다 되어 ${replies.length - n}건이 남았습니다. 남은 것만 다시 보내 주세요: ${replies.slice(n).map((x) => x.no).join(", ")}`);
        break;
      }
      try {
        out.push(`- 성과 ${r.no}: ${await reply(w, act, r)}${r.text?.trim() && r.kind !== "join" && r.kind !== "object" ? " 함께 보낸 글(text)은 저장되지 않았습니다." : ""}`);
      } catch (e) {
        if (!(e instanceof Error)) throw e;
        out.push(`- 성과 ${r.no}: 하지 못했습니다. ${e.message}`);
      }
    }
    return out.join("\n") || "보낸 답이 없습니다.";
  },

  async performance_remove(w: World, { no, reason }: { no: number; reason: string }) {
    const i = findItem(w, no);
    await actionsOf(w.db, w.gate)["item.void"]({ id: i.id, reason });
    return `${named(i, "을")} 뺐습니다. 점수에서 빠지고, 까닭은 기록에 남습니다.`;
  },

  async performance_result(w: World, a: { month?: string }) {
    const month = monthIn(w, a.month);
    return resultOf(w, month, await compute(w.db, w.gate, month));
  },

  async performance_contracts(w: World, { query = "" }: { query?: string }) {
    const q = squash(query);
    const rows = (await w.db.collection(NEANDER_COL.finProjects).get()).docs
      .map((d) => ({ ...(d.data() as FinProjectDoc), id: d.id }))
      .filter((p) => p.status !== "cancelled" && (!q || squash(`${p.code}|${p.name}|${p.client ?? ""}`).includes(q)))
      .sort((a, b) => (b.startDate ?? "").localeCompare(a.startDate ?? "") || b.code.localeCompare(a.code));
    const facts = await readProjects(w.db, rows.slice(0, 40).map((p) => p.id), w.today.slice(0, 7));
    const holder = new Map(w.items.filter((i) => !i.void).flatMap((i) => [i.money?.projectId, ...Object.values(i.past ?? {}).map((x) => x.money?.projectId)].filter((x): x is string => !!x).map((id) => [id, i] as const)));
    return [
      `# ERP 장부의 계약 ${rows.length}건${q ? ` (「${query}」)` : ""}`,
      ...[...facts.values()].map((p) => `- ${p.code} 「${p.name}」${p.client ? ` ${p.client}` : ""} · ${p.status} · 공급가 ${won(p.supply)}${p.start ? ` · ${p.start}${p.end ? `~${p.end}` : "부터"}` : ""} · ${holder.has(p.id) ? `${named(holder.get(p.id)!)}에 있음` : "성과에 없음"}`),
      ...(rows.length > 40 ? [`밖에 ${rows.length - 40}건이 더 있습니다. query 에 고객이나 계약 이름을 적어 좁혀 주세요.`] : []),
      ...(rows.length ? [] : ["찾는 계약이 없으면 contract 를 비우고 money 에 금액을 적습니다."]),
    ].join("\n");
  },
} satisfies Record<string, Tool>;
export type ToolName = keyof typeof RUN;
