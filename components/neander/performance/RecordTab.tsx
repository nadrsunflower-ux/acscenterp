"use client";

// ============================================================
//  심사 기록 — 서버를 믿지 않아도 직접 확인할 수 있게
// ------------------------------------------------------------
//  열면 이 브라우저가 세 가지를 다시 해 본다: 공개 기록의 사슬을 처음부터 계산하고, 지난번에 이 브라우저가
//  본 마지막 줄이 그대로 있는지 보고, 저장된 판단으로 점수와 금액을 처음부터 다시 낸다.
//  보고 있는 동안 줄이 늘면 새 줄만 받아 잇되, 사슬은 그때마다 처음부터 다시 계산한다.
// ============================================================
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CircleAlert, CircleCheck, RotateCcw } from "lucide-react";
import { Button, Card, ChartTooltip, Disclosure, EmptyState, ErrorState, Icon, LoadingState, SectionHeader, Select, cn } from "@/components/neander/ui";
import { verifyChain, type ChainCheck } from "@/lib/neander/performance/chain";
import { fetchLog, sha256 } from "@/lib/neander/performance/client";
import { seatsWithin } from "@/lib/neander/performance/dots";
import { isIdle, settle } from "@/lib/neander/performance/engine";
import type { Flag, LogRow } from "@/lib/neander/performance/model";
import { AUDITORS, JUDGES } from "@/lib/neander/performance/panel";
import { BIZ, FLAG_LABEL, RULE_LOG } from "@/lib/neander/performance/rules";
import type { PerfData } from "@/lib/neander/performance/server/service";
import { usePerf } from "./ctx";
import { useWidth } from "./FlowChart";
import { JudgePcs } from "./JudgePcs";
import { IDLE, Working, num, pct, when } from "./parts";

/**
 * 지난번에 이 브라우저가 확인한 마지막 줄. 누가 기록을 통째로 다시 써서 사슬을 새로 이어도,
 * 네 사람의 브라우저가 기억하는 줄까지 바꾸지는 못한다.
 */
const SEEN = "performance.head";
interface Seen { seq: number; hash: string; at: number }
const lastSeen = (): Seen | null => {
  try {
    return JSON.parse(localStorage.getItem(SEEN) ?? "null") as Seen | null;
  } catch {
    return null;
  }
};
/** was 는 줄을 받기 전에 읽은 것 — 받는 사이에 다른 창이 더 나중 줄을 적어 두면, 멀쩡한 기록이 사라진 것으로 보인다 */
function sinceLast(rows: LogRow[], was: Seen | null): Extract<ChainCheck, { ok: false }> | null {
  if (!was) return null;
  const now = rows.find((r) => r.seq === was.seq);
  return now?.hash === was.hash ? null : { ok: false, count: rows.length, brokenAt: was.seq, why: `이 브라우저가 ${when(was.at)}에 확인한 줄이 ${now ? "다른 내용으로 바뀌었습니다" : "사라졌습니다"}` };
}
const remember = (rows: LogRow[]) => {
  const last = rows[rows.length - 1];
  if (!last || last.seq < (lastSeen()?.seq ?? 0)) return;
  try {
    localStorage.setItem(SEEN, JSON.stringify({ seq: last.seq, hash: last.hash, at: Date.now() } satisfies Seen));
  } catch {
    // 저장할 수 없는 창에서는 다음에 견주지 못할 뿐이다
  }
};

/** 받은 판단으로 이 브라우저가 다시 낸 숫자와 서버가 준 숫자가 어긋난 곳 */
function recount(data: PerfData): string[] {
  const s = settle({ month: data.month, execs: data.execs.map((e) => e.id), items: data.items, links: data.links, doc: data.doc, carry: data.carry });
  const off: string[] = [];
  BIZ.forEach((b) => data.execs.forEach((e) => s.biz[b].won[e.id] !== data.settlement.biz[b].won[e.id] && off.push(`${b} ${e.name}`)));
  Object.values(s.items).forEach((i) => Math.abs(i.points - (data.settlement.items[i.id]?.points ?? 0)) > 1e-6 && off.push(i.id));
  return off;
}

