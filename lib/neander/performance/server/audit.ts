import "server-only";

// ============================================================
//  감사 — 셋이 저마다 한 달 치 전체를 놓고 쪼개기 · 겹침 · 부풀리기를 찾고, 둘 이상이 함께 짚은 것만 점수에 넣는다
// ------------------------------------------------------------
//  점수를 올리는 길이 없다: 받은 답에서 깎는 비율은 0~50% 로 자르고, 묶기 · 빼기 · 묻기만 남긴다.
//  어느 성과인지 · 종류가 맞는지는 코드가 다시 확인하고, 셋의 답을 모으는 것도 코드가 한다(ballot.ts).
//
//  심사가 모두 끝나면 심사기가 시작한다(desk.ts). 지난 감사가 자료를 읽은 뒤에 저장된 심사가 있을 때만 돌고,
//  그 성과에 대한 말만 새로 듣는다(ballot.ts 의 renew).
//  그대로인 성과를 두고 마음에 드는 답이 나올 때까지 감사를 다시 부를 수 없다.
// ============================================================
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { makeMask } from "../blind";
import { fullOf, otherOf } from "../engine";
import { OBJECTION_LABEL, itemNo, sameStory, shortId, type AuditVoice, type PerfItem } from "../model";
import { AUDITORS } from "../panel";
import { LEAST } from "../pcs";
import { isFresh } from "../bundle";
import { isLate } from "../content";
import { BIZ_LABEL, GRADE_LABEL, LINK_LABEL, TYPE_RULE, stageText } from "../rules";
import { AiError, AiOut, ask } from "./ai";
import { pointsOf, renew, type Point } from "./ballot";
import { flat } from "./brief";
import { compute, type Computed } from "./service";
import { auditDue, freshSince } from "./state";
import { AUDIT_AI, auditLock, bump, change, clean, isHeld, openMonthIn, refs, type Gate } from "./store";

/** 견주어 볼 지난 성과를 이만큼까지 보낸다 — 이름이 같거나 글이 비슷한 것부터 */
const OLD_MAX = 60;
/** 한 성과의 내용을 이만큼까지 보낸다 — 자르면 잘랐다고 적는다 */
const TEXT_MAX = 900;
/** 부른 때부터 답을 기다리는 시간 */
const WAIT_MS = 250_000;
/** 실패한 감사를 다시 부르기까지 */
const REST_MS = 180_000;
const pct = (n: number) => `${Math.round(n * 100)}%`;
const cutAt = (t: string, max: number) => (t.length > max ? `${t.slice(0, max)}… (뒤 ${t.length - max}자 줄임)` : t);

