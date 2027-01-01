import "server-only";

// ============================================================
//  원고 — 클로드 코드가 적어 온 일을 먼저 검사해 두었다가, 번호로 올린다
// ------------------------------------------------------------
//  한 번 올린 성과는 지워지지 않고 기록에 남는다. 그래서 올리기 전에 검사하고 무엇이 올라갈지부터 보여 준다.
//  맞지 않는 줄만 까닭을 붙여 돌려주고 나머지는 보관해 둔다. 올릴 때는 원고 번호만 보내므로 긴 글을 두 번 적지 않고,
//  올리다 끊겨도 남은 것만 이어서 올린다.
//  여기의 검사는 미리 알려 주려는 것이다. 마지막 검사는 올리는 동작(actions.ts)이 저장하는 순간에 한 번 더 한다.
// ============================================================
import { fitJosa } from "../../blind";
import { appendAt, itemAt, recounted, whoAdded } from "../../content";
import { itemNo, sameStory, shortId, type ItemInput, type PerfItem } from "../../model";
import { BIZ_SHORT, TYPE_RULE } from "../../rules";
import { monthName } from "../../steps";
import { LONGEST, sanitizeItem, tooLong } from "../../tidy";
import { actionsOf, mine } from "../actions";
import { refs } from "../store";
import { linkTo, stopNow } from "./say";
import { dealOf, findItem, monthFor, nameOf, personOf, type World } from "./world";

export interface Help { to?: number; to_new?: number; to_text?: string; via?: string; how: string; proof?: string }
export interface SentItem {
  title: string; summary: string; biz: string; type: string; group?: string; start?: string; end: string;
  people: { name: string; did?: string; share: number }[];
  other?: { share: number; who?: string };
  qty?: { label: string; before?: number; after: number; unit?: string; source?: string }[];
  money?: { amount?: number; note?: string };
  contract?: string; baseline?: string;
  evidence?: { label: string; url?: string; note?: string }[];
  helps?: Help[];
}
export interface SentAdd { no: number; date: string; text: string; people?: string[]; qty_after?: number; evidence?: { label: string; url?: string } }
/** 도운 성과 — 있는 것은 문서 번호로, 같은 원고의 것은 몇째 줄인지로 적어 둔다 */
type Tie = Omit<Help, "to" | "to_new" | "to_text"> & { to?: string; line?: number; toText?: string; month: string };
type Line =
  | { kind: "new"; title: string; month: string; input: ItemInput; ties: Tie[] }
  | { kind: "add"; title: string; month: string; id: string; no: number; text: string; who: string[]; qtyAfter?: number; url?: string; urlLabel?: string };
interface Kept {
  who: string;
  at: number;
  /** 줄 번호 → 내용. 여러 겹의 목록은 Firestore 가 받지 않아 글로 둔다 */
  lines: string;
  done: Record<string, { id: string; no: number }>;
  tied: string[];
}
export const DRAFT_MAX = 20;
const KEEP_MS = 7 * 86_400_000;
/** 서로 다른 성과끼리는 가장 비슷한 짝도 이만큼 닮지 않았다 (2026년 12월 71건) — 넘으면 같은 일인지 묻는다 */
const ALIKE = 0.34;
const SAME = 0.8;

