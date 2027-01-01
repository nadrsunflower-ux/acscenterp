"use client";

// ============================================================
//  점수가 나온 계산 — 크기에서 시작해 한 칸씩 줄어드는 모양 그대로
// ------------------------------------------------------------
//  숫자는 모두 engine.ts 가 낸 값이다. 여기서는 순서대로 늘어놓기만 한다.
// ============================================================
import { cn } from "@/components/neander/ui";
import { fitJosa } from "@/lib/neander/performance/blind";
import { wonOf, type ItemScore as Score } from "@/lib/neander/performance/engine";
import type { Verdict } from "@/lib/neander/performance/model";
import { BIZ_LABEL, CRITERIA, CRITERION_LABEL, GRADE_FACTOR, GRADE_LABEL, NO_MONEY_CAP, OPS_MONTH, SIZE_POINTS, SIZE_STEPS, TYPE_RULE, stageText } from "@/lib/neander/performance/rules";
import type { ItemView } from "@/lib/neander/performance/server/service";
import { usePerf } from "./ctx";
import { monthName, num, pct, won } from "./parts";

interface Step {
  label: string;
  op?: string;
  /** 이 칸을 지난 뒤의 점수 */
  after: number;
  note: string;
  strong?: boolean;
}

// 1월에 12월을 열어 볼 때 헷갈리지 않게 「이번 달」 대신 보고 있는 달(m)의 이름을 쓴다. booked 는 장부의 계약에 이어 둔 성과인가
const sizeNote = (v: Verdict, m: string, booked: boolean) => {
  const only = v.added ? `앞 달까지 한 것은 빼고 ${m}에 더한 것만 쟀습니다. ` : "";
  if (v.sizeFrom === "money") return `${v.monthly ? `매달 받는 구독이라 ${m} 요금만 봅니다. ` : ""}남는 돈 ${won(v.netWon ?? 0)}(금액의 ${Math.round(v.keepPct ?? 0)}%)으로 쟀습니다${v.capped ? `. 확정된 근거가 없어 ${NO_MONEY_CAP}점에서 멈췄습니다` : ""}`;
  if (v.monthly) return `매달 받는 구독인데 장부에 ${m} 요금이 없어 ${m}에 셀 것이 없습니다`;
  if (TYPE_RULE[v.type].money && booked) return "장부에 적힌 금액이 0원이라 맨 아래 칸으로 쟀습니다. ERP 프로젝트의 금액을 확인해 주세요. 고치면 그 금액으로 다시 잽니다";
  if (TYPE_RULE[v.type].money) return "금액이 적혀 있지 않아 맨 아래 칸으로 쟀습니다. 「고치기」에서 금액을 적으면 그 금액으로 다시 잽니다";
  const step = SIZE_POINTS.findIndex((p) => p >= v.size - 1e-9);
  const s = SIZE_STEPS[Math.max(0, step)];
  const roof = v.type === "ops" ? `운영은 한 건이 크기 ${v.size}점까지입니다. 여럿이 함께 맡았으면 저마다 자기가 한 것을 한 건씩 올려 주세요` : `이 단계에서 받을 수 있는 가장 큰 크기(${v.size}점)에서 멈췄습니다`;
  return `${v.type === "trust" || v.type === "ops" ? `${m}에 한 만큼만 잽니다. ` : only}${s.label} — ${s.time} · ${s.money}${v.capped ? `. ${roof}` : ""}`;
};
const alreadyNote = (from: Verdict["alreadyFrom"], m: string) =>
  from === "stage" ? `${m} 전에 이미 와 있던 단계를 뺐습니다`
    : from === "qty" ? `지금 있는 수량 가운데 ${m} 전에 있던 비율만큼 뺐습니다`
      : from === "judges" ? "심사가 전부터 있던 것으로 본 만큼 뺐습니다"
        : from === "idle" ? `${m}에 더 적은 일이 없어 새로 센 것이 없습니다` : `${m} 전에 이미 인정한 점수를 뺐습니다`;
/** 단계에 붙이는 말 — 밀린 요금이 함께 들어왔으면 100%를 넘는 까닭 */
const stageNote = (v: Verdict, m: string) => `${stageText(v)}${v.late ? `. 앞 달에 밀렸던 요금이 ${m}에 함께 들어와 입금 몫을 더 셌습니다` : ""}`;

