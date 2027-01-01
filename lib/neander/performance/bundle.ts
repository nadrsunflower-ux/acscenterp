// ============================================================
//  성과 관리 — 무엇을 한 번에 재나 (묶음 · 순수 함수)
// ------------------------------------------------------------
//  나눠 올려도 한 번에 올린 값을 넘지 않아야 하고, 같은 고객이라도 다른 계약은 저마다 온전히 세야 한다.
//  그리고 무엇을 하나 더 올렸다고 올린 사람의 합계가 줄어서는 안 된다(more.test.ts 의 무작위 시험).
//
//    · 장부의 같은 계약     계약 하나로 센다. 금액을 ERP 에서 읽으므로 셋이 따로 올려도 커지지 않고,
//                          지난달에 인정한 만큼은 새 이름으로 올려도 빠진다
//    · 같은 이름            한 덩어리의 조각으로 본다. 이번 달에 새로 한 점수끼리만 제곱해서 더한 뒤 제곱근.
//                          옛것이 아무리 커도 같은 이름의 새 일이 깎이지 않고, 여럿으로 나눠 올려도 유형의 천장은 하나다
//    · 이어서 올린 것        「1,000 → 2,000」 다음에 「2,000 → 3,000」 처럼 앞의 끝부터 센 것은 한꺼번에 올린 것과 똑같이 잰다 (run.ts)
//    · 계약에 딸린 일       같은 이름의 제안과 제작은 그 계약에 합친다 (deal.ts). 지난달까지 센 제안 · 계약 · 제작은 그때 센 만큼
//                          (open · into)을 그대로 뺀다. 이미 맺은 계약이 있는 고객에게 새로 한 제안은 다음 계약의 것이라 따로 센다.
//                          작은 계약 하나를 같은 이름으로 끼웠다고 나머지가 그 계약 값 넘게 늘지는 않고, 제안을 견본만 한 계약에
//                          붙여 두었다고 뒤에 온 본 계약에서 빼지 않는 일도 없다 (spare)
//    · 이름이 같은 계약이 여럿  제안과 제작은 한 계약에만 합친다 — 이번 달에 새로 맺은 것, 해낼 것이 남아 있던 것, 이어 온 구독,
//                          다 해낸 것의 차례로, 같은 차례면 이번 달에 움직인 것과 큰 것부터. 장부에 따로 있는 계약끼리는 합치지 않는다
//    · 운영                 쓴 날로 재므로 처음부터 사람마다 따로 잰다 (share.ts)
//    · 한두 시간짜리 일      이름이 저마다 다르든 둘씩 같든, 지난달 것과 같든 같은 사람 · 같은 사업이면 모아서 한 번에 잰다
//    · 감사가 「쪼개 올림」   이름이 달라도 한 묶음. 짚은 것만 한자리로 모으고, 짚지 않은 계약이나 남의 일은 함께 묶지 않는다.
//                          지난달까지 센 것은 짚은 일의 바닥에 깐다 — 양만 늘려 새로 올렸으면 늘어난 만큼만 남는다.
//                          묶어서 합계가 줄 때만 쓴다 — 감사는 점수를 올릴 수 없다
//
//  지난달까지 한 것을 빼는 법은 셋이다.
//    돈으로 재는 것      금액이 처음부터의 합계라, 지난달까지 인정한 점수를 뺀다
//    나머지             지금 전체에 「이번 달 전에 있던 몫」 을 곱해 뺀다. 크기 눈금이 그대로여도 늘린 만큼은 남는다
//    새 이름으로 올린 것   지난달까지 센 것을 바닥에 깔고 넘은 만큼만 센다. 이어 온 성과는 제 몫을 이미 뺐으므로 바닥을 깔지 않는다
// ============================================================
import { gainOf, lower, sideOf, type Money, type Side } from "./deal";
import type { CarriedItem, Flag, PerfItem, Verdict } from "./model";
import { SALES_PARTS, SIZE_POINTS, TYPE_RULE } from "./rules";
import { asRows, gathered, giveBack, group, hyp, jointly, leadOf, over as above, pour, runsOf, sum, type Part, type Row } from "./run";
import { byMonth, type Monthly } from "./share";

export interface Measured extends Pick<Monthly, "paid" | "monthFull"> {
  /** 이번 달 전에 있던 몫 */
  before: number;
  /** 함께 잰 뒤의 이번 달 점수 (감사 전) */
  merged: number;
  /** 함께 잰 이번 달 성과 */
  mates: string[];
  /** 함께 잰 까닭 — 장부의 같은 계약, 같은 이름, 또는 같은 사람의 한두 시간짜리 일 */
  by?: "deal" | "name" | "small";
  /** 함께 재며 그때의 값을 뺀 지난 성과 */
  over?: string[];
  /** 천장까지만 센 성과 — 같은 이름의 계약이 없을 때의 점수에 그 계약 값을 더한 것까지 */
  roofed?: true;
  /** 감사가 「쪼개 올림」으로 짚은 것 가운데 합계가 줄어서 쓴 묶음에 든 성과 */
  tied?: true;
}
export interface Bundled {
  rows: Map<string, Measured>;
  /** 다음 달로 넘길 것 — 제안으로 센 점수, 어느 계약에 딸려 얼마를 셌나, 그 계약보다 큰 몫과 먼저 세어 준 만큼 */
  notes: Map<string, Pick<CarriedItem, "open" | "spare" | "into" | "ahead">>;
}