/** 보낸 칸 → 저장하는 칸. was 는 고치기에서 지금 적힌 것 — 말하지 않은 계약과 묶음, 몫만 고친 사람의 한 일은 그대로 둔다 */
export async function inputOf(w: World, s: SentItem, was?: PerfItem): Promise<Record<string, unknown>> {
  const deal = s.contract?.trim() ? (await dealOf(w, s.contract)).id : s.contract === undefined ? was?.money?.projectId : undefined;
  const same = (e: { label: string; url?: string; note?: string }) => was?.evidence.find((x) => x.label === e.label && (x.url ?? "") === (e.url ?? ""))?.id;
  return {
    title: s.title, summary: s.summary, biz: s.biz, type: s.type, rootLabel: s.group ?? "", start: s.start, end: s.end,
    ...(was && s.group === was.rootLabel ? { root: was.root } : {}),
    people: s.people.map((p) => { const id = personOf(w, p.name); return { id, did: p.did?.trim() || was?.people.find((x) => x.id === id)?.did, claim: p.share }; }),
    other: s.other?.share ?? 0, otherWho: s.other?.who,
    qty: (s.qty ?? []).map((q) => ({ label: q.label, before: q.before ?? 0, after: q.after, unit: q.unit ?? "개", source: q.source })),
    money: deal || s.money ? { amount: s.money?.amount ?? 0, note: s.money?.note, projectId: deal } : undefined,
    baseline: s.baseline,
    evidence: (s.evidence ?? []).map((e) => ({ id: same(e), label: e.label, url: e.url, note: e.note })),
  };
}

