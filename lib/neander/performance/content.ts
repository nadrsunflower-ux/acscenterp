// ============================================================
//  성과 관리 — 달마다 따로 보관하는 내용 (순수 함수)
// ------------------------------------------------------------
//  한 성과가 여러 달에 걸치면 제목 · 사람 · 수량 · 근거 · 확인을 달마다 따로 둔다. 1월에 이어 적어도
//  12월은 12월에 적은 그대로 남아, 아직 확정하지 않은 12월의 점수가 흔들리지 않는다.
//
//    · 성과 문서의 칸에는 가장 나중 달의 내용이 있고, 앞 달의 것은 past 에 있다
//    · 다음 달에 처음 덧붙이면 내용이 넘어간다. 수량은 지난달의 「지금」 이 이번 달의 「이번 달 전」 이 되고,
//      적어 낸 몫은 이번 달에 한 사람끼리 다시 나눈다
//    · 앞 달을 고치면, 뒤 달에서 손대지 않은 칸도 함께 고친다
//    · 이어진 일은 이은 달부터 센다. 앞 달부터 있던 것을 지우면 앞 달에는 남는다
// ============================================================
import { quickHash } from "./blind";
import { canonical } from "./chain";
import { itemNo, nextDay, rootKey, type Evidence, type ItemBody, type MonthDoc, type PerfItem, type PerfLink, type PersonPart, type Qty } from "./model";
import { TYPE_RULE, type PerfType } from "./rules";

const MUST = ["title", "summary", "biz", "type", "root", "rootLabel", "people", "other", "qty", "evidence", "confirms"] as const;
/** 비울 수 있는 칸 */
export const MAY = ["start", "end", "otherWho", "money", "baseline"] as const;
const KEYS = [...MUST, ...MAY];

/** 지금 칸에 적힌 내용은 어느 달의 것인가 */
export const contentMonth = (i: Pick<PerfItem, "at" | "month">) => i.at ?? i.month;
/** 내용만 — 비운 칸(null)은 뺀다 */
const bodyOf = (i: ItemBody): ItemBody => Object.fromEntries(KEYS.flatMap((k) => (i[k] === undefined || i[k] === null ? [] : [[k, i[k]]]))) as unknown as ItemBody;

/** 적힌 내용의 지문 — 확인 · 고치기가 「화면에서 본 바로 그 내용」 에 한 것인지 견준다 */
export function bodyPrint(i: ItemBody): number {
  const { confirms: _, ...rest } = bodyOf(i);
  return quickHash(canonical(rest));
}
/** 근거만 더했나 — 그러면 다른 사람이 한 확인을 그대로 둔다 */
export function onlyProofs(was: ItemBody, now: ItemBody): boolean {
  const rest = (b: ItemBody) => canonical({ ...bodyOf(b), confirms: 0, evidence: 0 });
  return rest(was) === rest(now) && was.evidence.every((e) => now.evidence.some((x) => canonical(x) === canonical(e)));
}

/** 같은 것을 센 수인가 */
export const sameCount = (a: Pick<Qty, "label" | "unit">, b: Pick<Qty, "label" | "unit">) => rootKey(a.label) === rootKey(b.label) && a.unit === b.unit;
/** 다음 달로 넘긴 수량 — 지난달의 「지금」 이 「이번 달 전」 이 된다 */
const rolled = (qty: Qty[]) => qty.map((q) => ({ ...q, before: q.after }));

/** 「보았습니다」 를 저장하는 이름 — 달마다 내용이 다르므로 따로 둔다 */
export const seenKey = (month: string, who: string) => `${month}:${who}`;
const seenAt = (seen: PerfItem["seen"], month: string) => Object.fromEntries(Object.entries(seen ?? {}).filter(([k]) => k.startsWith(`${month}:`)).map(([k, x]) => [k.slice(month.length + 1), x]));

/**
 * 「이번 달」 로 세기 시작하는 날. 앞 달을 말일이 되기 전에 확정했으면 확정한 다음 날부터다 —
 * 그 사이에 한 일이 어느 달에도 들지 못하고 사라지지 않게.
 */
export function sinceOf(month: string, before?: Pick<MonthDoc, "closed">): string {
  const first = `${month}-01`;
  if (!before?.closed) return first;
  const next = nextDay(new Date(before.closed.at + 9 * 3600_000).toISOString().slice(0, 10));
  return next < first ? next : first;
}
/** 끝난 날이 그 달보다 앞인데 그 달에 처음 올린 일 — 그 달에 한 것만 세므로, 앞 달이 열려 있으면 앞 달에 올려야 한다 */
export const isLate = (i: Pick<PerfItem, "month" | "end">, month: string, since = `${month}-01`) => i.month === month && !!i.end && i.end < since;
/** 이 달에 적은 내용이나 덧붙인 기록이 있나 */
export const wroteIn = (i: Pick<PerfItem, "at" | "month" | "entries">, month: string) => contentMonth(i) === month || i.entries.some((e) => e.month === month);
/** 앞 달에 이미 셈한 장부의 계약 — 다른 계약으로 바꿔 끼우면 앞 달에 센 만큼을 빼지 않고 처음부터 다시 세게 된다 */
function boundTo(i: PerfItem, month: string): string | undefined {
  const last = contentMonth(i);
  const written = [...Object.keys(i.past ?? {}), last].sort();
  const dealIn = (m: string) => {
    // 그 달의 내용이 따로 없으면 그보다 앞서 적은 내용으로 심사한 것이다
    const w = written.filter((x) => x <= m).pop();
    return w && TYPE_RULE[i.months[m].verdict?.type]?.money ? (w === last ? i : i.past![w]).money?.projectId : undefined;
  };
  return Object.keys(i.months).filter((m) => m < month).sort().reverse().map(dealIn).find(Boolean);
}