/** 감사에게 보내는 글 — 한 달 치 성과와 점수를 이름을 가린 채로 */
export function auditText(gate: Pick<Gate, "execs" | "settings">, month: string, { items, links, doc, settlement, projects, since = `${month}-01`, carry = {} }: Pick<Computed, "items" | "links" | "doc" | "settlement" | "projects"> & Partial<Pick<Computed, "since" | "carry">>) {
  const live = items.filter((i) => !i.void && i.months[month]);
  const mask = makeMask(gate.execs.map((e) => ({ id: e.id, name: e.name, aliases: gate.settings.aliases?.[e.id] })), `${month}|감사`, gate.settings.staff);
  const h = (t: string) => mask.hide(flat(t));
  const fresh = freshSince(items, month, doc.auditSeq);
  // 처음 하는 감사면 모두 새것이라 표시하지 않는다
  const again = doc.auditSeq !== undefined;
  const before = (i: PerfItem) => Object.keys(i.months).filter((m) => m < month).sort().pop();
  const olds = items.filter((i) => !i.void && !i.months[month] && before(i))
    .map((i) => ({ i, near: Math.max(0, ...live.map((l) => (l.root === i.root ? 1 : sameStory(l, i)))) }))
    .filter((x) => x.near > 0.35).sort((a, b) => b.near - a.near || a.i.no - b.i.no).slice(0, OLD_MAX).map((x) => x.i);
  const byNo = new Map([...live, ...olds].map((i) => [String(i.no), i]));
  const no = (id: string) => items.find((i) => i.id === id)?.no;
  /** 앞 달에 올린 성과면 그때까지 센 것 */
  const heldOf = (i: PerfItem) => {
    const had = before(i);
    if (!had) return i.month < month ? `${i.month}에 처음 올린 성과 (그때까지 한 일은 그 달에 따로 센다)` : "";
    return `${had}까지 이미 셈한 성과 (그때 전체 ${(carry[i.id]?.full || fullOf(i.months[had].verdict)).toFixed(2)}점)`;
  };
  /** 매출에서 이번 달 장부로 단계가 오른 만큼 — 적힌 일이 없어도 새로 세는 것이 맞다 */
  const booked = (i: PerfItem) => {
    const { verdict: v, from } = i.months[month];
    const was = carry[i.id];
    const book = i.money?.projectId ? projects.get(i.money.projectId) : undefined;
    return book && v.type === "sales" && !v.monthly && was?.type === "sales" && v.stage > was.stage + 1e-9 && (from || book.done || (v.paid ?? 0) > (was.paid ?? 0))
      ? `이번 달에 장부에 새로 찍힘: 계약 · 수행 · 입금을 합친 단계가 ${pct(was.stage)} → ${pct(v.stage)}` : "";
  };
  const row = (i: PerfItem) => {
    const v = i.months[month].verdict;
    const s = settlement.items[i.id];
    const outside = Math.round(otherOf(i, v));
    const open = i.objections.filter((o) => o.month === month).map((o) => `${OBJECTION_LABEL[o.kind]}: ${h(o.text)}`);
    const had = heldOf(i);
    const more = cutAt(i.entries.filter((e) => e.month === month).map((e) => h(e.text)).join(" / "), TEXT_MAX);
    const book = i.money?.projectId ? projects.get(i.money.projectId) : undefined;
    return [
      `### 성과 ${i.no} [묶음: ${h(i.rootLabel)}] ${BIZ_LABEL[v.biz]} · ${TYPE_RULE[v.type].label}${again && fresh.has(i.id) ? " ★ 이번에 새로 볼 것" : ""}`,
      `제목: ${h(i.title)}`,
      `내용: ${cutAt(h(i.summary), TEXT_MAX)}`,
      had ? [had, `이번 달에 더한 일: ${more || "적힌 것 없음"}`, booked(i)].filter(Boolean).join(". ") : more ? `덧붙인 기록: ${more}` : "",
      `사람: ${[...i.people].sort((a, b) => mask.code(a.id).localeCompare(mask.code(b.id))).map((p) => `${mask.code(p.id)} ${Math.round((s?.shares[p.id] ?? 0) * 100)}% (${cutAt(h(p.did), 160)})`).join(" / ")}${outside ? ` / 밖 ${outside}%${i.otherWho ? ` (${cutAt(h(i.otherWho), 160)})` : ""}` : ""}`,
      i.qty.length ? `수량: ${i.qty.map((q) => `${h(q.label)} ${q.before}→${q.after}${h(q.unit)}`).join(", ")}` : "",
      i.money ? `돈: ${v.netWon !== undefined ? `남는 돈 ${Math.round(v.netWon).toLocaleString("ko-KR")}원` : "금액 있음"} (${book ? `계약 금액은 장부에서 읽음${book.done === undefined ? "" : book.done ? " · 장부에 끝난 것으로 적힘" : " · 장부에는 아직 끝나지 않음"}` : "적은 사람이 적어 낸 금액"})` : "",
      i.baseline ? `전부터 있던 것: ${cutAt(h(i.baseline), 240)}` : "",
      isLate(i, month, since) ? `기간: ${i.start ?? "?"} ~ ${i.end} — 끝난 날이 이번 달보다 앞이다. 이번 달에 한 것만 세야 한다` : "",
      `심사: 단계 「${stageText(v)}」 ${pct(v.stage)} · 크기 ${v.size.toFixed(1)}${v.capped ? "(이 단계의 천장에서 멈춤)" : ""} · 근거 ${v.grade}(${GRADE_LABEL[v.grade]}) · ${isFresh(v) || (v.type === "trust" && !v.already) ? "달마다 새로 셈" : (v.type === "sales" || v.type === "fund") && !v.already ? "이번 달에 새로 난 계약(앞에 한 제안과 준비까지 함께 셈)" : `이미 있던 몫 ${pct(v.already)}`} → 이번 달 ${(s?.merged ?? 0).toFixed(2)}점`,
      i.evidence.length ? `근거: ${cutAt(i.evidence.map((e) => h(e.label)).join(" / "), 420)}` : "근거: 없음",
      i.ask ? `이미 물은 것: ${cutAt(h(i.ask), 240)}` : "",
      open.length ? `이의: ${open.join(" / ")}` : "",
    ].filter(Boolean).join("\n");
  };
  const linkRows = links.filter((l) => l.to && no(l.from) && no(l.to)).map((l) => `- 성과 ${no(l.from)} → 성과 ${no(l.to!)}: ${h(l.how)}${l.proof ? ` (근거: ${h(l.proof)})` : " (근거 없음)"} · 심사: ${LINK_LABEL[items.find((i) => i.id === l.to)?.months[month]?.verdict.links[l.id] ?? 0]}`);
  const oldRows = olds.map((i) => `- 성과 ${i.no} [묶음: ${h(i.rootLabel)}] ${h(i.title)} · ${before(i)}까지${i.qty[0] ? ` · ${h(i.qty[0].label)} ${i.qty[0].after}${h(i.qty[0].unit)}` : ""} — ${cutAt(h(i.summary), 200)}`);
  // 이번 달에 뺀 것 — 뺐다가 이름을 바꿔 다시 올린 것을 알아보게
  const goneRows = items.filter((i) => i.void && i.month === month).slice(-30).map((i) => `- 성과 ${i.no} ${h(i.title)}${i.months[month] ? ` (빼기 전 ${fullOf(i.months[month].verdict).toFixed(2)}점)` : ""} — 뺀 까닭: ${h(i.void!.reason)}`);
  const told = doc.flags.map((f) => `- ${f.kind} 성과 ${f.itemIds.map(no).filter(Boolean).join(", ")} cut ${f.cut}: ${h(f.reason)}`);
  const parts = [
    `# 자료 — ${month} 성과 ${live.length}건${again ? ` · 「★ 이번에 새로 볼 것」 ${fresh.size}건` : ""}${since === `${month}-01` ? "" : `\n이번 달 = ${since}부터 말일까지. 지난달을 말일이 되기 전에 확정해서, 그 뒤에 한 일은 모두 이번 달에 센다.`}\n${live.map(row).join("\n\n")}`,
    `## 이어진 일\n${linkRows.join("\n") || "없음"}`, `## 지난달까지 셈이 끝난 성과 (견주어 볼 것)\n${oldRows.join("\n") || "없음"}`,
    ...(goneRows.length ? [`## 이번 달에 올렸다가 뺀 성과 (점수에 들어가지 않음)\n${goneRows.join("\n")}`] : []),
    `## 지난 지적\n${told.join("\n") || "없음"}`, `items 에는 성과 번호만 글자로 적는다(예: "12").`,
  ];
  return { user: parts.join("\n\n"), mask, byNo, no };
}