/** 근거 주소 — 끝의 / 와 물음표 뒤는 빼고 견준다 */
const spot = (u?: string) => u?.replace(/^https?:\/\//i, "").replace(/[?#].*$/, "").replace(/\/+$/, "").toLowerCase();
/** 저장을 막지는 않지만 한 번 더 볼 것 */
function notesOf(w: World, v: ItemInput, month: string): string[] {
  const me = w.gate.me.id;
  const live = w.items.filter((i) => !i.void);
  const near = live.map((i) => ({ i, like: sameStory(i, v) })).sort((a, b) => b.like - a.like)[0];
  const urls = new Set(v.evidence.map((e) => spot(e.url)).filter((u): u is string => !!u));
  const shared = live.filter((i) => i.id !== near?.i.id && i.evidence.some((e) => urls.has(spot(e.url) ?? "")));
  const kin = live.filter((i) => i.root === v.root);
  const cite = (rows: PerfItem[]) => rows.slice(0, 4).map((i) => `${itemNo(i)} 「${i.title}」`).join(", ");
  return [
    ...(near && near.like > ALIKE ? [`${itemNo(near.i)} 「${near.i.title}」${fitJosa(near.i.title, "과")} 비슷합니다. 같은 일에 더한 것이면 새로 만들지 말고 adds 로 덧붙여 주세요.`] : []),
    ...(shared.length ? [`같은 주소를 근거로 든 성과가 있습니다: ${cite(shared)}. 같은 일이면 adds 로 덧붙여 주세요.`] : []),
    ...(kin.length ? [`묶음 「${v.rootLabel}」에 이미 있는 성과와 함께 한 번에 잽니다: ${cite(kin)}`] : []),
    ...(!v.evidence.length ? ["근거가 하나도 없습니다. 이대로면 「말로만 있음」으로 봐서 점수가 많이 낮습니다."] : []),
    ...(TYPE_RULE[v.type].money && !v.money?.amount && !v.money?.projectId ? ["금액도 계약 코드도 없어 가장 작은 크기로 잽니다."] : []),
    ...(v.money?.projectId && !TYPE_RULE[v.type].money ? [`${TYPE_RULE[v.type].label} 유형은 금액으로 재지 않습니다. 계약이 확정된 일이면 sales 로 적어 주세요.`] : []),
    ...(v.other > 0 && !v.otherWho ? ["네 사람 밖에서 누가 무엇을 했는지(other.who)가 비어 있습니다."] : []),
    ...(v.people.some((p) => !p.did) ? [`${v.people.filter((p) => !p.did).map((p) => nameOf(w, p.id)).join(" · ")} 님이 한 일(did)이 비어 있습니다.`] : []),
    ...(!v.people.some((p) => p.id === me) ? [`${w.gate.me.name} 님의 이름이 없습니다. 다른 사람이 한 일을 대신 올리는 것이 맞는지 봐 주세요.`] : []),
    ...(v.qty.some((q) => q.before > q.after) ? ["지금 전체 수(after)가 전부터 있던 수(before)보다 작습니다."] : []),
    ...(month !== w.today.slice(0, 7) ? [`끝난 날이 ${monthName(month)}이라 ${monthName(month)} 성과로 올라갑니다.`] : []),
  ];
}

interface Checked { line?: Line; bad?: string; notes: string[] }
async function checkItem(w: World, s: SentItem, at: number, total: number): Promise<Checked> {
  const month = monthFor(w, s.end, "끝난 날(end)");
  const names = s.people.map((p) => personOf(w, p.name));
  if (new Set(names).size < names.length) throw new Error("같은 사람이 두 번 적혀 있습니다. 한 줄로 합쳐 주세요.");
  const checked = sanitizeItem(await inputOf(w, s), w.gate.settings.execs);
  if (!checked.ok) throw new Error(checked.error);
  const input = checked.value;
  const live = w.items.filter((i) => !i.void);
  const twin = live.find((i) => sameStory(i, input) > SAME);
  if (twin) throw new Error(`${itemNo(twin)} 「${twin.title}」${fitJosa(twin.title, "과")} 거의 같습니다. 더한 일이 있으면 그것만 adds 로 덧붙여 주세요.`);
  const deal = input.money?.projectId;
  const holder = deal ? live.find((i) => itemAt(i, month).money?.projectId === deal || i.money?.projectId === deal) : undefined;
  if (holder) throw new Error(`이 계약은 이미 ${itemNo(holder)} 「${holder.title}」에 있습니다. 더한 일이면 adds 로 덧붙이고, 몫이 다르면 performance_reply 의 object(share)로 남겨 주세요.`);
  const twice = recounted(input, live);
  if (twice) throw new Error(twice);
  const ties = (s.helps ?? []).map((h): Tie => {
    const { to, to_new: line, to_text: toText, ...rest } = h;
    if (to !== undefined) {
      const t = findItem(w, to);
      // 뒤 달에 처음 올린 성과를 도운 것이면 그 달에 잇는다
      return { ...rest, to: t.id, month: t.month > month ? t.month : month };
    }
    if (line !== undefined) {
      if (line === at || line < 1 || line > total) throw new Error(`helps 의 to_new(${line})는 이 원고의 다른 줄 번호(1~${total})여야 합니다.`);
      return { ...rest, line, month };
    }
    if (!toText?.trim()) throw new Error("helps 에는 to(성과 번호) · to_new(이 원고의 몇째 줄) · to_text(아직 성과가 없는 결과) 가운데 하나가 있어야 합니다.");
    return { ...rest, toText, month };
  });
  const long = ties.map((t) => tooLong("어떻게 도왔나(how)", t.how, LONGEST.how) ?? tooLong("이어졌다는 근거(proof)", t.proof, LONGEST.how) ?? tooLong("사이에 있는 사람(via)", t.via, 60) ?? tooLong("무엇을 도왔나(to_text)", t.toText, 120)).find(Boolean);
  if (long) throw new Error(long);
  const aims = ties.map((t) => t.to ?? t.line).filter((x) => x !== undefined);
  if (new Set(aims).size < aims.length) throw new Error("helps 에 같은 성과가 두 번 있습니다. 하나로 모아 적어 주세요.");
  const aimed = ties.map((t) => (t.to ? `${itemNo(w.items.find((i) => i.id === t.to)!)} 「${w.items.find((i) => i.id === t.to)!.title}」` : t.line ? `이 원고의 ${t.line}번` : `「${t.toText}」`));
  return {
    line: { kind: "new", title: input.title, month, input, ties },
    notes: [...notesOf(w, input, month), ...(aimed.length ? [`${aimed.join(", ")}${fitJosa(aimed[aimed.length - 1], "을")} 도왔다고 잇습니다. 심사가 인정하면 그쪽 점수 일부가 이 성과로 옵니다. 실제로 이어진 일인지 사용자에게 물어봐 주세요.`] : [])],
  };
}
function checkAdd(w: World, s: SentAdd): Checked {
  const month = monthFor(w, s.date, "한 날(date)");
  const i = findItem(w, s.no);
  if (i.month > month) throw new Error(`${itemNo(i)} 「${i.title}」${fitJosa(i.title, "은")} ${monthName(i.month)}에 처음 올린 성과라 ${monthName(month)} 날짜로는 덧붙일 수 없습니다.`);
  const text = s.text.trim();
  if (text.length < 5) throw new Error("무엇을 더 했는지 text 에 적어 주세요.");
  const long = tooLong("더한 일(text)", text, LONGEST.entry);
  if (long) throw new Error(long);
  const me = w.gate.me.id;
  if (i.entries.some((e) => e.month === month && e.by === me && e.text === text)) throw new Error("같은 글을 이미 덧붙였습니다.");
  const cur = itemAt(i, month);
  const [q] = cur.qty;
  if (s.qty_after && !q) throw new Error(`${itemNo(i)}에는 수량이 적혀 있지 않아 qty_after 를 쓸 수 없습니다. 수는 text 에 적거나, performance_edit 로 qty 를 먼저 적어 주세요.`);
  if (s.qty_after && s.qty_after < q.after) throw new Error(`「${q.label}」이 이미 ${q.after.toLocaleString("ko-KR")}${q.unit}입니다. qty_after 에는 더한 수가 아니라 지금 전체 수를 적어 주세요.`);
  const who = (s.people ?? []).map((n) => personOf(w, n));
  const inside = mine(i, w.gate);
  // 올린 뒤의 몫 — 저장하는 쪽과 같은 식으로 미리 낸다. 그 달에 처음 덧붙이면 몫을 새로 나눈다
  const order = w.gate.settings.execs;
  const { people } = appendAt(i, month, { who: whoAdded(cur, me, order.filter((e) => who.includes(e)), !inside), text, by: me, now: 0, order }).body;
  const team = people.map((p) => `${nameOf(w, p.id)} ${p.claim}%`).join(" · ");
  return {
    line: { kind: "add", title: i.title, month, id: i.id, no: i.no, text, who, qtyAfter: s.qty_after, url: s.evidence?.url, urlLabel: s.evidence?.label },
    notes: [
      ...(inside ? [] : [`${w.gate.me.name} 님의 이름이 없는 성과입니다. 덧붙이면 함께 한 사람으로 들어갑니다.`]),
      cur.at !== month
        ? `${monthName(month)}에 처음 덧붙이는 것이라 ${monthName(month)} 몫을 이 일을 한 사람끼리 새로 나눕니다: ${team}. 함께 한 임원이 있으면 people 에 모두 적고, 몫이 다르면 올린 뒤 performance_edit 로 고쳐 주세요.`
        : `몫은 지금 적힌 대로 둡니다: ${team}. 이 일로 몫이 달라지면 올린 뒤 performance_edit 로 고쳐 주세요.`,
      ...(!inside && who.some((p) => p !== me) ? ["이름이 없는 성과에는 본인이 한 일만 덧붙일 수 있습니다. people 은 쓰지 않고 본인 이름으로 올립니다."] : []),
      ...(month !== w.today.slice(0, 7) ? [`한 날이 ${monthName(month)}이라 ${monthName(month)}에 더해집니다.`] : []),
    ],
  };
}

const headOf = (w: World, l: Line) => (l.kind === "add" ? `성과 ${l.no} 「${l.title}」에 덧붙임 (${monthName(l.month)}) — ${l.text.slice(0, 140)}${l.text.length > 140 ? "…" : ""}`
  : `새 성과 「${l.title}」 (${monthName(l.month)} · ${BIZ_SHORT[l.input.biz]} · ${TYPE_RULE[l.input.type].label} · ${[...l.input.people.map((p) => `${nameOf(w, p.id)} ${p.claim}%`), ...(l.input.other ? [`네 사람 밖 ${l.input.other}%`] : [])].join(" · ")} · 근거 ${l.input.evidence.length}개)`);

/** 검사하고 보관한다. 줄 번호는 items 부터 차례로, adds 는 그 뒤로 이어진다 */
export async function makeDraft(w: World, items: SentItem[], adds: SentAdd[]): Promise<string> {
  if (!items.length && !adds.length) throw new Error("올릴 것이 없습니다. 새 성과는 items 에, 이미 있는 성과에 더한 일은 adds 에 적어 주세요.");
  if (items.length + adds.length > DRAFT_MAX) throw new Error(`한 번에 ${DRAFT_MAX}건까지입니다. 나눠서 보내 주세요.`);
  const rows: Checked[] = [];
  for (const [n, s] of [...items, ...adds].entries()) {
    try {
      const got = n < items.length ? await checkItem(w, s as SentItem, n + 1, items.length) : checkAdd(w, s as SentAdd);
      // 원고 안에서 서로 겹치는 것
      const l = got.line!;
      const before = rows.flatMap((r, k) => (r.line?.kind === "new" ? [{ k: k + 1, v: r.line.input }] : []));
      if (l.kind === "new") {
        const twin = before.find((b) => sameStory(b.v, l.input) > SAME);
        if (twin) throw new Error(`이 원고의 ${twin.k}번과 거의 같습니다. 하나로 합쳐 주세요.`);
        const deal = before.find((b) => l.input.money?.projectId && b.v.money?.projectId === l.input.money.projectId);
        if (deal) throw new Error(`이 원고의 ${deal.k}번과 같은 계약입니다. 계약 하나는 성과 하나이니 합쳐 주세요.`);
        const again = recounted(l.input, before.map((b) => ({ ...b.v, id: `line-${b.k}`, no: b.k }) as unknown as PerfItem));
        if (again) throw new Error(`이 원고의 다른 줄과 같은 수를 셌습니다. ${again}`);
      }
      rows.push(got);
    } catch (e) {
      if (!(e instanceof Error)) throw e;
      rows.push({ bad: e.message, notes: [] });
    }
  }
  const good = rows.filter((r) => r.line).length;
  const r = refs(w.db);
  const mine = await r.drafts.where("who", "==", w.gate.me.id).get();
  await Promise.all(mine.docs.filter((d) => Number(d.data().at) < Date.now() - KEEP_MS).map((d) => d.ref.delete()));
  const id = `${shortId()}`;
  if (good) await r.drafts.doc(id).set({ who: w.gate.me.id, at: Date.now(), lines: JSON.stringify(rows.map((x) => x.line ?? null)), done: {}, tied: [] } satisfies Kept);
  const text = rows.map((x, n) => {
    const s = n < items.length ? (items[n].title ?? "") : `성과 ${adds[n - items.length].no}에 덧붙일 것`;
    return [x.line ? `${n + 1}. ${headOf(w, x.line)}` : `${n + 1}. [고쳐야 함] 「${s}」: ${x.bad}`, ...x.notes.map((t) => `   · ${t}`)].join("\n");
  });
  return [
    good ? `원고 ${id} — ${good}건을 올릴 수 있습니다. 아직 올라가지 않았습니다.` : "올릴 수 있는 것이 없습니다.",
    ...text,
    "",
    ...(good ? [`사용자에게 무엇을 올리는지 제목과 몫을 짧게 보여 주고, performance_upload 를 draft: "${id}" 로 불러 올립니다. 몫이나 사실을 확인하지 못한 것이 있으면 올리기 전에 묻습니다.`] : []),
    ...(good < rows.length ? ["「고쳐야 함」인 줄은 이 원고에서 빠졌습니다. 그 줄만 고쳐 performance_draft 를 다시 부르면 새 원고가 됩니다."] : []),
  ].join("\n");
}

interface Went { lines: (Line | null)[]; done: Kept["done"]; only?: number[]; told: number[]; left: number[]; bad: { n: number; why: string }[]; untied: string[]; loose: string[]; stop?: string }
/** 올린 뒤에 돌려주는 글 — 고른 줄과 올라간 줄, 남은 줄을 견줘 다음에 무엇을 할지 말한다 */
function wentText(w: World, { lines, done, only = [], told, left, bad, untied, loose, stop }: Went): string {
  const all = lines.flatMap((l, k) => (l ? [k + 1] : []));
  const row = (n: number) => `${n}. 성과 ${done[n].no} 「${lines[n - 1]!.title}」${lines[n - 1]!.kind === "add" ? "에 덧붙임" : ""} (${monthName(lines[n - 1]!.month)}) ${linkTo(w, { id: done[n].id }, lines[n - 1]!.month)}`;
  const earlier = all.filter((n) => done[n] && !told.includes(n));
  const wrong = only.filter((n) => !all.includes(n));
  const rest = all.filter((n) => !done[n] && !left.includes(n) && !bad.some((b) => b.n === n));
  return [
    told.length ? `${told.length}건을 올렸습니다.` : all.every((n) => done[n]) ? "이 원고는 이미 모두 올렸습니다." : "이번에 올린 것이 없습니다.",
    ...told.map(row),
    ...(earlier.length ? ["\n앞서 올린 것", ...earlier.map(row)] : []),
    ...(wrong.length ? [`\n${wrong.join(", ")}번은 이 원고에 없거나 「고쳐야 함」으로 빠진 줄이라 올리지 않았습니다. 고쳐서 performance_draft 로 다시 보내 주세요.`] : []),
    ...(bad.length ? ["\n올리지 못한 것", ...bad.map((b) => `${b.n}. 「${lines[b.n - 1]!.title}」: ${b.why}`), "까닭을 고쳐 그 줄만 performance_draft 로 다시 보내 주세요."] : []),
    ...(left.length ? [`\n${left.length}건이 남았습니다 (${left.join(", ")}번). 시간이 다 되어 멈춘 것이니 같은 원고 번호로 performance_upload 를 한 번 더 불러 주세요.`] : []),
    ...(rest.length ? [`\n아직 올리지 않은 줄: ${rest.map((n) => `${n}번 「${lines[n - 1]!.title}」`).join(", ")}. 사용자가 올리자고 하면 같은 원고 번호로 다시 부릅니다.`] : []),
    ...(untied.length ? ["\n올라갔지만 잇지 못한 것", ...untied, "까닭을 보고 performance_link 로 이어 주세요."] : []),
    ...(loose.length ? [`\n${loose.join("\n")}`] : []),
    ...(told.length ? [`\n사용자에게 번호와 주소를 알려 주세요. ${stop ? `지금은 심사를 시작하지 못합니다. ${stop} 점수는 그 뒤에 나온다고 말해 주세요.` : "심사는 켜져 있는 임원의 PC가 저절로 합니다. 몇 분 뒤에 이 대화에서 점수를 물어보면 까닭까지 알려 주겠다고 말해 주세요 (performance_read)."}`] : []),
  ].join("\n");
}

/** 원고를 올린다 — 이미 올린 줄은 건너뛰고, until 이 지나면 남기고 돌아온다 */
export async function uploadDraft(w: World, id: string, only: number[] | undefined, until: number): Promise<string> {
  const ref = refs(w.db).drafts.doc(/^[a-z0-9]{1,20}$/.test(id) ? id : "-");
  const kept = (await ref.get()).data() as Kept | undefined;
  if (!kept || kept.who !== w.gate.me.id) throw new Error(`원고 「${id}」를 찾지 못했습니다. 원고는 이레 동안만 남아 있습니다. performance_draft 로 다시 만들어 주세요.`);
  const lines = JSON.parse(kept.lines) as (Line | null)[];
  const done = { ...kept.done };
  const tied = new Set(kept.tied);
  const act = actionsOf(w.db, w.gate);
  /** 올라간 줄 — 새 성과는 잇기와 함께 저장하므로, 그 잇기도 끝난 것으로 적어야 두 번 잇지 않는다 */
  const landed = (n: number, l: Line, at: { id: string; no: number }) => {
    done[n] = at;
    if (l.kind === "new") l.ties.forEach((t, i) => t.line === undefined && t.month === l.month && tied.add(`${n}-${i}`));
  };
  // 저장은 됐는데 답을 받기 전에 끊긴 것 — 성과에 적어 둔 원고 번호로 알아본다
  const kin = await refs(w.db).items.where("from", ">=", `${id}:`).where("from", "<", `${id};`).get();
  kin.docs.forEach((d) => {
    const n = Number(String(d.data().from).split(":")[1]);
    const l = lines[n - 1];
    if (l && !done[n]) landed(n, l, { id: d.id, no: Number(d.data().no) });
  });
  const save = () => ref.update({ done, tied: [...tied] });
  const told: number[] = [];
  const left: number[] = [];
  const bad: Went["bad"] = [];
  const untied: string[] = [];
  for (const [k, l] of lines.entries()) {
    const n = k + 1;
    if (!l || done[n] || (only?.length && !only.includes(n))) continue;
    if (Date.now() > until) {
      left.push(n);
      continue;
    }
    try {
      if (l.kind === "new") {
        const links = l.ties.filter((t) => t.line === undefined && t.month === l.month).map(({ line: _, month: __, ...t }) => t);
        const made = await act["item.save"]({ month: l.month, input: l.input, links, from: `${id}:${n}` });
        landed(n, l, { id: made.id, no: made.no });
      } else {
        const old = w.items.find((i) => i.id === l.id);
        if (!old?.entries.some((e) => e.month === l.month && e.by === w.gate.me.id && e.text === l.text)) await act["item.append"]({ ...l });
        landed(n, l, { id: l.id, no: l.no });
      }
      told.push(n);
      await save();
    } catch (e) {
      if (!(e instanceof Error)) throw e;
      // 같은 원고를 두 번 겹쳐 불렀으면 다른 쪽이 먼저 올렸을 수 있다
      const twin = l.kind === "new" && !done[n] ? (await refs(w.db).items.where("from", "==", `${id}:${n}`).limit(1).get()).docs[0] : undefined;
      if (twin) landed(n, l, { id: twin.id, no: Number(twin.data().no) });
      else if (!done[n]) bad.push({ n, why: e.message });
    }
  }
  // 같은 원고의 다른 줄이나, 뒤 달의 성과를 도운 것 — 양쪽이 다 올라간 뒤에 잇는다
  for (const [k, l] of lines.entries()) {
    if (l?.kind !== "new" || !done[k + 1]) continue;
    for (const [i, t] of l.ties.entries()) {
      const key = `${k + 1}-${i}`;
      const to = t.to ?? (t.line ? done[t.line]?.id : undefined);
      if (tied.has(key) || Date.now() > until || (!to && !t.toText)) continue;
      const other = t.line ? lines[t.line - 1] : undefined;
      const month = [l.month, t.month, other?.month ?? ""].sort().pop()!;
      try {
        // 이은 뒤 원고에 적기 전에 끊긴 것이면 이미 이어져 있다
        if (!w.links.some((x) => x.from === done[k + 1].id && x.to && x.to === to && !x.until)) await act["link.save"]({ from: done[k + 1].id, to, toText: t.toText, via: t.via, how: t.how, proof: t.proof, month });
      } catch (e) {
        if (!(e instanceof Error)) throw e;
        untied.push(`${k + 1}번: ${e.message}`);
      }
      tied.add(key);
      await save();
    }
  }
  const loose = lines.flatMap((l, k) => (l?.kind === "new" && done[k + 1] ? l.ties.filter((t, i) => t.line && !tied.has(`${k + 1}-${i}`)).map((t) =>
    `${k + 1}번이 도운 ${t.line}번은 ${!lines[t.line! - 1] ? "이 원고에서 빠졌습니다. 다시 올린 뒤 performance_link 로 이어 주세요." : bad.some((b) => b.n === t.line) ? "올리지 못했습니다. 다시 올린 뒤 performance_link 로 이어 주세요." : "그 줄을 올리면 저절로 이어집니다."}`) : []));
  return wentText(w, { lines, done, only, told, left, bad, untied, loose, stop: told.length ? await stopNow(w).catch(() => undefined) : undefined });
}
