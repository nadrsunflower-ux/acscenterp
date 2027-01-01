import "server-only";

// ============================================================
//  기록 — 말하듯 적은 글을 성과 기록으로 정리한다 (점수를 보지도 매기지도 않는다)
// ------------------------------------------------------------
//  심사와 똑같이 이름을 번호로 가려 보내고, 받은 글에서 다시 이름으로 돌린다.
//  글을 적은 사람 본인의 PC 에만 묻는다. 네 사람이 저마다 제 구독을 쓰고, 남의 구독으로 제 글을 정리하지 않게.
// ============================================================
import type { Firestore } from "firebase-admin/firestore";
import { keepUrls, makeMask, type Mask } from "../blind";
import { itemsAt } from "../content";
import { isYmd, shortId, type Exec, type ItemInput, type PerfItem } from "../model";
import { RECORDER } from "../panel";
import { isBiz, isType } from "../rules";
import { LONGEST, urlOf } from "../tidy";
import { AiOut, ask } from "./ai";
import { flat } from "./brief";
import { asItem, refs, type Gate } from "./store";

export interface Draft extends ItemInput {
  /** 이미 있는 성과에 덧붙일 것이면 그 문서 id */
  attachId?: string;
  attachTitle?: string;
  helps: { to?: string; toTitle?: string; toText?: string; via?: string; how: string }[];
  ask?: string;
}

/** 적힌 이름 → 임원. 이름 전체나 성을 뺀 이름이 맞아야 한다 */
export const matchExec = (name: string, execs: Pick<Exec, "id" | "name">[]) => {
  const n = name.replace(/\s|님$|씨$/g, "");
  return n.length < 2 ? undefined : execs.find((e) => e.name === n || e.name.slice(1) === n)?.id;
};

/** 답을 기다리는 시간 */
const WAIT_MS = 240_000;

export async function draftFrom(db: Firestore, gate: Gate, month: string, text: string, start = Date.now()): Promise<{ drafts: Draft[]; skipped: string[] }> {
  const mask = makeMask(gate.execs.map((e) => ({ id: e.id, name: e.name, aliases: gate.settings.aliases?.[e.id] })), `기록|${month}|${gate.me.id}`, gate.settings.staff);
  const h = (t: string) => mask.hide(flat(t));
  const items = itemsAt((await refs(db).items.get()).docs.map((d) => asItem(d.id, d.data())), month).filter((i) => !i.void).sort((a, b) => b.no - a.no);
  const known = items.slice(0, 150);
  const roots = [...new Set(known.map((i) => i.rootLabel))];
  const user = [
    `# 자료`,
    `정리할 달: ${month}`,
    `글을 적은 사람: ${mask.code(gate.me.id)} (글에 「나 · 내가」는 이 사람이다)`,
    `임원: ${gate.execs.map((e) => mask.code(e.id)).sort().join(", ")}`,
    `## 이미 있는 성과\n${known.map((i) => `${i.no}. ${h(i.title)} [${h(i.rootLabel)}]${i.qty[0] ? ` · ${h(i.qty[0].label)} 지금 ${i.qty[0].after.toLocaleString("ko-KR")}${h(i.qty[0].unit)}` : ""}`).join("\n") || "없음"}`,
    `## 이미 있는 묶음 이름\n${roots.map(h).join(", ") || "없음"}`,
    // 주소는 근거 칸에 그대로 옮겨 적어야 해서 가리지 않는다
    `## 적은 글\n${keepUrls(text, mask.hide)}`,
  ].join("\n\n");
  const a = await ask(db, { kind: "record", to: { ...RECORDER, label: "글 정리" }, user, only: gate.me.id, until: start + WAIT_MS }).catch((e) => {
    throw e instanceof AiOut ? new Error("글 정리는 본인 PC에 깔린 심사기가 합니다. 지금은 그 PC가 꺼져 있거나 클로드를 부를 수 없어, 적은 글로 칸을 직접 채워 주세요.") : e;
  });
  const raw = a.json as { items?: Record<string, unknown>[]; skipped?: string[] };
  const byNo = new Map(items.map((i) => [i.no, i]));
  return { drafts: (raw.items ?? []).slice(0, 40).map((d) => toDraft(d, gate, byNo, mask)), skipped: (raw.skipped ?? []).map((x) => mask.show(String(x))).slice(0, 20) };
}

const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, v) : 0);
const rows = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);

function toDraft(d: Record<string, unknown>, gate: Gate, byNo: Map<number, PerfItem>, mask: Mask): Draft {
  const s = (v: unknown, max = 4000) => (typeof v === "string" ? mask.show(v.trim()).slice(0, max) : "");
  const at = byNo.get(n(d.attach));
  const people = rows(d.people).flatMap((p) => {
    const id = mask.id(String(p.name ?? "")) ?? matchExec(s(p.name, 40), gate.execs);
    return id ? [{ id, did: s(p.did, 600), claim: Math.round(n(p.pct)) }] : [];
  }).filter((p, i, all) => all.findIndex((x) => x.id === p.id) === i);
  const team = people.length ? people : [{ id: gate.me.id, did: s(d.summary, 300), claim: 100 }];
  const other = Math.min(90, Math.round(n(d.other)));
  // 몫의 합을 100 으로 맞춘다
  const sum = team.reduce((k, p) => k + p.claim, 0);
  team.forEach((p) => (p.claim = sum > 0 ? Math.round((p.claim / sum) * (100 - other)) : Math.round((100 - other) / team.length)));
  team[0].claim += 100 - other - team.reduce((k, p) => k + p.claim, 0);
  const amount = Math.round(n(d.amount));
  return {
    attachId: at?.id, attachTitle: at?.title,
    title: s(d.title, 80), summary: s(d.summary), biz: isBiz(d.biz) ? d.biz : "etc", type: isType(d.type) ? d.type : "asset",
    root: at?.root ?? "", rootLabel: at?.rootLabel ?? s(d.root, 40),
    start: isYmd(d.start) ? d.start : undefined, end: isYmd(d.end) ? d.end : undefined,
    people: team, other, otherWho: (other > 0 && s(d.otherWho, 500)) || undefined,
    qty: rows(d.qty).map((q) => ({ label: s(q.label, 40), before: n(q.before), after: n(q.after), unit: s(q.unit, 12) })).filter((q) => q.label && q.after > 0),
    money: amount > 0 ? { amount, note: s(d.moneyNote, 300) || undefined } : undefined,
    baseline: s(d.baseline, 1000) || undefined,
    evidence: rows(d.evidence).map((e) => ({ id: shortId(), label: s(e.label, 160), url: urlOf(e.url) ?? undefined })).filter((e) => e.label),
    helps: rows(d.helps).map((h) => ({ to: byNo.get(n(h.no))?.id, toTitle: byNo.get(n(h.no))?.title, toText: s(h.text, 120) || undefined, via: s(h.via, 60) || undefined, how: s(h.how, 300) })).filter((h) => h.how && (h.to || h.toText)),
    ask: s(d.ask, 400) || undefined,
  };
}