/** 그 달에 본 성과 — 그 달에 적은 내용이 없으면 앞 달의 것을 넘겨서 보여 준다. at 이 그 내용의 달이고, 뒤 달의 일은 하나도 보이지 않는다 */
export function itemAt(i: PerfItem, month: string): PerfItem {
  const { past, jobs, job: _, ...rest } = i;
  const last = contentMonth(i);
  const months = Object.keys(past ?? {}).sort();
  const at = last <= month ? last : months.filter((m) => m <= month).pop() ?? months[0] ?? last;
  const body = at === last ? bodyOf(i) : bodyOf(past![at]);
  MAY.forEach((k) => delete rest[k]);
  const bound = boundTo(i, month);
  return {
    ...rest, ...body, at, ...(bound ? { bound } : {}),
    qty: at < month ? rolled(body.qty) : body.qty,
    entries: i.entries.filter((e) => e.month <= month),
    objections: i.objections.filter((o) => o.month <= month),
    ...(i.seen ? { seen: seenAt(i.seen, at) } : {}),
    months: Object.fromEntries(Object.entries(i.months).filter(([m]) => m <= month)),
    ...(jobs?.[month] ? { job: jobs[month] } : {}),
  };
}
/** 그 달에 이미 있던 성과들 */
export const itemsAt = (items: PerfItem[], month: string) => items.filter((i) => i.month <= month).map((i) => itemAt(i, month));
/** 그 달에 있던 이어진 일 */
export const linksAt = (links: PerfLink[], month: string) => links.filter((l) => (!l.month || l.month <= month) && (!l.until || l.until >= month));

export interface Written {
  at: string;
  past: Record<string, ItemBody>;
  body: ItemBody;
}
/** 그 달의 내용을 적는다. 뒤 달의 내용이 이미 있으면, 거기서 손대지 않은 칸도 함께 바뀐다 */
export function writeAt(i: PerfItem, month: string, patch: Partial<ItemBody>): Written {
  const last = contentMonth(i);
  const was = bodyOf(itemAt(i, month));
  const now = bodyOf({ ...was, ...patch });
  // 앞 달에 센 수보다 작게 「이번 달 전」 을 적을 수 없다
  const months = [...Object.keys(i.past ?? {}), last].sort();
  const before = months.filter((m) => m < month).pop();
  if (before) {
    const known = (before === last ? i : i.past![before]).qty;
    now.qty = now.qty.map((q) => ({ ...q, before: Math.max(q.before, known.find((k) => sameCount(k, q))?.after ?? 0) }));
  }
  if (month > last) return { at: month, past: { ...i.past, [last]: bodyOf(i) }, body: now };
  if (month === last) return { at: last, past: i.past ?? {}, body: now };
  const past = { ...i.past, [month]: now };
  let body = bodyOf(i);
  let [a, b] = [was, now];
  for (const m of months.filter((x) => x > month)) {
    const cur = m === last ? bodyOf(i) : bodyOf(i.past![m]);
    const next = follow(a, b, cur);
    if (m === last) body = next;
    else past[m] = next;
    [a, b] = [cur, next];
  }
  return { at: last, past, body };
}
/** 앞 달을 was → now 로 고쳤을 때 뒤 달의 내용. 몫과 확인은 달마다 따로라 건드리지 않는다 */
function follow(was: ItemBody, now: ItemBody, later: ItemBody): ItemBody {
  const same = (a: unknown, b: unknown) => canonical(a ?? null) === canonical(b ?? null);
  const plain = ["title", "summary", "biz", "type", "root", "rootLabel", "start", "end", "money", "baseline"] as const;
  const moved = Object.fromEntries(plain.filter((k) => same(later[k], was[k])).map((k) => [k, now[k]]));
  const has = (list: Evidence[], e: Evidence) => list.find((x) => x.id === e.id);
  return bodyOf({
    ...later, ...moved,
    qty: later.qty.map((q) => {
      const a = was.qty.find((x) => sameCount(x, q));
      const b = now.qty.find((x) => sameCount(x, q));
      return a && b ? { ...q, before: q.before === a.after ? b.after : q.before, after: q.after === a.after ? b.after : q.after } : q;
    }),
    // 뒤 달에서 고친 근거는 그대로 두고, 손대지 않은 것만 앞 달을 따라 바뀌거나 빠진다
    evidence: [
      ...later.evidence.flatMap((e) => (same(e, has(was.evidence, e)) ? has(now.evidence, e) ?? [] : [e])),
      ...now.evidence.filter((e) => !has(was.evidence, e) && !has(later.evidence, e)),
    ],
  });
}

