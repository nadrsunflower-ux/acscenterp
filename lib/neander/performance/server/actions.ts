import "server-only";

// ============================================================
//  사람이 하는 일 — 등록 · 덧붙이기 · 확인 · 함께 하기 · 이의 · 조정 · 잇기 (한 달을 확정하는 일은 closing.ts)
// ------------------------------------------------------------
//  점수를 직접 고치는 동작은 여기에 없다. 사람이 바꿀 수 있는 것은 「무엇을 했는가」 뿐이고
//  바꾸면 심사 줄에 다시 선다(jobs.ts). 모든 동작은 누가 무엇을 바꿨는지 기록 사슬에 남는다.
//  내용은 달마다 따로 적는다(content.ts). 1월에 이어 적어도 12월에 적은 것은 그대로고,
//  12월을 고쳐 1월 내용까지 함께 바뀌면 1월도 다시 심사한다.
// ============================================================
import type { Firestore, Transaction } from "firebase-admin/firestore";
import { NEANDER_COL } from "@/lib/neander/collections";
import { AccessError } from "@/lib/neander/server/auth";
import { fitJosa } from "../blind";
import { canonical } from "../chain";
import { MAY, appendAt, bodyPrint, itemAt, linksAt, onlyProofs, recounted, seenKey, whoAdded, writeAt, type Written } from "../content";
import {
  OBJECTION_LABEL, itemNo, prevMonth, sameStory, shortId,
  type Entry, type Evidence, type ItemBody, type Job, type Objection, type ObjectionKind, type PerfItem, type PerfLink, type Ruling,
} from "../model";
import { ENTRIES_MAX, OBJECTIONS_MAX, RULING_MAX } from "../rules";
import { EVIDENCE_MAX, LONGEST, sanitizeItem, urlOf } from "../tidy";
import { closingOf } from "./closing";
import { deskOf } from "./desk";
import { idOf, monthOf, monthOnly, text, type Body } from "./input";
import { isBusy, lineUp, queued } from "./jobs";
import { asItem, change, clean, openMonthIn, readIn, refs, type Gate, type Tx } from "./store";

/** 문서 하나에 담을 수 있는 크기(1MB)에 닿으면 저장이 통째로 실패한다. 그 전에 까닭을 말한다 */
const DOC_MAX = 700_000;
const mustFit = (raw: object, more: object) => {
  if (Buffer.byteLength(JSON.stringify({ ...raw, ...more })) > DOC_MAX) throw new Error("이 성과에 적힌 글이 너무 많아 더 적을 수 없습니다. 긴 글은 문서로 두고 그 주소를 근거에 적어 주세요.");
};
/** 여러 달에 걸쳐 이 성과에 적힌 사람들 */
const everyone = (i: PerfItem) => [...new Set([i, ...Object.values(i.past ?? {})].flatMap((b) => b.people.map((p) => p.id)))];
export const mine = (i: PerfItem, gate: Gate) => i.createdBy === gate.me.id || everyone(i).includes(gate.me.id);
const mustBeMine = (i: PerfItem, gate: Gate) => {
  if (!mine(i, gate)) throw new AccessError(403, "함께 한 사람이나 등록한 사람만 고칠 수 있습니다. 다르게 생각하면 「이의」를 남겨 주세요.");
};
/** 화면에서 본 내용이 지금 저장된 것과 같은가 — 그 사이 다른 사람이 고쳤으면 모르고 덮어쓰거나 확인하지 않게 멈춘다 */
const mustMatch = (seen: unknown, cur: ItemBody, what: string) => {
  if (Number(seen) !== bodyPrint(cur)) throw new AccessError(409, `보시던 사이에 이 성과의 내용이 바뀌었습니다. 바뀐 내용을 보고 다시 ${what} 주세요.`);
};
/** 그 달의 내용을 저장하는 모양 — 비운 칸은 null 로 적어 앞의 값이 남지 않게 한다 */
const stored = (w: Written) => clean({ ...Object.fromEntries(MAY.map((k) => [k, null])), ...w.body, at: w.at, past: w.past });
/** 줄에 세울 달 — 고친 달과, 그 때문에 읽을 내용이 함께 바뀐 뒤 달 */
const lineUpAll = (raw: PerfItem, month: string, more: object): Record<string, Job> => {
  const now = { ...raw, ...more } as PerfItem;
  const print = (i: PerfItem, m: string) => `${bodyPrint(itemAt(i, m))}|${i.entries.filter((e) => e.month <= m).length}`;
  const later = Object.keys({ ...raw.months, ...raw.jobs }).filter((m) => m > month && print(raw, m) !== print(now, m));
  return Object.assign({}, ...[month, ...later].map((m) => lineUp(raw, m)));
};