/** 왜 함께 쟀나 — 그 달에 같이 올라온 것과, 앞 달까지 이미 센 것 */
function togetherNote(s: Score, m: string, nameOf: (id: string) => string, whoOf: (id: string) => string): string {
  const old = s.over ?? [];
  const n = s.mates.length;
  const mates = !n ? ""
    : s.by === "deal" ? `장부의 같은 계약에 성과 ${n}건이 더 있어 계약 하나로 쟀습니다`
      : s.by === "small" ? `같은 사람이 한 한두 시간짜리 일 ${n}건과 모아 한 번에 쟀습니다`
        : `한 덩어리로 묶인 성과 ${n}건과 합쳐 한 번에 쟀습니다. 나눠 올려도 한 번에 올린 것과 거의 같습니다${s.paid ? ". 운영은 사람마다 따로 재므로, 묶인 다른 성과에 이름이 없는 사람의 점수는 그대로입니다" : ""}`;
  const past = old.length ? `「${nameOf(old[0])}」${old.length > 1 ? ` 등 ${old.length}건` : ""}으로 ${m} 전에 센 만큼은 뺐습니다` : "";
  const roof = s.roofed ? "묶음 이름이 같은 계약이 없을 때의 점수에 그 계약 값을 더한 것까지만 셌습니다" : "";
  const month = s.monthFull ? `${s.monthFull.map(whoOf).join(" · ")}의 ${m} 운영이 한 달 치(크기 ${OPS_MONTH}점)를 넘어, 넘친 만큼은 세지 않았습니다` : "";
  return [mates, roof, past, month].filter(Boolean).join(". ") || `같은 계약으로 ${m} 전에 센 만큼은 뺐습니다`;
}

interface Around {
  /** 보고 있는 달의 이름 */
  m: string;
  /** 다른 성과의 제목 */
  nameOf: (id: string) => string;
  /** 사람 이름 */
  whoOf: (id: string) => string;
  /** 장부의 계약에 이어 둔 성과인가 */
  booked: boolean;
  /** 지난달까지 이미 센 성과인가 */
  counted: (id: string) => boolean;
}
export function stepsOf(v: Verdict, s: Score, { m, nameOf, whoOf, booked, counted }: Around): Step[] {
  const grade = GRADE_FACTOR[v.grade];
  const best = [...CRITERIA].sort((a, b) => v.ratings[b] * TYPE_RULE[v.type].weights[b] - v.ratings[a] * TYPE_RULE[v.type].weights[a]).slice(0, 2);
  const out: Step[] = [
    { label: "크기", after: v.size, note: sizeNote(v, m, booked) },
    { label: "품질", op: `× ${v.quality.toFixed(2)}`, after: v.size * v.quality, note: `다섯 관점을 ${TYPE_RULE[v.type].label}의 무게로 더했습니다. 많이 보탠 것은 ${best.map((c) => `${CRITERION_LABEL[c]} ${v.ratings[c]}/5`).join(", ")}입니다` },
    { label: "단계", op: `× ${v.stage.toFixed(2)}`, after: v.size * v.quality * v.stage, note: stageNote(v, m) },
    { label: "근거", op: `× ${grade.toFixed(2)}`, after: s.full, note: `${v.grade} · ${GRADE_LABEL[v.grade]}` },
  ];
  if (s.droppedFor) return [...out, { label: "겹침", op: "× 0", after: 0, note: `감사가 「${nameOf(s.droppedFor)}」${fitJosa(nameOf(s.droppedFor), "과")} 같은 일로 봤습니다. ${counted(s.droppedFor) ? `${m} 전에 이미 센 그쪽만 남깁니다` : "큰 쪽 하나만 셉니다"}`, strong: true }];
  const fresh = Math.max(0, s.full - s.before);
  if (s.before > 0.0005) out.push({ label: `${m} 새 몫`, op: `− ${num(s.before)}`, after: fresh, note: alreadyNote(v.alreadyFrom, m) });
  if (Math.abs(s.merged - fresh) > 0.0005) out.push({ label: s.monthFull && !s.mates.length ? "한 달 치까지" : "한 번에 재기", op: `${s.merged > fresh ? "+" : "−"} ${num(Math.abs(fresh - s.merged))}`, after: s.merged, note: togetherNote(s, m, nameOf, whoOf) });
  if (s.cut > 0) out.push({ label: "감사", op: `− ${pct(s.cut, 0)}`, after: s.merged * (1 - s.cut), note: "감사가 지적한 만큼 깎았습니다" });
  if (s.ruled !== 1) out.push({ label: "네 사람의 조정", op: `× ${s.ruled}`, after: s.points, note: s.ruled === 0 ? "네 사람이 모두 찬성해 이 성과를 뺐습니다" : "네 사람이 모두 찬성한 조정입니다" });
  out.push({ label: `${m} 점수`, after: s.points, note: "", strong: true });
  if (s.given > 0.0005) out.push({ label: "도운 일로 보냄", op: `− ${num(s.given)}`, after: s.points - s.given, note: "이 결과를 도운 성과들에 나눠 줬습니다" });
  if (s.received > 0.0005) out.push({ label: "이어받음", op: `+ ${num(s.received)}`, after: s.points - s.given + s.received, note: "이 일이 도운 성과의 점수에서 받았습니다" });
  return out;
}