/** 감사 셋에게 한꺼번에 묻는다 — 서로의 답은 보지 못하고, 되도록 서로 다른 사람의 PC 로 간다. 둘은 답해야 한다 */
async function hearAll(db: Firestore, user: string, until: number, look: Parameters<typeof pointsOf>[1]) {
  const room = `audit|${shortId()}`;
  const failed: { text: string; out: boolean }[] = [];
  const heard = await Promise.all(AUDITORS.map(async (to) => {
    try {
      const a = await ask(db, { kind: "audit", to, user, until, room });
      const points = pointsOf(a.json, look);
      if (!points) throw new AiError(`${to.label}: 답이 정해진 모양이 아닙니다.`, a.who || undefined);
      return { key: to.key, model: a.model, by: a.who || undefined, ms: a.ms, note: look.mask.show(String((a.json as { note?: unknown }).note ?? "").slice(0, 600)), points };
    } catch (e) {
      failed.push({ text: e instanceof Error ? e.message : `${to.label}: 알 수 없는 오류`, out: e instanceof AiOut });
      return null;
    }
  }));
  const told = heard.filter((x) => !!x);
  if (told.length >= LEAST) return told;
  const why = `${told.length ? "감사 셋 가운데 하나만 답했습니다." : "감사 셋이 모두 답하지 못했습니다."} ${[...new Set(failed.map((f) => f.text))].join(" / ")}`;
  // 부를 PC 가 없어서면 실패가 아니다. 불렀는데 답하지 못한 것이 섞였으면 실패로 세어, 되풀이해 부르지 않게 한다
  throw failed.every((f) => f.out) ? new AiOut(why) : new AiError(why);
}