interface LinkInput { from?: string; to?: string; toText?: string; via?: string; how?: string; proof?: string }

export function actionsOf(db: Firestore, gate: Gate) {
  const r = refs(db);
  const me = gate.me;
  const nameOf = (id: string) => gate.execs.find((e) => e.id === id)?.name ?? "?";
  const linkDoc = (l: LinkInput, from: string, month: string): Omit<PerfLink, "id"> => {
    const how = text(l.how, LONGEST.how, "어떻게 도왔나");
    if (!how) throw new Error("어떻게 도왔는지 한 문장으로 적어 주세요.");
    const to = l.to ? idOf(l.to, "도운 성과") : undefined;
    const toText = text(l.toText, 120, "무엇을 도왔나") || undefined;
    if (!to && !toText) throw new Error("어느 성과를 도왔는지 골라 주세요.");
    if (to === from) throw new Error("같은 성과끼리는 이을 수 없습니다.");
    return { from, to, toText: to ? undefined : toText, via: text(l.via, 60, "사이에 있는 사람 · 회사") || undefined, how, proof: text(l.proof, LONGEST.how, "이어졌다는 근거") || undefined, month, createdAt: Date.now(), createdBy: me.id };
  };
  /**
   * 이어진 일이 바뀐 성과 — 이 달부터 뒤로 심사했거나 심사하고 있는 달을 모두 다시 줄에 세운다.
   * helped 는 새로 도움을 받은 쪽이다. 이 달에 심사한 적이 없어도 장부로 점수가 생긴 달일 수 있어 세운다(셀 것이 없으면 심사가 그렇다고 알린다).
   */
  const again = (tx: Transaction, i: PerfItem | undefined, month: string, helped = false) => {
    if (!i || i.void) return;
    const at = Object.keys({ ...i.months, ...i.jobs }).filter((m) => m >= month && (!!i.jobs?.[m] || !i.months[m].from));
    if (helped && !at.includes(month) && Object.keys(i.months).some((m) => m <= month)) at.push(month);
    if (at.length) tx.update(r.items.doc(i.id), Object.assign({}, ...at.map((m) => lineUp(i, m))));
  };
  /** 이미 있는 성과로 가는 길 */
  const goThere = (i: PerfItem) => (mine(i, gate) ? "더한 일은 그 성과에 덧붙여 주세요." : "함께 한 일이면 그 성과를 열어 본인이 한 일을 적어 주세요. 적으면 함께 한 사람으로 들어갑니다.");
  /** 근거마다 누가 더했나 — 그대로 둔 것은 있던 이름을 지키고, 새로 적거나 고친 것은 지금 고치는 사람이 더한 것이다 */
  const signed = (now: Evidence[], was: Evidence[]) => now.map((e) => {
    const old = was.find((x) => x.id === e.id);
    return old && canonical([old.label, old.url, old.note]) === canonical([e.label, e.url, e.note]) ? old : { ...e, by: me.id };
  });
  /** 내용과 몫이 맞다고 한 적이 있는 사람 — 나중에 내용이 바뀌어 확인이 비워져도, 그 이름은 본인만 뺀다 */
  const vouch = (i: PerfItem, next: Pick<PerfItem, "people" | "past">) => {
    const { [me.id]: was, ...rest } = i.vouched ?? {};
    return everyone({ ...i, ...next }).includes(me.id) ? { ...rest, [me.id]: was ?? Date.now() } : rest;
  };
  const sameName = async (tx: Transaction, root: string) => (await tx.get(r.items.where("root", "==", root))).docs.map((d) => asItem(d.id, d.data()));
  /** 그 달에 본 성과 하나 — 뺀 것은 건드리지 않는다 */
  const itemIn = async ({ tx }: Tx, b: Body, month: string) => {
    const id = idOf(b.id, "성과");
    const ref = r.items.doc(id);
    const raw = await readIn<PerfItem>(tx, ref, "성과");
    if (raw.void) throw new Error("뺀 성과입니다.");
    return { ref, raw, cur: itemAt(raw, month) };
  };

  return {
    /** 새 성과 · 고치기 */
    async "item.save"(b: Body) {
      const checked = sanitizeItem(b.input, gate.settings.execs);
      if (!checked.ok) throw new Error(checked.error);
      const v = checked.value;
      const month = monthOf(b.month, gate.settings.startMonth);
      const links = (Array.isArray(b.links) ? (b.links as LinkInput[]) : []).slice(0, 10);
      // 이름을 바꿔 같은 일을 또 올리는 것 — 전체를 훑는 검사라 트랜잭션 밖에서 본다
      const twinOf = (rows: PerfItem[]) => rows.find((i) => !i.void && sameStory(i, v) > 0.8);
      const stop = (twin?: PerfItem) => {
        if (twin) throw new Error(`거의 같은 성과가 이미 있습니다 — ${itemNo(twin)} 「${twin.title}」. ${goThere(twin)}`);
      };
      if (!b.id) stop(twinOf((await r.items.get()).docs.map((d) => asItem(d.id, d.data()))));
      return change(db, me, async ({ tx, log, nextNo }) => {
        await openMonthIn(tx, db, month);
        const now = Date.now();
        // 장부의 계약 하나는 성과 하나다 — 남의 계약을 새 성과로 또 올려 몫을 가져가지 못하게
        const deal = v.money?.projectId;
        const holder = deal ? (await tx.get(r.items.where("money.projectId", "==", deal))).docs.map((d) => asItem(d.id, d.data())).find((i) => !i.void && i.id !== b.id) : undefined;
        if (holder) throw new Error(`이 계약은 이미 ${itemNo(holder)} 「${holder.title}」에 있습니다. ${goThere(holder)} 몫이 다르면 그 성과에 이의를 남겨 주세요.`);
        const booked = !deal || (await tx.get(db.collection(NEANDER_COL.finProjects).doc(deal))).exists;
        const kin = await sameName(tx, v.root);
        const recount = (self?: string) => {
          const twice = recounted(v, kin, self);
          if (twice) throw new Error(twice);
        };
        if (b.id) {
          const ref = r.items.doc(idOf(b.id, "성과"));
          const raw = await readIn<PerfItem>(tx, ref, "성과");
          if (raw.void) throw new Error("뺀 성과는 고칠 수 없습니다.");
          mustBeMine(raw, gate);
          const cur = itemAt(raw, month);
          // 이미 이어 둔 계약이 장부에서 지워진 것은 그대로 고칠 수 있게 둔다
          if (!booked && deal !== cur.money?.projectId) throw new Error("장부에 없는 계약입니다. 계약을 다시 골라 주세요.");
          if (cur.at !== month) throw new Error(`${monthOnly(cur.at!)}에 적은 내용입니다. ${monthOnly(cur.at!)} 화면에서 고치거나, ${monthOnly(month)}에 더한 일이면 이 성과에 덧붙여 주세요.`);
          mustMatch(b.seen, cur, "저장해");
          // 수량을 건드리지 않은 고치기는 다시 견주지 않는다 — 앞서 받아 준 수 때문에 오타도 못 고치게 되지 않게
          const counted = ({ root, type, qty: [q] }: Pick<ItemBody, "root" | "type" | "qty">) => canonical([root, type, q?.label, q?.unit, q?.before, q?.after]);
          if (counted(v) !== counted(cur)) recount(cur.id);
          if (cur.bound && v.money?.projectId !== cur.bound) throw new Error("앞 달에 이 계약으로 이미 점수를 셌습니다. 새 계약이면 새 성과로 올려 주세요. 앞 달에 잘못 이은 것이면 앞 달 화면에서 고치면 이 달 것도 함께 바뀝니다.");
          const people = v.people.map((p) => (cur.people.find((x) => x.id === p.id)?.joined ? { ...p, joined: true as const } : p));
          // 다른 사람을 빼는 것은 그 사람만 — 올린 사람이 아직 확인받지 않은 이름을 바로잡는 것만 되고, 그때도 본인에게 알린다
          const gone = cur.people.filter((p) => p.id !== me.id && !people.some((x) => x.id === p.id));
          const stuck = gone.filter((p) => p.joined || cur.confirms[p.id] || raw.vouched?.[p.id] || cur.createdBy !== me.id);
          if (stuck.length) throw new Error(`${stuck.map((p) => nameOf(p.id)).join(" · ")} 님은 본인만 뺄 수 있습니다. 몫이 다르면 몫을 고치거나 이의를 남겨 주세요.`);
          const dropped = Object.fromEntries([...Object.entries(raw.dropped ?? {}), ...gone.map((p) => [p.id, { at: now, by: me.id, did: p.did }] as const)].filter(([id]) => !people.some((p) => p.id === id)));
          const next = { ...v, people, evidence: signed(v.evidence, cur.evidence) };
          // 확인은 「이 내용과 몫이 맞다」 는 말이라, 근거를 더한 것 말고 무엇이든 바뀌면 고친 사람 것만 남는다
          const proofs = onlyProofs(cur, { ...next, confirms: {} });
          const confirms = proofs ? cur.confirms : people.some((p) => p.id === me.id) ? { [me.id]: now } : {};
          const w = writeAt(raw, month, { ...next, confirms });
          const body = {
            ...stored(w), dropped, vouched: proofs ? raw.vouched ?? {} : vouch(raw, { people: w.body.people, past: w.past as PerfItem["past"] }), updatedAt: now,
            // 조사한 쪽이 적은 것을 사람이 고쳤으면 심사가 그렇게 읽는다
            ...(raw.source === "survey" && !proofs && !(raw.mended && raw.mended <= month) ? { mended: month } : {}),
          };
          mustFit(raw, body);
          tx.update(ref, { ...body, ...lineUpAll(raw, month, body) });
          log({ kind: "edit", month, itemId: cur.id, text: `${itemNo(cur)} 「${v.title}」 내용을 고침${gone.length ? ` — ${gone.map((p) => nameOf(p.id)).join(" · ")} 이름을 뺌` : ""}`, data: { before: pickForLog(cur), after: pickForLog(next) } });
          return { id: cur.id, no: cur.no };
        }
        if (!booked) throw new Error("장부에 없는 계약입니다. 계약을 다시 골라 주세요.");
        recount();
        stop(twinOf(kin));
        const ref = r.items.doc();
        const linkRows = links.map((l) => linkDoc(l, ref.id, month));
        const helped = linkRows.map((l) => l.to).filter((x): x is string => !!x);
        if (new Set(helped).size < helped.length) throw new Error("같은 성과를 두 번 이었습니다. 하나로 모아 적어 주세요.");
        const targets = await Promise.all(helped.map((id) => readIn<PerfItem>(tx, r.items.doc(id), "도운 성과")));
        const no = nextNo();
        const own = v.people.some((p) => p.id === me.id) ? { [me.id]: now } : {};
        const doc: Omit<PerfItem, "id"> = {
          no, month, ...v, entries: [], objections: [], confirms: own, vouched: own, ...(typeof b.from === "string" ? { from: b.from.slice(0, 40) } : {}),
          source: "self", months: {}, jobs: { [month]: queued(month) }, createdAt: now, createdBy: me.id, updatedAt: now,
        };
        tx.create(ref, clean(doc));
        linkRows.forEach((l) => tx.create(r.links.doc(), clean(l)));
        targets.forEach((t) => again(tx, t, month, true));
        log({ kind: "add", month, itemId: ref.id, text: `성과 ${no} 「${v.title}」 등록`, data: { after: pickForLog(v), links: linkRows.length } });
        return { id: ref.id, no };
      });
    },

    /**
     * 있는 성과에 덧붙이기 — 새 성과를 만들지 않으므로 쪼개 올리기가 되지 않는다. 다음 달에 처음 덧붙이면 그 달의 내용이 새로 생긴다.
     * 이름이 없는 임원도 덧붙일 수 있다. 그러면 본인이 한 일로 보고 함께 한 사람으로 들어온다.
     */
    async "item.append"(b: Body) {
      const id = idOf(b.id, "성과");
      const month = monthOf(b.month, gate.settings.startMonth);
      const body = text(b.text, LONGEST.entry, "더한 일");
      if (body.length < 5) throw new Error("무엇을 더 했는지 적어 주세요.");
      const after = b.qtyAfter === undefined || b.qtyAfter === null || b.qtyAfter === "" ? undefined : Number(b.qtyAfter);
      if (after !== undefined && !(after > 0 && after <= 1e12)) throw new Error("지금 전체 수를 숫자로 적어 주세요.");
      const url = urlOf(b.url);
      if (url === null) throw new Error("근거 주소를 읽을 수 없습니다. https:// 로 시작하는 주소를 적거나, 주소는 비우고 이름만 적어 주세요.");
      const label = text(b.urlLabel, LONGEST.proof, "근거 이름");
      const picked = gate.settings.execs.filter((e) => Array.isArray(b.who) && b.who.includes(e));
      return change(db, me, async ({ tx, log }) => {
        await openMonthIn(tx, db, month);
        const ref = r.items.doc(id);
        const raw = await readIn<PerfItem>(tx, ref, "성과");
        if (raw.void) throw new Error("뺀 성과에는 덧붙일 수 없습니다.");
        if (raw.month > month) throw new Error(`${monthOnly(raw.month)}에 처음 올린 성과입니다. ${monthOnly(raw.month)} 화면에서 덧붙여 주세요.`);
        if (raw.entries.some((e) => e.month === month && e.by === me.id && e.text === body)) throw new Error("같은 글을 이미 덧붙였습니다. 더한 일이 있으면 그것만 적어 주세요.");
        if (raw.entries.length >= ENTRIES_MAX) throw new Error(`한 성과에는 ${ENTRIES_MAX}번까지 덧붙일 수 있습니다. 자잘한 것은 모아서 「고치기」로 내용에 적어 주세요.`);
        const cur = itemAt(raw, month);
        if ((url || label) && cur.evidence.length >= EVIDENCE_MAX) throw new Error(`근거는 ${EVIDENCE_MAX}개까지 적을 수 있습니다. 「고치기」에서 비슷한 근거를 하나로 묶은 뒤 덧붙여 주세요.`);
        const [q] = cur.qty;
        if (after && q && after < q.after) throw new Error(`「${q.label}」${fitJosa(q.label, "은")} 이미 ${q.after.toLocaleString("ko-KR")}${q.unit}입니다. 더한 수가 아니라 지금 전체 수를 적어 주세요.`);
        // 이름이 없는 사람은 본인이 한 일만 덧붙인다 — 남의 이름으로 남의 성과에 적지 못하게
        const out = !mine(raw, gate);
        const who = whoAdded(cur, me.id, picked, out);
        const now = Date.now();
        const w = appendAt(raw, month, { who, text: body, qtyAfter: after, evidence: url || label ? { id: shortId(), label: label || url!, url, by: me.id } : undefined, by: me.id, now, order: gate.settings.execs });
        const twice = recounted(w.body, await sameName(tx, raw.root), id);
        if (twice) throw new Error(twice);
        const entry: Entry = { id: shortId(), month, at: now, by: me.id, who, text: body };
        const dropped = Object.fromEntries(Object.entries(raw.dropped ?? {}).filter(([p]) => !w.body.people.some((x) => x.id === p)));
        const more = { ...stored(w), entries: clean([...raw.entries, entry]), dropped, vouched: vouch(raw, { people: w.body.people, past: w.past as PerfItem["past"] }), updatedAt: now };
        mustFit(raw, more);
        tx.update(ref, { ...more, ...lineUpAll(raw, month, more) });
        log({ kind: "append", month, itemId: id, text: `${itemNo(raw)} 「${cur.title}」에 덧붙임${out ? " (함께 한 사람으로 들어옴)" : ""} — ${body.slice(0, 120)}`, data: { text: body, who: who.map(nameOf), qty: after && q ? { label: q.label, after } : undefined } });
        return { id };
      });
    },

    /** 적힌 내용과 몫이 맞다고 확인 · 거두기 — 보고 있는 내용이 적힌 달에 남긴다. 혼자 한 일은 여러 건을 한꺼번에 확인할 수 있다 */
    async "item.confirm"(b: Body) {
      const month = monthOf(b.month, gate.settings.startMonth);
      const on = b.on !== false;
      const asked = (Array.isArray(b.list) ? (b.list as Body[]) : [b]).slice(0, 80).map((x) => ({ id: idOf(x.id, "성과"), seen: x.seen }));
      return change(db, me, async ({ tx, log }) => {
        const now = Date.now();
        const rows = [];
        for (const a of asked) {
          const raw = await readIn<PerfItem>(tx, r.items.doc(a.id), "성과");
          const cur = itemAt(raw, month);
          if (!cur.people.some((p) => p.id === me.id)) throw new AccessError(403, `「${cur.title}」 — 함께 한 사람만 확인할 수 있습니다.`);
          if (raw.void) throw new Error(`「${cur.title}」: 뺀 성과입니다.`);
          if (on) mustMatch(a.seen, cur, "확인해");
          const confirms = { ...cur.confirms };
          if (on) confirms[me.id] = now;
          else delete confirms[me.id];
          rows.push({ id: a.id, cur, body: { ...stored(writeAt(raw, cur.at!, { confirms })), ...(on ? { vouched: vouch(raw, raw) } : {}) } });
        }
        for (const m of new Set(rows.map((x) => x.cur.at!))) await openMonthIn(tx, db, m);
        rows.forEach(({ id, cur, body }) => {
          tx.update(r.items.doc(id), body);
          log({ kind: "confirm", month: cur.at!, itemId: id, text: `${itemNo(cur)} 「${cur.title}」 — ${on ? "내용과 몫이 맞다고 확인" : "확인을 거둠"}` });
        });
        return { count: rows.length };
      });
    },

    /** 나도 함께 했다 — 이름이 빠진 사람이 스스로 들어온다. 몫은 0% 로 두고 심사와 함께 한 사람들이 정한다. on:false 는 「함께 하지 않았다」 고 알림을 지운다 */
    async "item.join"(b: Body) {
      const month = monthOf(b.month, gate.settings.startMonth);
      const did = text(b.did, LONGEST.did, "함께 한 일");
      if (b.on !== false && did.length < 10) throw new Error("무엇을 함께 했는지 적어 주세요 (10자 이상).");
      return change(db, me, async (t) => {
        const { tx, log } = t;
        await openMonthIn(tx, db, month);
        const { ref, raw, cur } = await itemIn(t, b, month);
        const { [me.id]: _, ...dropped } = raw.dropped ?? {};
        if (b.on === false) {
          tx.update(ref, { dropped });
          log({ kind: "join", month, itemId: cur.id, text: `${itemNo(cur)} 「${cur.title}」 — 이름이 빠진 것이 맞다고 함` });
          return { id: cur.id };
        }
        if (cur.people.some((p) => p.id === me.id)) throw new Error("이미 함께 한 사람으로 적혀 있습니다. 몫이 다르면 이의를 남겨 주세요.");
        if (cur.at !== month) throw new Error(`${monthOnly(cur.at!)}에 적은 내용입니다. ${monthOnly(cur.at!)} 화면에서 들어오거나, ${monthOnly(month)}에 한 일이면 이 성과에 덧붙여 주세요.`);
        const order = gate.settings.execs;
        const people = [...cur.people, { id: me.id, did, claim: 0, joined: true as const }].sort((x, y) => order.indexOf(x.id) - order.indexOf(y.id));
        const body = { ...stored(writeAt(raw, month, { people, confirms: {} })), dropped, updatedAt: Date.now() };
        mustFit(raw, body);
        tx.update(ref, { ...body, ...lineUpAll(raw, month, body) });
        log({ kind: "join", month, itemId: cur.id, text: `${itemNo(cur)} 「${cur.title}」 — 나도 함께 했다고 적음: ${did.slice(0, 160)}`, data: { did } });
        return { id: cur.id };
      });
    },

    /** 함께 하지 않은 임원이 내용과 근거를 보았다 — 점수에는 넣지 않는다. 혼자 적힌 성과를 아무도 보지 않은 채 확정하지 않게 */
    async "item.seen"(b: Body) {
      const month = monthOf(b.month, gate.settings.startMonth);
      return change(db, me, async (t) => {
        await openMonthIn(t.tx, db, month);
        const { ref, raw, cur } = await itemIn(t, b, month);
        if (cur.people.some((p) => p.id === me.id)) throw new Error("함께 한 사람으로 적혀 있는 성과입니다. 성과 화면에서 내용과 몫에 동의해 주세요.");
        const key = seenKey(cur.at!, me.id);
        const { [key]: _, ...seen } = raw.seen ?? {};
        if (b.on !== false) mustMatch(b.seen, cur, "눌러");
        t.tx.update(ref, { seen: b.on === false ? seen : { ...seen, [key]: { at: Date.now(), print: bodyPrint(cur) } } });
        t.log({ kind: "seen", month, itemId: cur.id, text: `${itemNo(cur)} 「${cur.title}」 — ${b.on === false ? "보았다는 표시를 거둠" : "내용과 근거를 보았음"}` });
        return { id: cur.id };
      });
    },

    /** 조사한 쪽이 물은 것에 답했다 — 고칠 것은 고치기 · 이의로 남기고 누른다 */
    async "item.answer"(b: Body) {
      const month = monthOf(b.month, gate.settings.startMonth);
      return change(db, me, async (t) => {
        const { ref, raw, cur } = await itemIn(t, b, month);
        if (!raw.ask) throw new Error("이 성과에는 물어본 것이 없습니다.");
        t.tx.update(ref, { answered: { ...raw.answered, [me.id]: Date.now() } });
        t.log({ kind: "answer", month, itemId: cur.id, text: `${itemNo(cur)} 「${cur.title}」 — 물음을 확인함` });
        return { id: cur.id };
      });
    },

    async "item.object"(b: Body) {
      const month = monthOf(b.month, gate.settings.startMonth);
      const kind = String(b.kind) as ObjectionKind;
      if (!(kind in OBJECTION_LABEL)) throw new Error("어떤 이의인지 골라 주세요.");
      const body = text(b.text, LONGEST.objection, "이의");
      if (body.length < 10) throw new Error("무엇이 어떻게 다른지 사실로 적어 주세요 (10자 이상).");
      return change(db, me, async (t) => {
        await openMonthIn(t.tx, db, month);
        const { ref, raw, cur } = await itemIn(t, b, month);
        if (raw.objections.length >= OBJECTIONS_MAX) throw new Error(`한 성과에는 이의를 ${OBJECTIONS_MAX}번까지 남길 수 있습니다.`);
        const o: Objection = { id: shortId(), month, at: Date.now(), by: me.id, kind, text: body, status: "open" };
        const more = clean({ objections: [...raw.objections, o] });
        mustFit(raw, more);
        t.tx.update(ref, { ...more, ...lineUp(raw, month) });
        t.log({ kind: "object", month, itemId: cur.id, text: `${itemNo(cur)} 「${cur.title}」에 이의 — ${OBJECTION_LABEL[kind]}: ${body.slice(0, 160)}`, data: { kind, text: body } });
        return { id: cur.id };
      });
    },

    /** 성과를 뺀다 — 지우지 않고 까닭을 남긴다 */
    async "item.void"(b: Body) {
      const id = idOf(b.id, "성과");
      const reason = text(b.reason, LONGEST.memo, "빼는 까닭");
      if (reason.length < 2) throw new Error("왜 빼는지 적어 주세요.");
      return change(db, me, async ({ tx, log }) => {
        const ref = r.items.doc(id);
        const cur = await readIn<PerfItem>(tx, ref, "성과");
        if (cur.void) throw new Error("이미 뺀 성과입니다.");
        await openMonthIn(tx, db, cur.month);
        mustBeMine(cur, gate);
        const others = everyone(cur).filter((p) => p !== me.id);
        const agreed = (p: string) => !!cur.vouched?.[p] || [cur, ...Object.values(cur.past ?? {})].some((x) => !!x.confirms[p] || x.people.some((q) => q.id === p && q.joined));
        if (others.length && !(cur.createdBy === me.id && !others.some(agreed))) throw new Error("함께 한 사람이 있는 성과는 혼자 뺄 수 없습니다. 네 사람이 모두 찬성하는 조정안(0배)으로 빼 주세요.");
        tx.update(ref, { void: { at: Date.now(), by: me.id, reason }, jobs: {} });
        log({ kind: "void", month: cur.month, itemId: id, text: `${itemNo(cur)} 「${cur.title}」 뺌 — ${reason}` });
        return { id };
      });
    },

    /** 사람의 판정 — 네 사람이 모두 찬성해야 점수에 들어간다 */
    async "item.rule"(b: Body) {
      const month = monthOf(b.month, gate.settings.startMonth);
      const rulingId = b.rulingId ? idOf(b.rulingId, "조정안") : undefined;
      return change(db, me, async (t) => {
        const { tx, log } = t;
        await openMonthIn(tx, db, month);
        const { ref, raw, cur } = await itemIn(t, b, month);
        const id = cur.id;
        const list = raw.rulings ?? [];
        const all = (x: Pick<Ruling, "approvals">) => gate.settings.execs.every((e) => x.approvals[e]);
        if (rulingId) {
          const old = list.find((x) => x.id === rulingId && x.month === month);
          if (!old) throw new AccessError(409, "그 조정안이 바뀌었거나 없습니다. 새로 받은 화면에서 다시 확인해 주세요.");
          const approvals = { ...old.approvals };
          if (b.on === false) delete approvals[me.id];
          else approvals[me.id] = Date.now();
          tx.update(ref, clean({ rulings: list.map((x) => (x.id === rulingId ? { ...x, approvals } : x)) }));
          log({ kind: "rule", month, itemId: id, text: `${itemNo(cur)} 「${cur.title}」 조정안 ×${old.factor} — ${b.on === false ? "찬성을 거둠" : all({ approvals }) ? "네 사람이 모두 찬성해 적용" : "찬성"}` });
          return { id };
        }
        const factor = Math.round(Number(b.factor) * 100) / 100;
        const reason = text(b.reason, LONGEST.reason, "조정하는 까닭");
        if (!(factor >= 0 && factor <= RULING_MAX)) throw new Error(`배수는 0~${RULING_MAX} 사이로 적어 주세요.`);
        if (reason.length < 10) throw new Error("왜 조정해야 하는지 적어 주세요 (10자 이상).");
        const ruling: Ruling = { id: shortId(), month, at: Date.now(), by: me.id, factor, reason, approvals: { [me.id]: Date.now() } };
        // 한 사람이 내놓은 채 정해지지 않은 안은 한 달에 하나 — 새로 내면 앞의 것을 바꾼다
        const old = list.find((x) => x.month === month && x.by === me.id && !all(x));
        const more = clean({ rulings: [...list.filter((x) => x !== old), ruling] });
        mustFit(raw, more);
        tx.update(ref, more);
        log({ kind: "rule", month, itemId: id, text: `${itemNo(cur)} 「${cur.title}」 조정안 ×${factor}${old ? ` (앞서 낸 ×${old.factor} 안을 바꿈)` : ""} — ${reason.slice(0, 160)}`, data: { factor, reason } });
        return { id };
      });
    },

    async "link.save"(b: Body) {
      const from = idOf(b.from, "도운 일");
      const month = monthOf(b.month, gate.settings.startMonth);
      const l = linkDoc(b as LinkInput, from, month);
      return change(db, me, async ({ tx, log }) => {
        await openMonthIn(tx, db, month);
        const a = await readIn<PerfItem>(tx, r.items.doc(from), "도운 일");
        const z = l.to ? await readIn<PerfItem>(tx, r.items.doc(l.to), "도운 성과") : undefined;
        if (!mine(a, gate) && !(z && mine(z, gate))) throw new AccessError(403, "둘 가운데 하나에 함께 한 사람만 이을 수 있습니다.");
        if (a.void || z?.void) throw new Error("뺀 성과는 이을 수 없습니다.");
        const tied = linksAt((await tx.get(r.links.where("from", "==", from))).docs.map((d) => ({ id: d.id, ...d.data() }) as PerfLink), month);
        if (z && tied.some((x) => x.to === z.id)) throw new Error("두 성과는 이미 이어져 있습니다. 다르게 적으려면 앞의 것을 지우고 다시 이어 주세요.");
        const ref = r.links.doc();
        tx.create(ref, clean(l));
        again(tx, a, month);
        again(tx, z, month, true);
        log({ kind: "link", month, itemId: from, text: `${itemNo(a)} 「${a.title}」 → ${z ? `${itemNo(z)} 「${z.title}」` : l.toText} 이음 — ${l.how}` });
        return { id: ref.id };
      });
    },
    async "link.delete"(b: Body) {
      const id = idOf(b.id, "이어진 일");
      const month = monthOf(b.month, gate.settings.startMonth);
      return change(db, me, async ({ tx, log }) => {
        await openMonthIn(tx, db, month);
        const l = await readIn<PerfLink>(tx, r.links.doc(id), "이어진 일");
        const a = await readIn<PerfItem>(tx, r.items.doc(l.from), "도운 일");
        const z = l.to ? await readIn<PerfItem>(tx, r.items.doc(l.to), "도운 성과") : undefined;
        if (!mine(a, gate) && !(z && mine(z, gate))) throw new AccessError(403, "둘 가운데 하나에 함께 한 사람만 지울 수 있습니다.");
        // 앞 달부터 있던 연결이면 앞 달에는 남긴다
        if ((l.month ?? "") < month && month > gate.settings.startMonth) tx.update(r.links.doc(id), { until: prevMonth(month) });
        else tx.delete(r.links.doc(id));
        [a, z].forEach((i) => again(tx, i, month));
        log({ kind: "link", month, itemId: l.from, text: `${itemNo(a)} 「${a.title}」 → ${z ? `${itemNo(z)} 「${z.title}」` : l.toText} 이은 것을 지움`, data: { link: l } });
        return { id };
      });
    },

    ...closingOf(db, gate),
    ...deskOf(db, gate),

    /** 내용이 바뀌었거나 아직 심사하지 않은 것을 줄에 세운다. 이미 섰거나 도는 것은 그대로 두고, 도는 표시만 남은 채 끊긴 것은 다시 세운다 */
    async "judge.queue"(b: Body) {
      const month = monthOf(b.month, gate.settings.startMonth);
      const ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).map((x) => idOf(x, "성과")))].slice(0, 200);
      if (!ids.length) return { queued: 0 };
      return change(db, me, async ({ tx }) => {
        await openMonthIn(tx, db, month);
        const rows = (await tx.getAll(...ids.map((i) => r.items.doc(i)))).filter((d) => d.exists).map((d) => asItem(d.id, d.data()!));
        const free = (j?: Job) => !j || (j.step !== "queued" && !isBusy(j));
        const targets = rows.filter((i) => !i.void && i.month <= month && free(i.jobs?.[month]));
        // 답하지 못한 심사를 세 번 불러 본 것도 사람이 누르면 처음부터 다시 부른다
        targets.forEach((i) => tx.update(r.items.doc(i.id), { [`jobs.${month}`]: queued(month), ...(i.months[month]?.missing?.length ? { [`months.${month}.asks`]: 0 } : {}) }));
        return { queued: targets.length };
      });
    },
  };
}
export type ActionName = keyof ReturnType<typeof actionsOf>;

/** 기록에 남길 칸 — 무엇이 어떻게 바뀌었는지 나중에 비교할 수 있게 */
const pickForLog = (i: Partial<PerfItem>) => ({ title: i.title, summary: i.summary, biz: i.biz, type: i.type, root: i.rootLabel, people: i.people, other: i.other, otherWho: i.otherWho, qty: i.qty, money: i.money, baseline: i.baseline, evidence: i.evidence?.map((e) => e.label) });