/** 덧붙인 일을 한 사람 — 고르지 않았으면 나, 내 이름이 없는데 내가 올린 성과면 적힌 사람 모두. 남의 성과(out)에는 본인이 한 일만 덧붙인다 */
export const whoAdded = (cur: Pick<ItemBody, "people">, me: string, picked: string[], out: boolean) => (out ? [me] : picked.length ? picked : cur.people.some((p) => p.id === me) ? [me] : cur.people.map((p) => p.id));

/** 합이 100 이 되게 똑같이 */
const evenly = (n: number) => Array.from({ length: n }, (_, i) => Math.floor(100 / n) + (i < 100 % n ? 1 : 0));

export interface Added {
  /** 이 일을 한 사람 (임원 순서대로) */
  who: string[];
  text: string;
  qtyAfter?: number;
  evidence?: Evidence;
  by: string;
  now: number;
  /** 사람을 늘어놓는 순서 */
  order: string[];
}
/**
 * 덧붙이기 — 그 달에 처음 덧붙이는 것이면 몫을 이번 달에 한 사람끼리 다시 나눈다. 내용이 늘었으니 앞서 한 확인은 덧붙인 사람 것만 남는다.
 * 이름이 없던 사람이 덧붙이면 스스로 들어온 사람이 된다. 이미 몫을 나눈 달이면 0% 로 들어간다.
 * 0% 로 적힌 사람이 한 일을 덧붙인 것을, 그 0% 가 맞다고 확인한 것으로 보지는 않는다.
 */
export function appendAt(i: PerfItem, month: string, a: Added): Written {
  const cur = itemAt(i, month);
  const first = cur.at !== month;
  const even = evenly(a.who.length);
  const joined = a.who.filter((id) => !cur.people.some((p) => p.id === id));
  const people: PersonPart[] = [...cur.people, ...joined.map((id) => ({ id, did: a.text.slice(0, 600), claim: 0, ...(id === a.by ? { joined: true as const } : {}) }))]
    .map((p) => (first ? { ...p, claim: even[a.who.indexOf(p.id)] ?? 0 } : p))
    .sort((x, y) => a.order.indexOf(x.id) - a.order.indexOf(y.id));
  const alone: Record<string, number> = people.some((p) => p.id === a.by && (first || people.length === 1 || p.claim > 0)) ? { [a.by]: a.now } : {};
  // 조사하며 센 수를 사람이 늘려 적으면, 어디서 센 수인지도 그렇게 적는다
  const told = i.source === "survey" ? { source: "지금 수는 덧붙인 사람이 적음" } : {};
  return writeAt(i, month, {
    people,
    ...(first ? { other: 0, otherWho: undefined } : {}),
    confirms: alone,
    qty: cur.qty.map((q, n) => (n === 0 && a.qtyAfter && a.qtyAfter !== q.after ? { ...q, after: a.qtyAfter, ...told } : q)),
    ...(a.evidence ? { evidence: [...cur.evidence, a.evidence] } : {}),
  });
}

const COUNTED: readonly PerfType[] = ["asset", "scout", "cost"];
/** 같은 이름의 다른 성과가 이미 센 수를 또 센 것인가 — 「0 → 1,000」 을 세 번 적어 세 번 받지 못하게 */
export function recounted(v: Pick<ItemBody, "root" | "type" | "qty">, rows: PerfItem[], self?: string): string | undefined {
  const q = v.qty[0];
  if (!q || !COUNTED.includes(v.type)) return undefined;
  for (const i of rows) {
    if (i.void || i.id === self || i.root !== v.root || !COUNTED.includes(i.type)) continue;
    // 달마다 따로 견준다 — 두 사람이 번갈아 이어 올리면 한 성과의 구간 사이에 남의 구간이 낄 수 있다
    const counts = [...Object.values(i.past ?? {}), i].flatMap(({ qty: [o] }) => (o && sameCount(o, q) ? [o] : []));
    if (!counts.some((o) => q.before < o.after && q.after > o.before)) continue;
    const top = Math.max(...counts.map((o) => o.after));
    const n = (x: number) => `${x.toLocaleString("ko-KR")}${q.unit}`;
    return `${itemNo(i)} 「${i.title}」에 같은 수량(${q.label})이 이미 ${n(top)}까지 적혀 있습니다. 더 만든 것이면 「${n(top)} → ${n(top + Math.max(0, q.after - q.before))}」처럼 이어서 적고, 함께 만든 것이면 그 성과에 덧붙이고, 다른 것을 센 수면 수량 이름을 다르게 적어 주세요.`;
  }
  return undefined;
}
