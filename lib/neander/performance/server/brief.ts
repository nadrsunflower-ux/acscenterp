import "server-only";

// ============================================================
//  심사에 보내는 자료 — 이름을 가린 글 한 장
// ------------------------------------------------------------
//  배분 금액 · 다른 심사의 답 · 점수는 넣지 않는다. 심사가 몰라야 할 것은 여기서 빠진다.
//  이어 온 성과에는 지난달까지 인정한 단계와 크기 눈금만 적는다 — 단계만 오른 달에 크기를 다른 자로 재지 않게.
//  사람이 적은 글은 모두 한 줄로 이어 붙인다. 줄을 바꿔 「## 장부 사실」 같은 칸을 지어내지 못한다.
//  「장부 사실」 칸은 언제나 하나이고 코드만 적는다 — 이어진 프로젝트가 없으면 없다고 적는다.
// ============================================================
import { hostOf, quickHash, type Mask } from "../blind";
import { canonical } from "../chain";
import { isLate } from "../content";
import { middle } from "../engine";
import { OBJECTION_LABEL, type Objection, type PerfItem, type PerfLink } from "../model";
import { BIZ_LABEL, TYPE_RULE, stageText } from "../rules";
import { monthlyOf, standingOf, type ProjectFact } from "./facts";

const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
const date = (at: number) => new Date(at + 9 * 3600_000).toISOString().slice(0, 10);

