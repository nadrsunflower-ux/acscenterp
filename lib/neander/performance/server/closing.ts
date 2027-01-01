import "server-only";

// ============================================================
//  한 달을 확정하는 일 — 동의 · 확정 · 네 사람에게 열기
// ------------------------------------------------------------
//  동의는 화면에서 본 숫자 그대로일 때만 받는다. 연습 달인지 실제로 지급하는 달인지도 그 숫자에 들어간다. 심사나 감사가 남아 있거나 앞 달이 열려 있으면 받지 않는다.
//  동의와 확정 줄에는 그때 장부의 숫자도 함께 남긴다. 나중에 장부를 고쳐도 무엇을 보고 정했는지 알 수 있게.
// ============================================================
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { NEANDER_COL } from "@/lib/neander/collections";
import { AccessError } from "@/lib/neander/server/auth";
import type { ClosedMonth } from "../model";
import { BIZ, RULE_LOG, RULE_VERSION, type Biz } from "../rules";
import { factsOf } from "./facts";
import { hourOf, kstToday, monthOf, monthOnly, type Body } from "./input";
import { compute, digestOf, type Computed } from "./service";
import { auditDue, pendingOf } from "./state";
import { change, clean, forgetGate, openMonthIn, refs, type Gate } from "./store";

/** 이 달 점수에 쓴 장부 숫자 — 성과 번호마다 */
export const booksOf = (c: Pick<Computed, "items" | "projects" | "carry">, month: string) => Object.fromEntries(c.items.flatMap((i) => {
  const p = i.money?.projectId ? c.projects.get(i.money.projectId) : undefined;
  if (i.void || !i.months[month] || !p) return [];
  const f = factsOf(i, c.projects, c.carry, month);
  return [[`no${i.no}`, { code: p.code, amount: f.amount, cost: p.cost, signed: f.signed, done: f.done, paidPct: f.paidPct }]];
}));