export function RecordTab() {
  const { data } = usePerf();
  const [rows, setRows] = useState<LogRow[] | null>(null);
  const [chain, setChain] = useState<ChainCheck | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const rev = data.head.seq;
  /** 확인마다 붙이는 차례 — 앞서 부른 것이 늦게 끝나 새 답을 덮지 않게 */
  const turn = useRef(0);
  const held = useRef<LogRow[]>([]);
  const check = useCallback(async (whole = false) => {
    const mine = ++turn.current;
    setBusy(true);
    try {
      const was = lastSeen();
      const r = await fetchLog(whole ? [] : held.current);
      const found = await verifyChain(r.rows, sha256, r.head);
      if (mine !== turn.current) return;
      const gap = found.ok ? sinceLast(r.rows, was) : null;
      if (found.ok && !gap) remember(r.rows);
      // 어긋난 줄은 쥐고 있지 않는다 — 다음에는 처음부터 다시 받는다
      held.current = found.ok ? r.rows : [];
      setRows(r.rows);
      setChain(gap ?? found);
      setError(null);
    } catch (e) {
      if (mine === turn.current) setError(e instanceof Error ? e.message : "기록을 불러오지 못했습니다.");
    } finally {
      if (mine === turn.current) setBusy(false);
    }
  }, []);
  useEffect(() => void check(), [check, rev]);
  // 앞선 규칙이나 계산식으로 확정한 달은 그때의 계산이 굳어 있다 — 지금 식으로 다시 내면 다른 것이 당연하다
  const { closed } = data.doc;
  const past = !!closed && (closed.rule !== data.rule || (closed.formula ?? 1) !== RULE_LOG.length);
  const off = useMemo(() => (past ? [] : recount(data)), [data, past]);
  const judged = Object.keys(data.settlement.items).length;

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <SectionHeader size="lg" title="지금 이 브라우저에서 다시 확인했습니다" action={<Button size="sm" variant="secondary" icon={RotateCcw} loading={busy} onClick={() => void check(true)}>다시 확인</Button>} />
        {error ? <ErrorState description={error} /> : (
          <ul className="grid gap-4 md:grid-cols-2">
            <Check ok={chain?.ok} title={!chain ? "기록을 처음부터 읽는 중입니다" : chain.ok ? `기록 ${chain.count.toLocaleString("ko-KR")}줄이 빠짐없이 이어져 있습니다` : `기록 ${chain.brokenAt}번째 줄이 맞지 않습니다`}
              text={chain && !chain.ok ? `${chain.why}. 네 사람에게 알리고 확정을 멈춰 주세요.` : "한 줄마다 앞줄의 지문이 들어 있어, 누가 나중에 한 글자라도 고치거나 지우면 여기서 드러납니다. 이 브라우저가 지난번에 확인한 마지막 줄과도 견줍니다."} />
            <Check ok={!judged || past ? undefined : !off.length} title={!judged ? "아직 다시 계산할 점수가 없습니다" : past ? "이 달은 확정할 때의 숫자 그대로입니다" : off.length ? "다시 계산한 금액이 서버와 다릅니다" : "다시 계산한 금액이 서버와 1원까지 같습니다"}
              text={!judged ? "심사를 마친 성과가 생기면 공개된 계산식으로 처음부터 다시 냅니다." : past ? "확정한 뒤에 채점 규칙이나 계산식이 바뀌어, 지금 식으로는 다시 계산하지 않습니다. 무엇이 바뀌었는지는 「채점 기준」 탭 맨 아래에, 네 사람이 동의한 숫자는 아래 기록의 「확정」 줄에 있습니다." : off.length ? "네 사람에게 알리고 확정을 멈춰 주세요." : `심사 판단 ${judged}건을 공개된 계산식에 넣어 처음부터 다시 냈습니다.`} />
          </ul>
        )}
      </Card>
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Agreement />
        <Audit />
      </div>
      <JudgePcs />
      <LogCard rows={rows} />
    </div>
  );
}

const Check = ({ ok, title, text }: { ok?: boolean; title: string; text: string }) => (
  <li className="flex gap-3">
    <Icon icon={ok === false ? CircleAlert : CircleCheck} size={20} className={cn("mt-0.5 shrink-0", ok === undefined ? "text-nd-fg-4" : ok ? "text-nd-success" : "text-nd-danger")} />
    <span><span className="block text-[15px] font-medium leading-snug text-nd-fg">{title}</span><span className="mt-1 block text-[13px] leading-relaxed text-nd-fg-2">{text}</span></span>
  </li>
);