export function ScoreSteps({ item, score }: { item: ItemView; score: Score }) {
  const { data, execOf, itemOf } = usePerf();
  const v = item.months[data.month].verdict;
  const steps = stepsOf(v, score, { m: monthName(data.month), nameOf: (id) => itemOf(id)?.title ?? "다른 성과", whoOf: (id) => execOf(id)?.name ?? "", booked: !!item.money?.projectId, counted: (id) => !!data.carry[id]?.root });
  const max = Math.max(...steps.map((s) => s.after), 0.01);
  return (
    <ol className="flex flex-col">
      {steps.map((s, i) => {
        const prev = i ? steps[i - 1].after : s.after;
        const lost = Math.max(0, prev - s.after);
        return (
          <li key={s.label} className={cn("grid grid-cols-[104px_minmax(0,1fr)_64px] items-center gap-x-3 py-2 sm:grid-cols-[128px_minmax(0,1fr)_72px]", s.strong && "my-1 rounded-nd-sm bg-nd-sunken px-2 max-sm:-mx-2 sm:-mx-2")}>
            <span className="text-[14px]">
              <span className={cn("block text-nd-fg", s.strong && "font-semibold")}>{s.label}</span>
              {s.op && <span className="nd-num block text-[13px] text-nd-fg-3">{s.op}</span>}
            </span>
            <span className="min-w-0">
              <span aria-hidden className="flex h-2 gap-[2px]">
                <span className={cn("h-full rounded-[3px]", s.strong ? "bg-nd-accent" : "bg-nd-fg-2")} style={{ width: `${(s.after / max) * 100}%` }} />
                {lost > 0 && <span className="h-full rounded-[3px] bg-nd-fg/[.1]" style={{ width: `calc(${(lost / max) * 100}% - 2px)` }} />}
              </span>
              {s.note && <span className="mt-1.5 block text-[13px] leading-snug text-nd-fg-2">{s.note}</span>}
            </span>
            <span className={cn("nd-num text-right text-[14px]", s.strong ? "font-semibold text-nd-fg" : "text-nd-fg-2")}>{num(s.after)}</span>
          </li>
        );
      })}
    </ol>
  );
}

type Settled = ReturnType<typeof usePerf>["data"]["settlement"];
/** 이 성과들을 거쳐 나뉜 돈 — who 를 주면 그 사람이 받은 것만 */
export const moneyOf = (s: Settled, items: Pick<ItemView, "id">[], who?: string) => {
  const ids = new Set(items.map((i) => i.id));
  return s.lines.filter((l) => ids.has(l.item) && l.who in s.biz[l.biz].points && (!who || l.who === who)).reduce((n, l) => n + wonOf(s.biz[l.biz], l.points), 0);
};

/** 이 성과를 거쳐 나뉜 돈 — 이어받은 것까지 */
export function moneyThrough(item: string, s: Settled) {
  const by: Record<string, number> = {};
  const biz = new Map<string, number>();
  s.lines.filter((l) => l.item === item && l.points > 0).forEach((l) => {
    const r = s.biz[l.biz];
    const w = l.who in r.points ? wonOf(r, l.points) : 0;
    by[l.who] = (by[l.who] ?? 0) + w;
    biz.set(l.biz, (biz.get(l.biz) ?? 0) + w);
  });
  return { by, total: Object.values(by).reduce((a, b) => a + b, 0), biz: [...biz].filter(([, w]) => w >= 1).map(([b, w]) => ({ label: BIZ_LABEL[b as keyof typeof BIZ_LABEL], won: w })) };
}