export async function runAudit(db: Firestore, gate: Gate, month: string, start = Date.now()): Promise<{ ok: true; flags: number; same?: true } | { ok: false; reason: string; busy?: true }> {
  const r = refs(db);
  const lock = auditLock(db, month);
  const busy = await db.runTransaction(async (tx) => {
    await openMonthIn(tx, db, month);
    if (isHeld((await tx.get(lock)).data())) return true;
    tx.set(lock, { at: Date.now() }, { merge: true });
    return false;
  });
  if (busy) return { ok: false, reason: "감사가 이미 돌고 있습니다.", busy: true };
  // 화면의 「감사가 돌고 있습니다」 가 바로 뜨게
  await bump(db);
  /** 끝난 뒤 자리에 남길 것 — 비어 있으면 앞서 실패한 것도 잊는다 */
  let after: { tries: FirebaseFirestore.FieldValue; error: string; rest: number } | undefined;
  try {
    // 자료를 읽기 전의 차례를 적는다 — 감사가 도는 사이에 저장된 심사는 다음 감사가 본다
    const auditSeq = Number((await r.head.get()).data()?.rev ?? 0);
    const at = Date.now();
    const { items, links, doc, settlement, projects, since, carry } = await compute(db, gate, month);
    const live = items.filter((i) => !i.void && i.months[month]);
    if (!live.length) return { ok: false, reason: "아직 심사가 끝난 성과가 없습니다." };
    if (!auditDue(items, doc, month)) return { ok: true, flags: doc.flags.length, same: true };
    const { user, mask, byNo } = auditText(gate, month, { items, links, doc, settlement, projects, since, carry });
    const told = await hearAll(db, user, start + WAIT_MS, { live, byNo, month, mask });
    const gone = new Set(items.filter((i) => i.void).map((i) => i.id));
    const { flags, lone } = renew(doc, told, { live, month, fresh: freshSince(items, month, doc.auditSeq), gone, at });
    const auditors: AuditVoice[] = told.map(({ key, model, by, note }) => ({ key, model, by, note }));
    // 기록에는 셋이 저마다 짚은 것을 모두 남긴다 — 어떻게 모았는지 누구나 다시 세어 볼 수 있게
    const rowsOf = (points: Point[]) => points.map((p) => ({ kind: p.kind, items: p.itemIds.map((id) => items.find((i) => i.id === id)).filter((i): i is PerfItem => !!i).map(itemNo), cut: p.cut, reason: p.reason, by: p.by }));
    await change(db, AUDIT_AI, async (t) => {
      await openMonthIn(t.tx, db, month);
      t.tx.set(r.months.doc(month), clean({ month, flags, lone, auditAt: at, auditSeq, auditors }), { merge: true });
      t.log({ kind: "audit", month, text: `감사 셋${told.length < AUDITORS.length ? " 가운데 둘" : ""}이 봄 — ${flags.length ? `둘 이상이 짚은 것 ${flags.length}건` : "둘 이상이 짚은 것 없음"}${lone.length ? ` · 한 곳만 짚은 것 ${lone.length}건` : ""}`, data: { flags: rowsOf(flags), voices: told.map(({ points, ...v }) => ({ ...v, flags: rowsOf(points) })) } });
    });
    return { ok: true, flags: flags.length };
  } catch (e) {
    const reason = e instanceof Error ? e.message.slice(0, 300) : "감사를 마치지 못했습니다.";
    // 부를 PC 가 없어서면 실패로 세지 않는다 — PC 가 켜지면 다시 시작한다
    if (!(e instanceof AiOut)) {
      console.error("[performance] 감사", month, e);
      after = { tries: FieldValue.increment(1), error: reason, rest: Date.now() + REST_MS };
    }
    return { ok: false, reason };
  } finally {
    // 풀고 나서 번호를 올린다 — 화면의 「감사가 돌고 있습니다」 도 함께 사라지게
    await (after ? lock.set({ at: 0, ...after }, { merge: true }) : lock.set({ at: 0 })).then(() => bump(db)).catch(() => undefined);
  }
}