/** 이보다 덜 다르면 같게 본 것이다 */
const SAME = 0.005;
/** 심사 셋이 가운데 값에서 얼마나 벗어났나 — 점 하나가 성과 하나. 가운데 값과 같은 것은 어느 심사에나 많아서 점 대신 수로 적는다 */
function Agreement() {
  const { data, itemOf, openItem } = usePerf();
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<{ x: number; y: number; id: string } | null>(null);
  const rows = useMemo(() => JUDGES.map((judge) => ({
    judge,
    all: data.items.flatMap((i) => {
      const v = !i.void && data.settlement.items[i.id] ? i.months[data.month]?.verdict : undefined;
      const mine = v?.solo[judge.key];
      const values = v ? Object.values(v.solo).sort((a, b) => a - b) : [];
      const mid = values[(values.length - 1) >> 1];
      return mine && mid ? [{ id: i.id, mine, mid, k: Math.log2(mine / mid) }] : [];
    }),
  })), [data]);
  const LEFT = 74;
  const TOP = 18;
  const span = 2;
  const lanes = useMemo(() => {
    const x = (k: number) => LEFT + ((Math.max(-span, Math.min(span, k)) + span) / (span * 2)) * (width - LEFT - 14);
    let top = 0;
    const list = rows.map((r) => {
      const dots = r.all.filter((d) => Math.abs(d.k) >= SAME).map((d) => ({ ...d, x: x(d.k) }));
      const dy = seatsWithin(dots.map((d) => d.x), 44);
      const half = Math.max(11, ...dy.map((y) => Math.abs(y) + 5));
      const lane = { judge: r.judge, top, mid: top + TOP + half, dots: dots.map((d, i) => ({ ...d, dy: dy[i] })), hard: dots.filter((d) => d.k < 0).length, kind: dots.filter((d) => d.k > 0).length, same: r.all.length - dots.length };
      top += TOP + half * 2 + 14;
      return lane;
    });
    return { x, list, height: top };
  }, [rows, width]);
  const { x } = lanes;
  const spread = data.items.filter((i) => !i.void && (i.months[data.month]?.rounds ?? 1) > 1).length;
  const any = rows.some((r) => r.all.length);
  return (
    <Card>
      <SectionHeader size="lg" title="심사 셋은 얼마나 달랐나" />
      <p className="mb-4 text-[14px] leading-relaxed text-nd-fg-2">점 하나가 성과 하나입니다. 가운데 선은 셋이 저마다 낸 점수의 가운데 값이고, 왼쪽은 더 짜게, 오른쪽은 더 후하게 본 것입니다. 가운데 값과 같게 본 것은 점 대신 수로 적었습니다.{spread > 0 && ` 크게 갈린 ${spread}건은 서로의 이유를 읽고 다시 매겼습니다.`}</p>
      <div ref={ref} className="relative">
        {!any ? <EmptyState compact title="아직 심사가 없습니다" /> : width > 0 && (
          <svg width={width} height={lanes.height + 20} role="group" aria-label="심사마다 가운데 값에서 벗어난 정도" onMouseLeave={() => setTip(null)}>
            {[-2, -1, 0, 1, 2].map((k) => (
              <g key={k}>
                <line x1={x(k)} x2={x(k)} y1={0} y2={lanes.height} className={k ? "stroke-nd-fg/10" : "stroke-nd-fg-3"} strokeWidth={1} />
                <text x={x(k)} y={lanes.height + 16} textAnchor={k === 2 ? "end" : "middle"} className="fill-nd-fg-3 text-[12px]">{k === 0 ? "같음" : k < 0 ? `1/${2 ** -k}` : `${2 ** k}배`}</text>
              </g>
            ))}
            {lanes.list.map((r) => (
              <g key={r.judge.key}>
                <text x={0} y={r.mid - 2} className="fill-nd-fg text-[13px]">{r.judge.label}</text>
                <text x={0} y={r.mid + 14} className="fill-nd-fg-3 text-[12px]">{r.judge.maker}</text>
                {([[-2, "start", `더 짜게 ${r.hard}건`], [0, "middle", `같음 ${r.same}건`], [2, "end", `더 후하게 ${r.kind}건`]] as const).map(([k, anchor, text]) => (
                  <text key={k} x={x(k)} y={r.top + 12} textAnchor={anchor} paintOrder="stroke" strokeWidth={6} className="fill-nd-fg-2 stroke-nd-content text-[12px]">{text}</text>
                ))}
                {r.dots.map((d) => (
                  <circle key={d.id} cx={d.x} cy={r.mid + d.dy} r={tip?.id === d.id ? 5.5 : 4} role="button" tabIndex={0} aria-label={`${itemOf(d.id)?.title} ${r.judge.label} ${num(d.mine)}점, 가운데 ${num(d.mid)}점`}
                    className={cn("cursor-pointer stroke-nd-content outline-none", tip?.id === d.id ? "fill-nd-accent" : "fill-nd-fg-2")} strokeWidth={1.5}
                    onMouseMove={(e) => setTip({ x: e.clientX, y: e.clientY, id: d.id })}
                    onFocus={(e) => { const b = e.currentTarget.getBoundingClientRect(); setTip({ x: b.left, y: b.top, id: d.id }); }} onBlur={() => setTip(null)}
                    onClick={() => openItem(d.id)} onKeyDown={(e) => e.key === "Enter" && openItem(d.id)} />
                ))}
              </g>
            ))}
          </svg>
        )}
      </div>
      <ChartTooltip at={tip} title={tip ? itemOf(tip.id)?.title ?? "" : ""} unit="" className="!max-w-[22rem]" rows={tip ? rows.flatMap((r) => r.all.filter((d) => d.id === tip.id).map((d) => ({ key: r.judge.key, label: r.judge.label, value: `${num(d.mine)}점`, total: false }))) : []} />
    </Card>
  );
}