/** 달마다 처음부터 세는 것 — 반복 업무와 매달 받는 구독 */
export const isFresh = (v: Pick<Verdict, "type" | "monthly">) => v.type === "ops" || !!v.monthly;
/** 장부의 계약 — 돈으로 재는 유형에 ERP 프로젝트가 묶여 있을 때 */
export const dealOf = (item: Pick<PerfItem, "money">, v: Pick<Verdict, "type">) => (TYPE_RULE[v.type].money ? item.money?.projectId : undefined);

/** 열쇠끼리 잇는 장부 */
function unions() {
  const up = new Map<string, string>();
  const find = (k: string): string => {
    const p = up.get(k) ?? k;
    if (p === k) return k;
    const top = find(p);
    up.set(k, top);
    return top;
  };
  return { find, join: (keys: string[]) => keys.slice(1).forEach((k) => up.set(find(k), find(keys[0]))) };
}

const CRUMBS = "small|";
/** 점수는 금액의 제곱근으로 크므로, 매달 받는 요금의 열두 달 치는 한 달 치 점수의 이만큼이다 */
const YEAR = Math.sqrt(12);
/** 감사가 함께 묶을 수 있는 갈래 — 운영은 이끈 사람마다 따로, 나머지는 한 갈래. 갈래가 다르면 짚어도 묶지 않는다 */
export const sortOf = (p: Pick<Part, "item" | "v">) => (p.v.type === "ops" ? `ops|${leadOf(p)}` : "");
const nameKey = (root: string) => `name|${root}`;
const dealKey = (id: string) => `deal|${id}`;
/** 자잘한 일을 모으는 자리 — 같은 사업에서 같은 사람이 이끈 것끼리 */
const crumbsOf = (p: Part) => `${CRUMBS}${p.v.biz}|${leadOf(p)}`;
interface Old extends CarriedItem {
  id: string;
}
/** 상대가 있는 약속 — 매출 · 자금, 그리고 장부의 계약에 묶인 절감. 장부에 없는 절감은 만든 것처럼 이름으로만 묶는다 */
const isPact = (type: CarriedItem["type"], deal?: string) => !!deal || type === "sales" || type === "fund";
const isMade = (x: { type: CarriedItem["type"] }) => x.type !== "scout" && !TYPE_RULE[x.type].money;
/** 그때까지 해낼 것이 남아 있던 계약인가 — 매출은 수행 몫(입금은 해낸 일이 아니다), 자금과 절감은 마지막 단계 */
const isOpen = (c: Pick<CarriedItem, "type" | "stage" | "paid">) =>
  c.type === "sales" ? c.stage - (SALES_PARTS.paid * (c.paid ?? 0)) / 10_000 < (SALES_PARTS.deal + SALES_PARTS.deliver) / 100 - 1e-9 : c.stage < 1 - 1e-9;
interface Deal {
  key: string;
  roots: string[];
  size: number;
  /** 딸린 일이 붙는 차례 — 이번 달에 새로 맺은 것 0, 이번 달 전에 해낼 것이 남아 있던 것 1, 이어 온 구독 2, 다 해낸 것 3 */
  rank: number;
  monthly?: boolean;
}
/** 계약 한 칸을 점수로 나눌 때 — team 은 이번 달에 처음 센 계약이면 그 성과들, seen 은 지난달까지 센 적이 있는 계약인가 */
interface Unit extends Money, Pick<Row, "split"> {
  team: Part[];
  seen: boolean;
}
/** 지난달까지의 장부를 한 번만 펼쳐 둔 것 — 같은 묶음을 여러 번 다시 잴 때마다 새로 읽지 않는다 */
interface Book {
  carry: Record<string, CarriedItem>;
  active: Set<string>;
  old: Old[];
  /** 그 가운데 이번 달에 나오지 않은 것 */
  past: Old[];
  /** 지난달까지 센 계약 */
  signed: Old[];
  /** 장부의 계약마다 그 기록과, 이번 달에 나오지 않은 것들이 딸린 일을 받는 차례 */
  deals: Map<string, Old[]>;
  there: Deal[];
  /** 장부에 잇지 않았고 해낼 것이 남은 지난 계약의 이름 */
  loose: Set<string>;
  /** 센 계약이 하나도 없었다고 본 장부 */
  bare?: Book;
}
const total = (rows: Bundled["rows"]) => sum([...rows.values()].map((r) => r.merged));
const byRank = (a: Deal, b: Deal) => a.rank - b.rank || b.size - a.size || a.key.localeCompare(b.key);

/** 한 계약을 여러 성과로 셌으면 가장 나아간 것으로 본다 */
const rankOld = (was: Pick<CarriedItem, "type" | "stage" | "paid">[]) => (was.every(isOpen) ? 1 : 3);
function openBook(carry: Book["carry"], old: Old[], active: Set<string>): Book {
  const past = old.filter((c) => !active.has(c.id));
  const deals = group(old.filter((c) => c.deal), (c) => c.deal!);
  return {
    carry, active, old, past, deals, signed: old.filter((c) => isPact(c.type, c.deal)),
    there: past.filter((c) => c.deal).map((c): Deal => ({ key: dealKey(c.deal!), roots: [c.root], size: c.full, rank: rankOld(deals.get(c.deal!)!) })).sort(byRank),
    loose: new Set(past.filter((c) => isPact(c.type) && !c.deal && isOpen(c)).map((c) => c.root)),
  };
}