export function closingOf(db: Firestore, gate: Gate) {
  const r = refs(db);
  const me = gate.me;
  const nameOf = (id: string) => gate.execs.find((e) => e.id === id)?.name ?? "?";
  return {
    /** 이 결과에 동의 — 화면에서 본 숫자 그대로일 때만. 네 사람이 다 동의하면 그 달을 확정한다 */
    async "month.consent"(b: Body) {
      const month = monthOf(b.month, gate.settings.startMonth);
      if (b.on === false) {
        return change(db, me, async ({ tx, log }) => {
          const doc = await openMonthIn(tx, db, month);
          const consents = { ...doc.consents };
          delete consents[me.id];
          tx.set(r.months.doc(month), { ...doc, consents });
          log({ kind: "consent", month, text: "결과 동의를 거둠" });
          return { closed: false };
        });
      }
      if (month >= kstToday().slice(0, 7) && b.early !== true) throw new Error("이 달이 아직 끝나지 않았습니다. 지금까지의 결과로 확정하려면 다시 확인해 주세요.");
      const rev = Number((await r.head.get()).data()?.rev ?? 0);
      const c = await compute(db, gate, month);
      const digest = digestOf(c.settlement, c.doc);
      if (digest !== b.digest) throw new AccessError(409, "보시던 사이에 숫자가 바뀌었습니다. 새로 고친 결과를 확인하고 다시 눌러 주세요.");
      // 화면이 막는 것과 같은 조건을 서버도 본다 — 심사와 감사를 건너뛴 숫자로 확정되지 않게
      const waits = c.items.filter((i) => !i.void).map((i) => ({ i, p: pendingOf(i, month, c) })).filter(({ i, p }) => (i.job && i.job.step !== "failed" && (!i.job.need || (i.job.until ?? 0) > Date.now())) || p.dirty);
      if (waits.length) {
        const soonest = waits.every((w) => w.p.until) ? Math.min(...waits.map((w) => w.p.until!)) : 0;
        throw new Error(`심사가 끝나지 않은 성과가 ${waits.length}건 있습니다. ${soonest ? `바로 심사하는 횟수를 다 써서 ${hourOf(soonest)}부터 다시 심사할 수 있습니다. ` : ""}심사가 끝난 뒤에 동의할 수 있습니다.`);
      }
      if (!Object.keys(c.settlement.items).length) throw new Error("심사한 성과가 없어 확정할 것이 없습니다.");
      if (auditDue(c.items, c.doc, month)) throw new Error("감사가 아직 끝나지 않았습니다. 감사가 끝난 뒤에 동의할 수 있습니다.");
      // 앞 달의 숫자가 움직이면 이 달도 움직인다
      if (c.openBefore) throw new Error(`${monthOnly(c.openBefore)}이 아직 확정되지 않았습니다. ${monthOnly(c.openBefore)}부터 확정해 주세요.`);
      const books = booksOf(c, month);
      return change(db, me, async ({ tx, log, head }) => {
        // 계산한 뒤 저장하는 사이에 누가 무엇을 바꿨으면 그 동의는 옛 숫자에 한 것이다
        if (head.rev !== rev) throw new AccessError(409, "방금 다른 사람이 내용을 바꿨습니다. 새로 고친 결과를 확인하고 다시 눌러 주세요.");
        const doc = await openMonthIn(tx, db, month);
        const consents = { ...doc.consents, [me.id]: { at: Date.now(), digest } };
        const all = gate.settings.execs.every((e) => consents[e]?.digest === digest);
        const won = Object.fromEntries(gate.settings.execs.map((e) => [e, c.settlement.people[e].won]));
        log({ kind: "consent", month, text: "결과에 동의", data: { digest, won, books } });
        if (!all) {
          tx.set(r.months.doc(month), clean({ ...doc, consents }));
          return { closed: false };
        }
        const s = c.settlement;
        const closed: ClosedMonth = {
          at: Date.now(), rule: RULE_VERSION, formula: RULE_LOG.length, won,
          byBiz: Object.fromEntries(BIZ.map((k) => [k, s.biz[k].won])) as Record<Biz, Record<string, number>>,
          points: Object.fromEntries(Object.values(s.items).map((i) => [i.id, i.points])), items: s.carry,
          // 다음 달로 넘길 값은 items 에 있으므로 두 번 담지 않는다
          settlement: { ...s, carry: {} }, books,
        };
        // 확정할 때의 판단과 그때 장부가 계약됨 · 완료였는지를 성과 문서에도 굳힌다
        c.items.filter((i) => !i.void && i.months[month]).forEach((i) => {
          const { signed, done } = factsOf(i, c.projects, c.carry, month);
          tx.update(r.items.doc(i.id), clean({ [`months.${month}`]: { ...i.months[month], ...(signed === undefined ? {} : { signed }), ...(done === undefined ? {} : { done }) } }));
        });
        tx.set(r.months.doc(month), clean({ ...doc, consents, status: "closed", closed }));
        log({ kind: "close", month, text: `네 사람이 모두 동의해 ${monthOnly(month)}을 확정${doc.trial ? " (연습 달 · 지급하지 않음)" : ""} — ${gate.settings.execs.map((e) => `${nameOf(e)} ${won[e].toLocaleString("ko-KR")}원`).join(" · ")}`, data: { digest, won, books } });
        return { closed: true };
      });
    },

    /** 연습 달로 할지 실제로 지급할지 — 무엇에 동의하는지가 달라지므로 받은 동의는 지운다 */
    async "month.trial"(b: Body) {
      const month = monthOf(b.month, gate.settings.startMonth);
      const on = b.on === true;
      return change(db, me, async ({ tx, log }) => {
        const { trial, ...doc } = await openMonthIn(tx, db, month);
        if (!!trial === on) return { on };
        tx.set(r.months.doc(month), clean({ ...doc, consents: {}, ...(on ? { trial: true } : {}) }));
        log({ kind: "trial", month, text: on ? `${monthOnly(month)}을 연습 달로 정함 — 계산만 하고 지급하지 않음` : `${monthOnly(month)}을 실제로 지급하는 달로 되돌림` });
        return { on };
      });
    },

    /** 먼저 보던 사람이 네 사람 모두에게 연다 — 되돌리는 동작은 없다 */
    async "gate.open"() {
      if (!gate.settings.preview?.length) throw new Error("이미 네 사람 모두에게 열려 있습니다.");
      await change(db, me, async ({ tx, log }) => {
        tx.update(r.settings, { preview: FieldValue.delete() });
        gate.settings.execs.forEach((e) => tx.update(db.collection(NEANDER_COL.members).doc(e), { exec: true }));
        log({ kind: "open", month: kstToday().slice(0, 7), text: "성과 관리를 네 사람 모두에게 엶" });
      });
      forgetGate();
      return {};
    },
  };
}