const auditorOf = (key: string) => AUDITORS.find((a) => a.key === key)?.label ?? key;
/** 지적들 — only 는 한 곳만 짚어 점수에 넣지 않은 것 */
function Flags({ list, only }: { list: Flag[]; only?: boolean }) {
  const { data, itemOf, openItem } = usePerf();
  return (
    <ul className="flex flex-col divide-y divide-nd-line">
      {list.map((f) => (
        <li key={f.id} className="py-3 text-[14px] leading-relaxed">
          <span className="flex flex-wrap items-baseline justify-between gap-x-4">
            <span className="font-medium text-nd-fg">{FLAG_LABEL[f.kind]}{f.cut > 0 && ` · ${pct(f.cut, 0)} ${only ? "깎자고 봄" : "깎음"}`}</span>
            {!!f.by?.length && <span className="text-[13px] text-nd-fg-3">{f.by.map(auditorOf).join(" · ")}</span>}
          </span>
          <span className="block text-nd-fg">{f.reason}</span>
          {f.ask && <span className="block text-nd-fg-2">{f.ask}</span>}
          {!only && isIdle(data.settlement.items, f) && <span className="block text-nd-fg-2">{IDLE}</span>}
          <span className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5">{f.itemIds.map((id) => itemOf(id) && <button key={id} type="button" onClick={() => openItem(id)} className="text-left text-[13px] text-nd-accent-strong hover:underline">{itemOf(id)!.title}</button>)}</span>
        </li>
      ))}
    </ul>
  );
}
function Audit() {
  const { data, execOf } = usePerf();
  const { flags, lone = [], auditAt, auditors = [] } = data.doc;
  const missed = auditors.length ? AUDITORS.filter((a) => !auditors.some((x) => x.key === a.key)) : [];
  return (
    <Card>
      <SectionHeader size="lg" title="감사 셋이 본 것" hint={auditAt ? when(auditAt) : undefined} />
      {data.auditing && <div className="mb-3"><Working>한 달 치 전체를 훑고 있습니다</Working></div>}
      <p className="text-[14px] leading-relaxed text-nd-fg-2">
        {auditAt ? "감사 셋이 서로의 답을 모른 채 한 달 치를 한꺼번에 놓고 보았습니다." : "심사가 모두 끝나면 감사 셋이 저마다 한 달 치를 한꺼번에 놓고 쪼개 올린 것, 겹친 것, 부풀린 것을 찾습니다."} 둘 이상이 함께 짚은 것만 점수에 넣습니다.
        {auditAt && !flags.length && " 이번에는 그런 것이 없습니다."}
        {missed.length > 0 && ` 이번에는 둘만 답했습니다(답하지 못한 곳: ${missed.map((a) => a.label).join(" · ")}).`}
      </p>
      {flags.length > 0 && <Flags list={flags} />}
      {auditAt && (
        <div className="mt-3 flex flex-col gap-2">
          {lone.length > 0 && <Disclosure title={`한 곳만 짚은 것 ${lone.length}건`} description="점수에는 넣지 않았습니다. 맞는 말인지 네 사람이 읽어 보고 이의로 다룰 수 있습니다."><Flags list={lone} only /></Disclosure>}
          {auditors.length > 0 && (
            <Disclosure title="감사마다 한 달 전체를 본 의견" description="어느 AI가 누구의 PC에서 답했는지 함께 적습니다">
              <ul className="flex flex-col gap-4 text-[14px] leading-relaxed">
                {auditors.map((a) => (
                  <li key={a.key}>
                    <span className="block text-[13px] text-nd-fg-3"><b className="font-medium text-nd-fg">{auditorOf(a.key)}</b> · {AUDITORS.find((x) => x.key === a.key)?.maker} · {a.model}{a.by && execOf(a.by) ? ` · ${execOf(a.by)!.name} 님의 PC에서 답함` : ""}</span>
                    <span className="block text-nd-fg">{a.note}</span>
                  </li>
                ))}
              </ul>
            </Disclosure>
          )}
        </div>
      )}
    </Card>
  );
}