/** 서로 영향을 주지 않는 것끼리 가른다 — 이름, 장부, 모아 재는 자잘한 일, 계약에 딸려 센 기록, 감사가 묶은 것 가운데 하나라도 이어지면 한 무리다 */
function islands(list: Part[], old: Old[], ties: string[][]) {
  const { find, join } = unions();
  const at = (id: string) => `id|${id}`;
  list.forEach((p) => join([at(p.item.id), nameKey(p.item.root), ...(p.item.money?.projectId ? [dealKey(p.item.money.projectId)] : []), ...(p.v.size <= SIZE_POINTS[0] ? [crumbsOf(p)] : [])]));
  old.forEach((c) => join([at(c.id), nameKey(c.root), ...(c.deal ? [dealKey(c.deal)] : []), ...Object.keys(c.into ?? {}).map(at)]));
  ties.forEach((ids) => join(ids.map(at)));
  const [olds, near] = [group(old, (c) => find(at(c.id))), group(ties, (ids) => find(at(ids[0])))];
  return [...group(list, (p) => find(at(p.item.id)))].map(([key, parts]) => ({ parts, olds: olds.get(key) ?? [], ties: near.get(key) ?? [] }));
}

/** active: 이번 달에 심사한 성과 — carry 에 있는데 여기 없는 것이 지난 성과다 */
export function bundle(list: Part[], flags: Flag[], carry: Record<string, CarriedItem>, active: Set<string>): Bundled {
  // 0배나 겹침으로 뺀 달이 있으면 남에게는 그 전까지 센 값(base)으로 보인다
  const old: Old[] = Object.entries(carry).map(([id, c]) => ({ id, ...c, ...c.base })).filter((c) => !!c.root);
  const signed = new Set(old.filter((c) => isPact(c.type, c.deal)).map((c) => c.id));
  const unsigned = Object.fromEntries(Object.entries(carry).filter(([id]) => !signed.has(id)));
  const split = gathered(flags.filter((f) => f.kind === "split").map((f) => f.itemIds)).map((ids) => ids.sort()).sort();
  const [chores, rest] = [list.filter((p) => p.v.type === "ops"), list.filter((p) => p.v.type !== "ops")];
  const out: Bundled = { rows: new Map(), notes: new Map() };
  byMonth(chores, split).forEach((m, n) => out.rows.set(chores[n].item.id, { before: 0, ...m }));
  for (const { parts, olds, ties } of islands(rest, old, split)) {
    const book = { ...openBook(carry, olds, active), bare: openBook(unsigned, olds.filter((c) => !signed.has(c.id)), active) };
    // 감사는 겹친 것을 덜어 낼 수만 있다. 묶었더니 합계가 그대로거나 오히려 늘면(다른 것과 이미 함께 재고 있던 일이면) 그 묶음은 쓰지 않는다
    let [kept, best] = [[] as string[][], weigh(parts, [], book)];
    for (const ids of ties) {
      const next = weigh(parts, [...kept, ids], book);
      if (total(next.rows) < total(best.rows) - 1e-9) [kept, best] = [[...kept, ids], next];
    }
    best.rows.forEach((r, id) => out.rows.set(id, r));
    kept.flat().forEach((id) => out.rows.has(id) && out.rows.set(id, { ...out.rows.get(id)!, tied: true }));
    best.notes.forEach((n, id) => out.notes.set(id, n));
  }
  return out;
}
/** 운영이 아닌 것을 잰다. ties 는 감사가 한 일로 묶은 것들이다 */
function weigh(list: Part[], ties: string[][], book: Book): Bundled {
  const { carry, old, past, active } = book;
  const parts = [...list].sort((a, b) => a.item.id.localeCompare(b.item.id));
  const dealt = (deal: string) => (book.deals.get(deal) ?? []).filter((c) => !active.has(c.id));
  const pact = (p: Part) => isPact(p.v.type, dealOf(p.item, p.v));
  /** 이번 달에 스스로 계약이 된 성과 — 제안으로 세어 둔 점수는 제 계약에서만 뺀다 */
  const turned = new Set(parts.filter(pact).map((p) => p.item.id));

  /** 이 성과에서 지난달까지 센 점수 — 돈으로 잰 것은 그때 인정한 점수 그대로, 나머지는 「있던 몫」 */
  const own = (p: Part) => {
    if (isFresh(p.v)) return 0;
    const told = carry[p.item.id]?.money;
    return Math.min(p.full, told && TYPE_RULE[p.v.type].money ? told : Math.max(told ?? 0, p.full * p.v.already));
  };
  /** 지난달까지 센 적이 있는 계약인가 */
  const isSeen = (p: Part) => (isFresh(p.v) ? carry[p.item.id]?.fees !== undefined : book.signed.some((c) => c.id === p.item.id));
  /** 이번 달에 새로 맺은 계약인가 */
  const isNew = (same: Part[], deal?: string) => same.every((p) => p.full > 0 && (p.v.monthly ? !p.known : own(p) === 0)) && !(deal && dealt(deal).length);

  // ---- 열쇠 ----
  const sameName = group(parts, (p) => p.item.root);
  const booked = new Set(parts.flatMap((p) => dealOf(p.item, p.v) ?? []));
  /** 지난달까지 센 계약에 합칠 제작 — 제안과 관계는 지난 계약과 이름이 같아도 따로 잰다 */
  const toOld = (p: Part) => p.v.type === "asset" && book.signed.some((c) => c.id !== p.item.id && (c.root === p.item.root || (!!c.deal && c.deal === p.item.money?.projectId)));
  const newly = parts.filter((p) => pact(p) && isNew([p], dealOf(p.item, p.v)));
  const [newRoots, newDeals] = [new Set(newly.map((p) => p.item.root)), new Set(newly.flatMap((p) => dealOf(p.item, p.v) ?? []))];
  /** 계약에 합치지 않고 따로 재는 것 — 관계, 그리고 이번 달에 새로 맺은 계약의 것이 아닌 제안. 이름이나 장부가 계약과 같아도 자잘한 것은 그대로 모은다 */
  const isAside = (p: Part) => p.v.type === "trust" || (p.v.type === "scout" && !newRoots.has(p.item.root) && !newDeals.has(p.item.money?.projectId ?? ""));
  const isTiny = (p: Part) => !TYPE_RULE[p.v.type].money && p.v.size <= SIZE_POINTS[0] && (isAside(p) || !booked.has(p.item.money?.projectId ?? "")) && !toOld(p);
  /** 모아서 잴 한두 시간짜리 일 — 같은 이름의 더 큰 일이나 남의 일이 있으면 거기에 합치고, 제안과 제작은 이번 달 계약에도 합친다. 같은 이름도 모두 이 사람의 자잘한 일이면 이름을 나눠 적은 것과 똑같이 모은다 */
  const isCrumb = (p: Part) => isTiny(p) && sameName.get(p.item.root)!.every((q) => toOld(q) || (isAside(p) && pact(q)) || (isTiny(q) && crumbsOf(q) === crumbsOf(p)));
  const keys = new Map(parts.map((p) => {
    const deal = dealOf(p.item, p.v);
    return [p, deal ? dealKey(deal) : isCrumb(p) ? crumbsOf(p) : nameKey(p.item.root)];
  }));
  const keyOf = (p: Part) => keys.get(p)!;
  const { find, join } = unions();
  const byKey = group(parts, keyOf);

  // 이름마다 그 이름의 계약을 찾아 합친다. 이번 달 장부에 없으면 지난달까지 센 계약이다.
  // 지난달에 센 계약을 다른 이름으로 다시 올려도 그때 이름의 제작은 그대로 그 계약의 것이다 — 풀려나 통째로 다시 세지 않게
  const rankOf = (deal: string, rows: Part[]) => {
    if (isNew(rows, deal)) return 0;
    if (rows.some((p) => p.v.monthly)) return 2;
    const was = [...(book.deals.get(deal) ?? []), ...old.filter((c) => rows.some((p) => p.item.id === c.id))];
    // 장부로 처음 보는 지난 계약이면 심사가 본 「이번 달 전」 으로
    return rankOld(was.length ? was : rows.map((p) => ({ type: p.v.type, stage: p.v.stage * p.v.already })));
  };
  const here = [...byKey].filter(([key]) => key.startsWith("deal|")).map(([key, rows]): Deal => {
    const deal = dealOf(rows[0].item, rows[0].v)!;
    return { key, roots: [...rows.map((p) => p.item.root), ...dealt(deal).map((c) => c.root)], size: Math.max(...rows.map((p) => p.full)), rank: rankOf(deal, rows), monthly: rows.some((p) => p.v.monthly) };
  }).sort(byRank);
  /** 이번 달에 움직인 것을 앞에 두고 차례대로 */
  const hosts = [...here, ...book.there.filter((d) => !byKey.has(d.key))].sort((a, b) => a.rank - b.rank);
  // 감사가 짚은 자잘한 일은 모아서 재더라도 제 이름의 계약과 이어 둔다 — 나중에 같은 이름을 하나 더 올렸을 때 그제야 이어져 점수가 줄지 않게
  const flagged = new Set(ties.flat());
  const named = group(parts.filter((p) => keyOf(p) === nameKey(p.item.root) || (keyOf(p).startsWith(CRUMBS) && flagged.has(p.item.id))), (p) => p.item.root);
  for (const root of new Set([...named.keys(), ...old.filter((c) => c.type === "scout" || (TYPE_RULE[c.type].money && !c.deal)).map((c) => c.root)])) {
    const rows = named.get(root) ?? [];
    // 장부에 잇지 않은 계약이 같은 이름에 있으면 그것이 구독보다 먼저다 — 구독은 달마다 새로 재므로, 한데 재면 그 계약에서 지난달까지 센 것을 뺄 수 없다
    const loose = rows.some(pact) || book.loose.has(root);
    const near = (rows.length ? hosts : here).find((d) => !(loose && d.monthly) && (d.roots.includes(root) || rows.some((p) => !!p.item.money?.projectId && d.key === dealKey(p.item.money.projectId))));
    if (near) join([near.key, nameKey(root)]);
  }
  /** 계약의 열쇠 — 이번 달 것이든 지난달까지 센 것이든. 이것과 이어진 묶음에는 계약이 있다 */
  const pacts = [...hosts.map((d) => d.key), ...parts.filter((p) => pact(p) && !dealOf(p.item, p.v)).map(keyOf), ...book.signed.filter((c) => !c.deal).map((c) => nameKey(c.root))];
  const isFirm = (key: string) => pacts.some((k) => find(k) === find(key));
  // 지난달 것이 이번 달에 움직였든 아니든 묶음과 바닥은 같다
  const splits = ties.flatMap((ids) => {
    const same = parts.filter((p) => ids.includes(p.item.id));
    if (!same.length) return [];
    const olds = old.filter((c) => ids.includes(c.id));
    // 짚은 것만 한자리로 옮긴다 — 계약째 이으면 짚지 않은 계약과 거기에 딸린 남의 일까지 한 덩어리가 된다. 자리를 고르는 차례는
    // 짚은 계약, 짚은 일이 딸린 이번 달 계약, 지난달까지 센 계약, 계약과 상관없는 일, 이름만 같고 계약과는 따로 재는 일
    const nameOf = (p: Part) => (isCrumb(p) ? nameKey(p.item.root) : keyOf(p));
    const placeOf = (p: Part) => {
      if (pact(p)) return -1;
      if (!isFirm(nameOf(p)) || isAside(p)) return here.length + (isFirm(nameOf(p)) ? 2 : 1);
      const at = here.findIndex((d) => find(d.key) === find(nameOf(p)));
      return at < 0 ? here.length : at;
    };
    const home = nameOf([...same].sort((a, b) => placeOf(a) - placeOf(b))[0]);
    const movers = same.filter((p) => !pact(p) && isFirm(nameOf(p)) && find(nameOf(p)) !== find(home));
    // 자잘한 일은 제 이름의 지난 기록까지 처음부터 함께 묶는다 — 나중에 같은 이름을 하나 더 올렸을 때 그제야 묶여 점수가 줄지 않게
    const tied = same.flatMap((p) => (isCrumb(p) ? [crumbsOf(p), movers.includes(p) ? home : nameKey(p.item.root)] : [movers.includes(p) ? home : keyOf(p)]));
    return [{ ids, movers: movers.filter((p) => !isCrumb(p)).map((p) => [p, home] as const), keys: tied, olds, below: [] as Old[], same, direct: same.some(pact) || olds.some((c) => isPact(c.type, c.deal)) }];
  });
  splits.forEach((f) => f.movers.forEach(([p, key]) => keys.set(p, key)));
  splits.forEach((f) => join(f.keys));
  // 계약을 바로 짚지 않았으면 지난달 일은 짚은 일의 바닥에만 깐다(below). 이름째 이으면 짚지 않은 계약과 남의 일에서까지 그만큼이 빠진다.
  // 아직 어느 계약에도 딸리지 않은 지난달 제안만은, 짚은 제안이나 제작이 계약에 딸려 있으면 그 계약의 제안으로 본다
  splits.filter((f) => !f.direct).forEach((f) => {
    const won = isFirm(f.keys[0]) && f.same.some((p) => p.v.type === "asset" || (p.v.type === "scout" && !isAside(p)));
    f.below = f.olds.filter((c) => !!c.into || isFirm(nameKey(c.root)) || !(won && c.type === "scout"));
  });

  const rows = new Map<string, Measured>();
  const notes: Bundled["notes"] = new Map();
  for (const [key, mine] of group(parts, (p) => find(keyOf(p)))) {
    const before = new Map(mine.map((p) => [p.item.id, own(p)]));
    const caught = splits.filter((f) => find(f.keys[0]) === key);
    const isNamed = (p: Part) => caught.some((f) => f.ids.includes(p.item.id));
    // 매달 받는 구독은 달마다 새로 재므로 지난달 것과 견주지 않는다
    const monthly = mine.some((p) => p.v.monthly);
    const below = monthly ? [] : [...new Set(caught.flatMap((f) => f.below))];
    const hints = monthly ? [] : [...new Set(caught.flatMap((f) => f.olds))].filter((c) => !below.includes(c));

    /** 한 묶음의 점수를 줄마다, 줄 안에서는 성과마다 나눈다 */
    const share = (gain: number, list: Row[], over: Old[]) => {
      const team = [...new Set(list.flatMap((r) => r.split.map(([p]) => p)))];
      const oneDeal = new Set(team.map((p) => p.item.money?.projectId ?? "")).size === 1 && !!team[0].item.money?.projectId;
      const olds = [...new Set(over.filter((c) => !active.has(c.id)).map((c) => c.id))];
      const got = pour(gain, list.map((r) => ({ w: r.w, most: Math.sqrt(r.w) })));
      list.forEach((r, n) => {
        const inner = sum(r.split.map(([, w]) => w));
        r.split.forEach(([p, w]) => {
          const mates = team.filter((x) => x !== p).map((x) => x.item.id);
          rows.set(p.item.id, {
            before: before.get(p.item.id)!, merged: inner > 0 ? (got[n] * w) / inner : 0, mates,
            ...(mates.length ? { by: oneDeal ? "deal" : key.startsWith(CRUMBS) ? "small" : "name" } : {}), ...(olds.length ? { over: olds } : {}),
          });
        });
      });
    };

    // ---- 돈: 장부의 계약마다 한 칸, 장부에 잇지 않은 것은 저마다 한 칸 ----
    const deals = group(mine.filter((p) => dealOf(p.item, p.v)), (p) => dealOf(p.item, p.v)!);
    const again: Old[] = [];
    const nowOf = (p: Part) => sideOf(p.v.type, p.full, p.v.stage);
    /** 지난달까지의 값 — 그때 인정한 금액과 단계로 */
    const wasOf = (p: Part): Side => {
      const told = carry[p.item.id];
      const then = told?.money && !isFresh(p.v) ? sideOf(told.type, told.money, told.stage) : nowOf(p);
      return { ...lower(nowOf(p), then), full: own(p) };
    };
    const units = [...deals].map(([deal, same]): Unit => {
      const olds = same.every((p) => isFresh(p.v)) ? [] : past.filter((c) => c.deal === deal);
      again.push(...olds);
      const then = olds.map((c) => sideOf(c.type, c.full, c.stage));
      // 지난달에 센 계약을 이번 달에 더 낮게 다시 올려도, 그때 센 값이 낮아져 딸린 제작이 풀려나지는 않는다
      const now = { ...[...same.map(nowOf), ...then].reduce((a, b) => (b.most > a.most ? b : a)), full: Math.max(...same.map((p) => p.full), ...then.map((s) => s.full)) };
      const was = [...same.filter((p) => own(p) > 0).map(wasOf), ...then].reduce((a, b) => (b.full > a.full ? b : a), { ...now, full: 0 });
      same.forEach((p) => before.set(p.item.id, Math.min(p.full, was.full)));
      return { now, before: lower(now, was), team: isNew(same, deal) ? same : [], seen: olds.length > 0 || same.some(isSeen), split: same.map((p) => [p, p.full ** 2 - before.get(p.item.id)! ** 2]) };
    });
    mine.filter((p) => pact(p) && !dealOf(p.item, p.v)).forEach((p) => units.push({ now: nowOf(p), before: wasOf(p), team: isNew([p]) ? [p] : [], seen: isSeen(p), split: [[p, 1]] }));
    /** 이번 달에 나오지 않은, 지난달까지 센 같은 이름의 계약 */
    const signed = monthly ? [] : [...new Set([
      ...past.filter((c) => isPact(c.type) && !c.deal && find(nameKey(c.root)) === key),
      ...(deals.size ? [] : past.filter((c) => c.deal && find(dealKey(c.deal)) === key).sort((a, b) => b.full - a.full).slice(0, 1)),
      ...hints.filter((c) => isPact(c.type, c.deal) && !active.has(c.id)),
    ])];

    // ---- 계약에 딸린 일을 가른다 — 관계는 계약과 따로 세고, 이미 맺은 계약 뒤에 새로 한 제안은 다음 계약의 것이다 ----
    const pot = units.length + signed.length > 0;
    const fresh = units.flatMap((u) => u.team);
    const signing = fresh.length > 0;
    const soft = mine.filter((p) => !pact(p));
    const ids = new Set([...mine.filter(pact).map((p) => p.item.id), ...signed.map((c) => c.id), ...again.map((c) => c.id)]);
    /** 감사가 이 계약과 한 일이라고 짚었나 */
    const tied = (p: Part) => caught.some((f) => f.ids.includes(p.item.id) && f.ids.some((id) => ids.has(id)));
    const isWork = (p: Part) => pot && (p.v.type === "asset" || (p.v.type !== "scout" && tied(p)));
    const isPitch = (p: Part) => pot && p.v.type === "scout" && (signing || tied(p));
    // 같은 이름인데 따로 재는 이번 달 계약 — 이 묶음의 새 계약이 없었으면 딸린 일은 거기에 붙었을 것이다
    const next = here.find((d) => find(d.key) !== key && d.roots.some((r) => mine.some((p) => p.item.root === r)));
    const near = next ? byKey.get(next.key)! : [];
    /** 이 묶음에서 some 만 올라왔다고 보고 다시 잰 값. moved 는 그때 곁의 계약이 지금보다 더 받았던 만큼이다 */
    const anew = (some: Part[]) => {
      const { rows } = weigh([...some, ...near], ties, book);
      const alone = near.length ? weigh(near, ties, book).rows : rows;
      return { rows, sum: total(rows) - (near.length ? total(alone) : 0), moved: near.map((part) => ({ part, now: 0, was: rows.get(part.item.id)!.merged - alone.get(part.item.id)!.merged, most: 0 })) };
    };
    const base = signed.map((c) => sideOf(c.type, c.full, c.stage)).map((s): Money => ({ now: s, before: s }));
    // 바닥은 이번 달에 처음 올린 줄에만 깐다. 감사가 짚은 줄에는 짚은 지난달 것을 — 한 갈래에만, 제작 · 제안 · 따로 재는 일의 차례로 짚은 줄이 있는
    // 첫 갈래에 깐다. 장부에 없는 절감은 같은 것을 또 올린 것인지 알 수 없어, 같은 이름으로 지난달까지 센 절감을 늘 깐다
    let floor = [...below, ...hints.filter((c) => !isPact(c.type, c.deal))];
    const floored: Old[] = [];
    const lay = (list: Part[], fits = (_: Old) => true) => {
      const rows = asRows(runsOf(list, own));
      const isCaught = (r: Row) => r.split.every(([p]) => !p.known) && r.split.some(([p]) => isNamed(p));
      const told = rows.some((r) => r.w > 0 && isCaught(r)) ? floor.filter(fits) : [];
      floor = floor.filter((c) => !told.includes(c));
      const underOf = (r: Row) => {
        const [{ item, v, known }] = r.split[0];
        return old.filter((c) => (isCaught(r) && told.includes(c)) || (v.type === "cost" && !known && c.type === "cost" && !c.deal && c.root === item.root));
      };
      return [...group(rows, (r) => underOf(r).map((c) => c.id).join()).values()].reduce((all, same) => {
        floored.push(...underOf(same[0]));
        return above(all, hyp(underOf(same[0]).map((c) => c.full)), (r) => same.includes(r));
      }, rows);
    };
    /** 계약보다 먼저 세어 준 만큼과 그것을 적어 두는 성과, 그리고 고른 계약을 다 끝내면 앞으로 더 셀 점수 */
    let lead = { id: "", ahead: 0, due: (_: Money[]) => 0 };
    if (pot) {
      // 이 계약에 딸려 지난달까지 센 것과, 그동안 제안으로 세어 두었다가 이번에 이 계약에 합칠 것
      const told = (c: Old) => (c.into ? sum(Object.entries(c.into).map(([id, n]) => (ids.has(id) ? n : 0))) : 0);
      const joining = new Map(old.flatMap((c): [Old, number][] => {
        const mineToo = ids.has(c.id) || (signing && c.type === "scout" && find(nameKey(c.root)) === key && !turned.has(c.id));
        const n = (mineToo && (c.open ?? 0) + (told(c) ? 0 : c.spare ?? 0)) || (hints.includes(c) && !isPact(c.type, c.deal) && !told(c) ? c.open || c.full : 0);
        return n ? [[c, n]] : [];
      }));
      const linked = monthly ? [] : old.filter((c) => told(c) > 0 || joining.has(c));
      // 이 계약에 딸린 지난달 것은 계약의 값에서 이미 뺀다(had). 그래도 제작을 늘린 제작, 제안을 늘린 제안은 그 위로 넘은 만큼만 더한다 — 한꺼번에 올린 것과 같게
      const works = lay(soft.filter(isWork), (c) => !linked.includes(c) || isMade(c));
      const pitches = lay(soft.filter(isPitch), (c) => !linked.includes(c) || c.type === "scout");
      const had = (made: boolean) => sum(linked.filter((c) => isMade(c) === made).map((c) => told(c) + (joining.get(c) ?? 0)));
      // 이번 달에 맺은 계약을 함께 올렸다고 줄지는 않는다 — 그 계약만 빼고 똑같이 다시 잰 값이 바닥이다
      const rest = signing ? anew(mine.filter((p) => !fresh.includes(p) && (pact(p) || isPitch(p) || isWork(p)))) : undefined;
      // 딸린 일이 옮겨 와서 곁의 계약이 덜 눌리게 된 만큼은, 새 계약의 값 안에서 이 묶음의 바닥에 도로 넣는다
      const least = rest && Math.max(rest.sum, Math.min(sum(mine.map((p) => rest.rows.get(p.item.id)?.merged ?? 0)), rest.sum + hyp(fresh.map((p) => p.full))));
      // 매달 받는 구독은 달마다 새로 재므로 먼저 세어 준 만큼도 넘기지 않는다
      const lent = monthly ? 0 : sum([...ids].map((id) => carry[id]?.ahead ?? 0));
      const { gain, ahead, due } = gainOf([...units, ...base], { pitch: had(false), work: had(true) }, { pitch: jointly(pitches), work: jointly(works) }, least, lent);
      [...joining].filter(([c]) => before.has(c.id)).forEach(([c, n]) => { const p = mine.find((x) => x.item.id === c.id)!; before.set(c.id, Math.min(p.full, Math.max(before.get(c.id)!, n))); });
      share(gain, [...units.map((u) => ({ w: u.now.full ** 2 - u.before.full ** 2, split: u.split })), ...pitches, ...works], [...signed, ...again, ...linked, ...floored.splice(0)]);
      if (rest) {
        const team = mine.filter((p) => pact(p) || isPitch(p) || isWork(p)).map((part) => {
          const was = rest.rows.get(part.item.id)?.merged ?? 0;
          return { part, now: rows.get(part.item.id)!.merged, was, most: Math.max(was, part.full - before.get(part.item.id)!) };
        });
        giveBack([...team, ...rest.moved], new Set(fresh.map(leadOf))).slice(0, team.length).forEach((merged, i) => rows.set(team[i].part.item.id, { ...rows.get(team[i].part.item.id)!, merged }));
      }

      // 어느 계약에 딸려 얼마를 셌는지 적어 둔다. 한 번 정해진 계약은 바꾸지 않는다
      const host = mine.filter(pact).sort((a, b) => b.full - a.full || a.item.id.localeCompare(b.item.id))[0]?.item.id ?? [...signed].sort((a, b) => b.full - a.full)[0].id;
      const more = new Map([...joining].map(([c, n]) => [c.id, n]));
      for (const list of [pitches, works]) {
        const whole = jointly(list);
        list.filter((r) => r.w > 0).forEach((r) => {
          const inner = sum(r.split.map(([, w]) => w));
          r.split.forEach(([p, w]) => more.set(p.item.id, (more.get(p.item.id) ?? 0) + ((r.w / whole) * w) / inner));
        });
      }
      const joined = new Set([...joining.keys()].map((c) => c.id));
      // 제안이 이 계약을 다 끝낸 값보다 크면, 큰 만큼은 같은 이름의 다음 계약에서 마저 뺀다. 구독은 1년 치 요금까지 덮은 것으로 본다
      const laid = (monthly ? sum([...joining].map(([c, n]) => (isMade(c) ? 0 : n))) : had(false)) + jointly(pitches);
      const spare = laid ? Math.max(0, 1 - (Math.max(...[...units, ...base].map((u) => u.now.most)) * (monthly ? YEAR : 1)) / laid) : 0;
      const isAsk = new Set([...pitches.flatMap((r) => r.split.map(([p]) => p.item.id)), ...[...joining.keys()].filter((c) => c.type === "scout").map((c) => c.id)]);
      more.forEach((n, id) => {
        const into = carry[id]?.into ?? {};
        const home = Object.keys(into).find((x) => ids.has(x)) ?? host;
        notes.set(id, { into: { ...into, [home]: (into[home] ?? 0) + n }, ...(joined.has(id) ? { open: 0 } : {}), ...(isAsk.has(id) && (spare || carry[id]?.spare) ? { spare: n * spare } : {}) });
      });
      // 계약이 커져 전에 합친 제안을 더 덮었으면, 다음 계약에서 마저 뺄 몫도 그만큼 줄인다
      linked.filter((c) => c.type === "scout" && !!c.spare && !more.has(c.id)).forEach((c) => notes.set(c.id, { ...notes.get(c.id), spare: Math.min(c.spare!, told(c) * spare) }));
      lead = { ...lead, due };
      if (!monthly) {
        ids.forEach((id) => (id === host ? ahead : 0) !== (carry[id]?.ahead ?? 0) && notes.set(id, { ...notes.get(id), ahead: id === host ? ahead : 0 }));
        lead = { id: host, ahead, due };
      }
    }
    const free = lay(soft.filter((p) => !isWork(p) && !isPitch(p)));
    if (free.length) share(jointly(free), free, floored);
    // ---- 천장: 작은 계약 하나를 끼워, 같은 이름에 눌려 있던 다른 일들을 풀어내지 못하게 ----
    // 계약에 딸린 일과 나머지를 따로 재더라도, 그 계약이 없었을 때의 값에 그 계약 값을 더한 것까지다. 계약 값은 다 끝냈을 때의 값에서
    // 끝내는 달에 마저 셀 점수를 뺀 것이다 — 계약한 달과 납품한 달이 다르다고 한 달에 끝낸 사람보다 덜 받지도, 더 받지도 않게
    if (pot && soft.length) {
      const late = units.filter((u) => !u.seen);
      const lateIds = new Set(late.flatMap((u) => u.split.map(([p]) => p.item.id)));
      const worthOf = (list: Money[]) => sum(list.map((u) => u.now.most - u.before.full)) - lead.due(list);
      // 계약이 하나도 없었을 때 — 이미 맺은 계약 뒤에 새로 한 제안은 다음 계약의 것이라 눌러 두지 않는다. 감사가 지난 계약과 한 일이라고 짚었으면 그것도 함께 잰다
      const apart = signing || soft.some((p) => p.v.type !== "asset" && tied(p)) ? [soft] : [soft.filter((p) => p.v.type !== "scout"), soft.filter((p) => p.v.type === "scout")];
      const none = new Map(apart.flatMap((x) => [...weigh(x, ties, book.bare ?? book).rows]));
      // 이번 달에 처음 올린 계약만 없었을 때 — 지난달 계약 곁에서 이미 따로 재고 있던 일은 그대로 둔다
      const bare = late.length ? anew(mine.filter((p) => !lateIds.has(p.item.id))) : undefined;
      const now = (p: Part) => rows.get(p.item.id)!.merged;
      const was = (p: Part) => (bare?.rows ?? none).get(p.item.id)!.merged;
      const spill = sum(mine.map(now)) - Math.max(total(none) + worthOf([...units, ...base]), bare ? bare.sum + worthOf(late) : 0);
      // 사람마다 계약 덕에 늘어난 만큼에서만 던다 — 누구도 그 계약이 없었을 때보다 줄지는 않는다
      const teams = [...group(soft, leadOf).values()].map((own) => ({ own, up: own.map((p) => Math.max(0, now(p) - was(p))), gain: Math.max(0, sum(own.map(now)) - sum(own.map(was))) }));
      const cut = Math.min(1, spill / sum(teams.map((t) => t.gain)));
      const less = new Map(spill > 1e-9 && cut > 0 ? teams.flatMap(({ own, up, gain }) => own.flatMap((p, n): [Part, number][] => (up[n] > 0 ? [[p, (gain * cut * up[n]) / sum(up)]] : []))) : []);
      // 계약과는 따로 잰 것이라 함께 잰 성과에 계약을 넣지 않는다 — 계약을 도운 일로 이은 점수는 그대로 옮긴다
      less.forEach((n, p) => {
        const r = rows.get(p.item.id)!;
        rows.set(p.item.id, { ...r, merged: r.merged - n, roofed: true, by: r.by ?? "name", mates: [...new Set([...r.mates, ...soft.filter((x) => x !== p).map((x) => x.item.id)])] });
      });
      // 덜어 낸 만큼은 먼저 세어 준 것도 아니다 — 그 계약이 나아가는 달에 두 번 빼지 않게
      const eased = sum([...less].map(([p, n]) => (isPitch(p) || isWork(p) ? n : 0)));
      if (eased > 0 && lead.ahead > 0) notes.set(lead.id, { ...notes.get(lead.id), ahead: Math.max(0, lead.ahead - eased) });
    }
    // 제안은 센 만큼 적어 두었다가 계약이 되면 뺀다
    free.flatMap((r) => r.split).filter(([p]) => p.v.type === "scout").forEach(([p]) => notes.set(p.item.id, { open: (carry[p.item.id]?.open ?? 0) + rows.get(p.item.id)!.merged }));
  }
  return { rows, notes };
}