/** 사람이 적은 글을 한 줄로 */
export const flat = (t: string) => t.split(/[\r\n\u0085\u2028\u2029]+/).map((x) => x.trim().replace(/^[#=\-*>\s]+/, "")).filter(Boolean).join(" / ").replace(/장부\s*사실/g, "장부 이야기");

/** 언제 한 일인가 — 도운 때가 결과보다 앞섰는지 심사가 본다 */
const spanOf = (i: Pick<PerfItem, "start" | "end" | "month">) => (i.start || i.end ? `${i.start ?? "?"} ~ ${i.end ?? "진행 중"}` : `적히지 않음 (${i.month}에 올림)`);
/** 그 달에 인정한 단계와 크기 눈금. 돈으로 재는 유형은 장부가 크기를 정하므로 눈금을 적지 않는다 */
const heldText = (i: PerfItem, m: string) => {
  const { verdict: v, opinions } = i.months[m];
  return `${m} ${v.type}.${v.stageKey}(${TYPE_RULE[v.type].label} · ${stageText(v)})${TYPE_RULE[v.type].money ? "" : ` · 크기 눈금 ${middle(opinions.map((o) => o.size))}`}`;
};

export interface BriefArgs {
  item: PerfItem;
  month: string;
  mask: Mask;
  project?: ProjectFact;
  /** 이 성과를 도운 일 (L1, L2 … 순서대로) */
  helpers: { link: PerfLink; from: PerfItem }[];
  /** 이 성과가 도운 일 — 어느 사업의 일인지 고를 때 본다 */
  serves: { link: PerfLink; to?: PerfItem }[];
  /** 같은 계약 · 같은 이름의 다른 성과 — 계산식이 함께 잰다 */
  kin: PerfItem[];
  /** 지난달까지 적힌 내용 — 그때까지 한 것과 이번 달에 더한 것을 가른다 */
  was?: PerfItem;
  /** 이번 달로 세기 시작하는 날 — 앞 달을 일찍 확정했으면 1일보다 앞이다 (content.ts 의 sinceOf) */
  since?: string;
}

export function briefOf({ item, month, mask, project, helpers, serves, kin, was, since = `${month}-01` }: BriefArgs): string {
  const h = (t: string) => mask.hide(flat(t));
  const count = (n: number, unit: string) => `${n.toLocaleString("ko-KR")}${h(unit)}`;
  const out: string[] = [];
  const push = (title: string, body: (string | undefined | false)[]) => {
    const rows = body.filter((x): x is string => !!x);
    if (rows.length) out.push(`## ${title}\n${rows.join("\n")}`);
  };
  const judged = Object.keys(item.months).filter((m) => m < month).sort();
  // 앞 달에 적은 것은 그 달에 센다. 그 달 심사가 아직 끝나지 않았어도 같다 — 이 달 심사가 먼저 돌아 같은 일을 두 달에 세지 않게
  const past = [...new Set([item.month, ...judged, ...item.entries.map((e) => e.month)])].filter((m) => m < month).sort();
  const waits = past.filter((m) => !judged.includes(m));
  // 1월에 12월 화면에서 적은 것이 12월 심사에 까닭 없이 1월 날짜로 보이지 않게
  const day = (e: PerfItem["entries"][number]) => (date(e.at).slice(0, 7) === e.month ? date(e.at) : `${e.month} 일로 적음 (적은 날 ${date(e.at)})`);
  const row = (e: PerfItem["entries"][number]) => `- ${day(e)}: ${[...(e.who ?? [])].map(mask.code).filter(Boolean).sort().join(" · ")}${e.who?.length ? " — " : ""}${h(e.text)}`;
  const mine = item.entries.filter((e) => e.month === month).map(row);
  /** 적어 낸 몫 — 0%로 적혀 있어도 그 달에 한 일이 적혀 있고 본인이 확인하지 않았으면, 0%라고 한 것이 아니라 아직 정하지 않은 것이다 */
  const shareText = (p: PerfItem["people"][number]) => {
    const open = !p.claim && !item.confirms[p.id];
    if (open && p.joined) return "몫은 아직 정하지 않음 (본인이 나중에 함께 했다고 적음)";
    if (open && item.entries.some((e) => e.month === month && e.who?.includes(p.id))) return "몫은 아직 정하지 않음 (이번 달에 한 일을 덧붙였지만 몫은 0%로 남아 있음)";
    return `적어 낸 몫 ${p.claim}%`;
  };
  push(`심사할 달: ${month}`, [
    since === `${month}-01` ? `이번 달 = ${since}부터 말일까지. 그보다 앞의 일은 「이번 달 전」이다.`
      : `이번 달 = ${since}부터 ${month} 말일까지. 지난달을 말일이 되기 전에 확정해서, 그 뒤에 한 일은 모두 이번 달에 센다. ${since}보다 앞의 일은 「이번 달 전」이다.`,
    past.length > 0 && `이 성과는 ${waits.length ? `${past.join(", ")}에 올라와 그때까지 한 일은 그 달에 센다. 지난달까지 셈이 끝났다고 본다` : `${past.join(", ")}에 이미 심사해 그때까지 한 일은 셈이 끝났다`}. 이번 달에 셀 것은 아래 「이번 달에 더한 일」과 장부에 새로 찍힌 사실뿐이다. 내용 · 사람 · 근거 칸에는 지난달까지 한 것이 함께 적혀 있다.`,
    past.length > 0 && `지난달까지 인정한 것: ${[...judged.map((m) => heldText(item, m)), ...(waits.length ? [`${waits.join(", ")} 것은 그 달 심사가 아직 끝나지 않았다. 지난달까지의 단계와 크기는 적힌 내용으로 어림한다`] : [])].join(" / ")}`,
  ]);
  if (past.length) push("이번 달에 더한 일", mine.length ? mine : ["- 적힌 것이 없다."]);
  push("성과", [
    `제목: ${h(item.title)}`,
    `내용: ${h(item.summary)}`,
    was && was.summary !== item.summary && `지난달까지 적혀 있던 내용: ${h(was.summary)}`,
    (item.start || item.end) && `기간: ${spanOf(item)}${isLate(item, month, since) ? " (끝난 날이 심사할 달보다 앞이다. 이번 달에 한 것만 센다)" : ""}`,
    `적은 사람이 고른 사업: ${BIZ_LABEL[item.biz]} · 유형: ${TYPE_RULE[item.type].label} (맞지 않으면 바꾼다)`,
    item.source === "survey" && (item.mended && item.mended <= month
      ? "이 기록은 조사한 쪽이 파일 · 장부 · 회의록을 열어 보고 적은 것을 나중에 이 성과에 적힌 사람이 고친 것이다. 어느 부분을 고쳤는지는 남아 있지 않으니, 근거 칸으로 확인되지 않는 말은 본인의 말로 본다."
      : "이 기록은 본인이 적은 것이 아니라 조사한 쪽이 파일 · 장부 · 회의록을 열어 보고 적은 것이다." + (item.entries.length ? " 덧붙인 기록은 이 성과에 적힌 사람이 적었다." : "")),
  ]);
  push("사람", [
    past.length > 0 && (item.at === month ? "적어 낸 몫은 이번 달에 더한 일을 두고 적은 것이다. 한 일 칸에는 지난달까지 한 것도 섞여 있다." : "한 일과 몫은 지난달에 적은 것이다."),
    // 늘어놓는 순서도 섞인 번호대로 — 늘 같은 사람이 맨 앞에 서면 앞사람을 더 쳐줄 수 있다
    ...[...item.people].sort((a, b) => mask.code(a.id).localeCompare(mask.code(b.id))).map((p) => `- ${mask.code(p.id)}: ${h(p.did) || "(한 일을 적지 않음)"} — ${shareText(p)}${item.confirms[p.id] ? " · 본인 확인" : ""}`),
    item.other > 0 && `- 네 사람 밖(직원 · 외주 · 협력사): 적어 낸 몫 ${item.other}%${item.otherWho ? ` — ${h(item.otherWho)}` : ""}`,
  ]);
  push("수량", item.qty.map((q) => `- ${h(q.label)}: ${past.length && q.before === q.after ? `지금 ${count(q.after, q.unit)} (이번 달에 달라지지 않음)` : `이번 달 전 ${count(q.before, q.unit)} → 지금 ${count(q.after, q.unit)}`}${q.source ? ` (${h(q.source)})` : ""}`));
  const monthly = monthlyOf(item, project);
  const state = project && stateText(item, month, project);
  push("장부 사실 (이 칸은 코드가 ERP에서 읽어 적는다 · 믿어도 된다)", project && monthly
    ? [`- 상태: ${state} · 매달 요금을 받는 구독 (이번 달 몫만 심사한다)`, `- 이번 달 요금(공급가): ${won(monthly.supply)}`, `- 이번 달 요금 가운데 받은 돈: ${monthly.paidPct}%${monthly.late ? ` (지난달까지 밀린 요금 ${won(monthly.supply * monthly.late)}도 이번 달에 함께 들어옴)` : ""}`, `- 적힌 원가: ${project.cost > 0 ? `${won(project.cost)} (전체 공급가 ${won(project.supply)} 가운데)` : "아직 없음"}`, `- 구독을 시작한 날: ${project.start ?? "적히지 않음"}`]
    : project
    ? [`- 상태: ${state}`, `- 공급가: ${won(project.supply)}`, `- 적힌 원가: ${project.cost > 0 ? won(project.cost) : "아직 없음"}`, `- 이 달까지 받은 돈: ${project.paidPct}%`, `- 기간: ${project.start ?? "?"} ~ ${project.end ?? "?"}`]
    : ["- 이 성과에 이어진 ERP 프로젝트가 없다. 다른 칸에 적힌 계약 · 입금 · 금액은 적은 사람의 말이다."]);
  push("금액 (적어 낸 것)", [!project && item.money?.amount ? `- ${won(item.money.amount)}${item.money.note ? ` · ${h(item.money.note)}` : ""}` : undefined, project && item.money?.note ? `- ${h(item.money.note)}` : undefined]);
  push("이번 달 전에 이미 있던 것", [item.baseline && h(item.baseline)]);
  const shown = new Set(was?.evidence.map((e) => e.id));
  // 조사한 쪽이 열어 본 근거와 나중에 본인이 낸 근거를 섞어 읽지 않게
  const late = (e: PerfItem["evidence"][number]) => (item.source === "survey" && e.by ? "(이 성과에 적힌 사람이 나중에 더함) " : "");
  push("근거", item.evidence.map((e) => `- ${shown.has(e.id) ? "(지난달까지 낸 것) " : ""}${late(e)}${h(e.label)}${e.url ? ` [${h(hostOf(e.url))}]` : ""}${e.note ? ` — ${h(e.note)}` : ""}`));
  push(past.length ? "지난달까지 덧붙인 기록 (이미 셈함)" : "덧붙인 기록", past.length ? item.entries.filter((e) => e.month < month).map(row) : mine);
  push("이 성과를 도운 일 (세기를 매긴다)", helpers.map(({ link, from }, i) => `- L${i + 1}: ${h(from.title)} — ${h(from.summary).slice(0, 300)}\n  한 사람: ${from.people.map((p) => mask.code(p.id)).filter(Boolean).sort().join(" · ") || "적히지 않음"} · 기간: ${spanOf(from)}\n  어떻게: ${h(link.how)}${link.via ? ` · 사이에: ${h(link.via)}` : ""}${link.proof ? ` · 근거: ${h(link.proof)}` : " · 근거: 적히지 않음"}`));
  push("이 성과가 도운 일 (어느 사업의 일인지 고를 때 본다)", serves.map(({ link, to }) => `- ${to ? `${h(to.title)} [${BIZ_LABEL[to.biz]}]` : h(link.toText ?? "")} — ${h(link.how)}${link.via ? ` · 사이에: ${h(link.via)}` : ""}${link.proof ? ` · 근거: ${h(link.proof)}` : ""}`));
  // 같은 이름의 다른 성과 — 지난달까지 센 것을 양만 늘려 새로 올린 것인지 심사가 알아볼 수 있게
  const isNow = (k: PerfItem) => (k.at ?? k.month) === month || !!k.months[month] || k.entries.some((e) => e.month === month);
  push("같은 이름으로 올라온 다른 성과 (겹치지 않게 참고만)", kin.slice(0, 12).map((k) => `- ${h(k.title)}${k.qty[0] ? ` · ${h(k.qty[0].label)} ${count(k.qty[0].after, k.qty[0].unit)}` : ""} · ${isNow(k) ? "이번 달에 함께 올라옴" : `지난달까지 셈이 끝남 — ${h(k.summary).slice(0, 200)}`}`));
  // 앞 심사에서 이미 따져 본 이의도 그대로 둔다 — 다시 심사할 때 이의가 없어진 것으로 읽지 않게
  const team = new Set([item.createdBy, ...item.people.map((p) => p.id)]);
  push("이의 (맞는지 근거로 따진다)", item.objections.filter((o) => o.month === month).map((o) => `- ${OBJECTION_LABEL[o.kind]} (${team.has(o.by) ? "이 성과에 적힌 사람이" : "다른 임원이"} 적음): ${h(o.text)}`));
  return `# 자료\n${out.join("\n\n")}`;
}

/** 이 달 말까지의 상태 — 지난 달을 나중에 심사할 때 그 뒤에 일어난 일이 섞이지 않게 */
function stateText(item: PerfItem, month: string, p: ProjectFact): string {
  const { signed, done } = standingOf(item, month, p);
  if (signed === false) return p.live ? "이 달에는 아직 계약 전 (그 뒤에 계약됨)" : `${p.status} · 아직 계약 전`;
  if (signed === undefined) return "지금은 계약됨. 이 달 안에 계약했는지는 장부에 적혀 있지 않다 (근거로 확인한다)";
  if (p.settled && done === undefined) return "계약됨 · 지금은 완료됨. 이 달 안에 끝났는지는 장부에 적혀 있지 않다 (근거로 확인한다)";
  return done ? "계약됨 · 완료" : p.settled ? "계약됨 · 이 달에는 아직 끝나지 않음" : `계약됨 · ${p.status}`;
}

/** 이 성과와 이어진 일 — 도와준 쪽과 도움받은 쪽 */
export function bondsOf(id: string, items: PerfItem[], links: PerfLink[]): Pick<BriefArgs, "helpers" | "serves"> {
  const byId = new Map(items.filter((i) => !i.void).map((i) => [i.id, i]));
  const rows = [...links].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  return {
    helpers: rows.filter((l) => l.to === id && byId.has(l.from)).slice(0, 12).map((link) => ({ link, from: byId.get(link.from)! })),
    serves: rows.filter((l) => l.from === id && (!l.to || byId.has(l.to))).slice(0, 12).map((link) => ({ link, to: link.to ? byId.get(link.to) : undefined })),
  };
}

/** 앞 심사 때 본 글과 지금 글에서 달라진 줄 */
export function changedLines(before: string, now: string): { added: string[]; gone: string[] } {
  const rows = (s: string) => s.split("\n").map((x) => x.trim()).filter((x) => x && !x.startsWith("#"));
  const a = rows(before);
  const b = rows(now);
  return { added: b.filter((x) => !a.includes(x)), gone: a.filter((x) => !b.includes(x)) };
}

/** 도운 일에서 심사가 보는 것 */
const helpOf = (i: PerfItem) => [i.title, i.summary, i.start, i.end, i.people.map((p) => p.id).sort()];
/** 심사가 보는 내용의 지문 — 장부 사실과 묶음 이름은 뺀다(그쪽은 다시 심사하지 않아도 계산식에 바로 들어간다) */
export function inputHash(item: PerfItem, month: string, { helpers, serves }: Pick<BriefArgs, "helpers" | "serves">): number {
  const { title, summary, biz, type, start, end, people, other, otherWho, qty, money, baseline, evidence, entries, objections } = item;
  return quickHash(canonical({
    month, title, summary, biz, type, start, end, people, other, otherWho, qty, money, baseline,
    evidence: evidence.map((e) => [e.label, e.url, e.note]),
    entries: entries.filter((e) => e.month <= month).map((e) => (e.who?.length ? [e.text, e.who] : e.text)),
    objections: objections.filter((o) => o.month === month).map((o) => [o.kind, o.text]),
    helpers: helpers.map((x) => [x.link.id, x.link.how, x.link.via, x.link.proof, helpOf(x.from)]),
    serves: serves.map((x) => [x.link.id, x.link.how, x.link.via, x.link.proof, x.link.toText, x.to?.title, x.to?.biz]),
  }));
}

/**
 * 지문을 둘로 — 올린 쪽(적힌 사람 · 등록한 사람)이 바꿀 수 있는 것과, 남의 이의 · 남이 이은 일.
 * 다시 심사하는 횟수를 따로 세려고 가른다. 한쪽이 다 써 버려도 다른 쪽은 막히지 않는다.
 * 이의는 등록한 본인이 단 것만 올린 쪽으로 센다 — 함께 한 사람이 「내 몫이 다르다」 고 한 것까지 올린 사람의 횟수에 막히지 않게.
 * 이어진 성과의 내용은 그 일을 이은 쪽에 넣는다 — 올린 사람이 스스로 이은 일로 남의 이의 몫까지 쓰지 못하게.
 */
export function sidesOf(item: PerfItem, month: string, bonds: Pick<BriefArgs, "helpers" | "serves">): { own: number; rest: number } {
  const inside = new Set([item.createdBy, ...item.people.map((p) => p.id)]);
  const mine = (l: PerfLink) => inside.has(l.createdBy);
  const alone = item.people.length === 1 ? item.people[0].id : "";
  const self = (o: Objection) => o.by === item.createdBy || o.by === alone;
  const tied = (keep: boolean) => [
    ...bonds.helpers.filter((x) => mine(x.link) === keep).map(({ link: l, from }) => [l.id, l.how, l.via, l.proof, from.id, helpOf(from)]),
    ...bonds.serves.filter((x) => mine(x.link) === keep).map(({ link: l, to }) => [l.id, l.how, l.via, l.proof, l.toText, to?.id, to?.title, to?.biz]),
  ];
  return {
    own: quickHash(canonical([inputHash({ ...item, objections: item.objections.filter(self) }, month, { helpers: [], serves: [] }), tied(true)])),
    rest: quickHash(canonical([item.objections.filter((o) => o.month === month && !self(o)).map((o) => [o.kind, o.text]), tied(false)])),
  };
}