const KIND: Record<string, string> = { add: "올림", edit: "고침", append: "덧붙임", confirm: "확인", object: "이의", void: "뺌", rule: "조정", link: "잇기", consent: "동의", close: "확정", judge: "심사", audit: "감사", open: "열기", setup: "준비", join: "함께 함", seen: "보았음", answer: "물음 답함", trial: "연습 여부", pc: "PC 연결" };
function LogCard({ rows }: { rows: LogRow[] | null }) {
  const { openItem, itemOf } = usePerf();
  const [kind, setKind] = useState("all");
  const [limit, setLimit] = useState(30);
  const top = useRef<HTMLDivElement>(null);
  const kinds = [...new Set((rows ?? []).map((r) => r.kind))];
  const list = (rows ?? []).filter((r) => kind === "all" || r.kind === kind).sort((a, b) => b.seq - a.seq);
  return (
    <Card>
      <div ref={top} />
      <SectionHeader size="lg" title="전체 기록" hint="지우거나 고칠 수 없습니다" action={<Select size="sm" className="w-[8.5rem]" aria-label="기록 종류" value={kind} onChange={(e) => { setKind(e.target.value); setLimit(30); }}><option value="all">모든 기록</option>{kinds.map((k) => <option key={k} value={k}>{KIND[k] ?? k}</option>)}</Select>} />
      {!rows ? <LoadingState size="block" /> : !list.length ? <EmptyState compact title="기록이 없습니다" /> : (
        <ol className="flex flex-col divide-y divide-nd-line">
          {list.slice(0, limit).map((r) => (
            <li key={r.seq} className="grid gap-x-4 gap-y-0.5 py-2.5 text-[14px] sm:grid-cols-[56px_150px_minmax(0,1fr)_84px] sm:items-baseline">
              <span className="nd-num text-[13px] text-nd-fg-3 max-sm:hidden">#{r.seq}</span>
              <span className="text-[13px] text-nd-fg-2">{when(r.at)} · {r.actor}{r.data?.via === "cc" && <span className="text-nd-fg-3"> · 클로드 코드</span>}</span>
              {r.itemId && itemOf(r.itemId) ? <button type="button" onClick={() => openItem(r.itemId!)} className="min-w-0 break-words text-left leading-relaxed text-nd-fg hover:underline">{r.text}</button> : <span className="min-w-0 break-words leading-relaxed text-nd-fg">{r.text}</span>}
              <span title={r.hash} className="font-mono text-[12px] text-nd-fg-3 max-sm:hidden sm:text-right">{r.hash.slice(0, 8)}</span>
            </li>
          ))}
        </ol>
      )}
      {list.length > limit && <div className="mt-3 text-center"><Button variant="secondary" size="sm" onClick={() => setLimit((n) => n + 100)}>더 보기 ({list.length - limit}줄)</Button></div>}
    </Card>
  );
}
