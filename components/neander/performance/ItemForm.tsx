"use client";

// ============================================================
//  성과 적는 칸 — 새로 올릴 때와 고칠 때 같이 쓴다
// ------------------------------------------------------------
//  점수 · 크기 · 단계를 적는 칸은 없다. 사람은 무엇을 했는지만 적고 판단은 심사가 한다.
// ============================================================
import { useId, useLayoutEffect, useRef, type ComponentProps, type ReactNode } from "react";
import { Plus, X } from "lucide-react";
import { Button, Checkbox, Disclosure, Field, IconButton, Input, NumberInput, Select, Textarea, cn, fitTextarea } from "@/components/neander/ui";
import type { LinkInput } from "@/lib/neander/performance/client";
import { isUnknown, shortId, type ItemInput, type PerfItem } from "@/lib/neander/performance/model";
import { BIZ, BIZ_HINT, BIZ_LABEL, TYPES, TYPE_RULE, type Biz, type PerfType } from "@/lib/neander/performance/rules";
import type { Candidate } from "@/lib/neander/performance/server/service";
import { EVIDENCE_MAX, LONGEST, QTY_MAX, overLong, tooLong } from "@/lib/neander/performance/tidy";
import { usePerf } from "./ctx";
import { PROOF_TIP, badUrl } from "./MoreFields";
import { Dot, FOLD, lateText, monthName } from "./parts";

/** 유형마다 적어 두면 심사가 되묻지 않는 것 */
const TIP: Partial<Record<PerfType, string>> = {
  sales: "매장에서 이번 달에 늘어난 매출도 장부 숫자가 있으면 여기에 올립니다. 한 일은 수량과 날짜로 적어 주세요.",
  scout: "한 달 동안 여러 고객의 문의와 견적에 답한 일은 한 사람에 한 건으로 모으고, 고객 수와 조건을 바꾼 횟수를 적어 주세요. 사흘 이상 일한 제안만 따로 올립니다.",
  asset: "새로 만든 기능과 있던 것을 고친 일을 나눠 적어 주세요. 이 달에 실제로 쓰거나 고객이 쓴 기록이 있으면 함께 적습니다.",
  ops: "한 달 치를 한 사람에 한 건으로 모아 적습니다. 실제로 한 날 수와 횟수, 처리한 건수를 적어 주세요.",
};

/** 화면에서만 쓰는 key — 가운데 줄을 지워도 다른 줄의 글과 초점이 밀리지 않게 */
export interface LinkRow extends LinkInput {
  key: string;
}
export const linkRow = (l: LinkInput = { how: "" }): LinkRow => ({ ...l, key: shortId() });
export interface FormValue extends ItemInput {
  links: LinkRow[];
}
export const blankForm = (me: string): FormValue => ({ title: "", summary: "", biz: "exp", type: "asset", root: "", rootLabel: "", people: [{ id: me, did: "", claim: 100 }], other: 0, qty: [], evidence: [], links: [] });
export const formOf = (i: PerfItem): FormValue => ({
  title: i.title, summary: i.summary, biz: i.biz, type: i.type, root: i.root, rootLabel: i.rootLabel, start: i.start, end: i.end,
  people: i.people, other: i.other, otherWho: i.otherWho, qty: i.qty, money: i.money, baseline: i.baseline, evidence: i.evidence, links: [],
});
export const formOfProject = (c: Candidate, me: string): FormValue => ({
  ...blankForm(me), title: c.name.slice(0, 80), type: "sales", rootLabel: c.name.slice(0, 40),
  start: c.start, end: c.end, money: { amount: c.supply, projectId: c.projectId }, evidence: [{ id: shortId(), label: `ERP 프로젝트 ${c.code} — ${c.status}` }],
});
/** 한 줄로 적는 이어진 일에서 빠졌거나 너무 긴 것 */
export const linkProblem = (l: LinkInput): string | null =>
  !l.how.trim() || (!l.to && !l.toText?.trim()) ? "이어진 일에는 어느 성과를 어떻게 도왔는지 적어 주세요."
    : tooLong("어떻게 도왔나", l.how, LONGEST.how) ?? tooLong("앞으로 될 결과", l.toText, 120) ?? tooLong("사이에 있는 사람 · 회사", l.via, 60) ?? tooLong("이어졌다는 근거", l.proof, LONGEST.how) ?? null;
/** 무엇이 비어 있거나 넘치는지 — 서버와 같은 말로 먼저 알려 준다 */
export function problemOf(v: FormValue): string | null {
  if (v.title.trim().length < 2) return "무엇을 해냈는지 제목을 적어 주세요.";
  if (v.summary.trim().length < 5) return "무엇을 했는지 한두 문장으로 적어 주세요.";
  if (!v.people.length) return "함께 한 사람을 한 명 이상 골라 주세요.";
  if (v.people.some((p) => !p.did.trim())) return "사람마다 한 일을 적어 주세요.";
  const sum = v.people.reduce((n, p) => n + p.claim, 0) + v.other;
  if (Math.abs(sum - 100) > 1) return `몫을 모두 더하면 100%여야 합니다. 지금은 ${sum}%입니다.`;
  if (v.start && v.end && v.start > v.end) return "시작한 날이 끝난 날보다 늦습니다.";
  if (v.qty.some((q) => !q.label.trim() && q.after > 0)) return "무엇을 센 수량인지 이름을 적어 주세요.";
  const url = v.evidence.map((e) => badUrl(e.url)).find(Boolean);
  if (url) return url;
  const long = overLong(v);
  if (long) return long;
  const links = v.links.map(linkProblem).find(Boolean);
  if (links) return links;
  const to = v.links.flatMap((l) => l.to ?? []);
  return new Set(to).size < to.length ? "같은 성과를 두 번 이었습니다. 하나로 모아 적어 주세요." : null;
}

/** 글만큼 자라는 칸 — 이미 적힌 긴 글이 잘려 보이지 않게 */
function GrowArea(p: ComponentProps<typeof Textarea>) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    if (ref.current) fitTextarea(ref.current, { border: true });
  }, [p.value]);
  return <Textarea ref={ref} {...p} />;
}

/** bound — 앞 달에 이미 셈한 계약이 묶여 있으면 풀거나 바꾸지 못한다 */
export function ItemForm({ value: v, onChange, withLinks = true, bound = false }: { value: FormValue; onChange: (v: FormValue) => void; withLinks?: boolean; bound?: boolean }) {
  const { data, isOpen } = usePerf();
  const rootsId = useId();
  const set = <K extends keyof FormValue>(k: K, x: FormValue[K]) => onChange({ ...v, [k]: x });
  const roots = [...new Set(data.items.filter((i) => !i.void).map((i) => i.rootLabel))].sort((a, b) => a.localeCompare(b, "ko"));
  const project = v.money?.projectId ? data.projects[v.money.projectId] : undefined;
  const m = monthName(data.month);
  return (
    <div className="flex flex-col gap-6">
      <Field label="무엇을 해냈나요" required><Input value={v.title} onChange={(e) => set("title", e.target.value)} placeholder="예: ○○ 행사 부스 납품" /></Field>
      <Field label="내용" required hint={`무엇을, 왜, 지금 어디까지 갔는지 적습니다. 확정된 일과 예정을 나눠 적어 주세요. ${TIP[v.type] ?? ""}`}><GrowArea rows={4} value={v.summary} onChange={(e) => set("summary", e.target.value)} /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="사업" hint={BIZ_HINT[v.biz]}><Select value={v.biz} onChange={(e) => set("biz", e.target.value as Biz)}>{BIZ.map((b) => <option key={b} value={b}>{BIZ_LABEL[b]}</option>)}</Select></Field>
        <Field label="유형" hint={TYPE_RULE[v.type].desc}><Select value={v.type} onChange={(e) => set("type", e.target.value as PerfType)}>{TYPES.map((t) => <option key={t} value={t}>{TYPE_RULE[t].label}</option>)}</Select></Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_150px_150px]">
        <Field label="묶음 이름 — 어느 계약, 어느 산출물의 일인가" hint="이름이 같으면 한 덩어리로 합쳐 잽니다. 한 계약의 제안과 제작은 같은 이름으로, 고객이 같아도 계약이나 만든 것이 다르면 다른 이름으로 적습니다."><Input list={rootsId} value={v.rootLabel} onChange={(e) => onChange({ ...v, rootLabel: e.target.value, root: "" })} /></Field>
        <datalist id={rootsId}>{roots.map((r) => <option key={r} value={r} />)}</datalist>
        <Field label="시작"><Input type="date" value={v.start ?? ""} onChange={(e) => set("start", e.target.value || undefined)} /></Field>
        <Field label="끝"><Input type="date" value={v.end ?? ""} onChange={(e) => set("end", e.target.value || undefined)} /></Field>
      </div>
      {withLinks && !!v.end && v.end < data.since && <p className="-mt-2 text-[15px] leading-relaxed text-nd-warning-text">{lateText(data, isOpen)}</p>}

      <PeopleFields v={v} onChange={onChange} />

      <Rows label="근거" full={v.evidence.length >= EVIDENCE_MAX && `${EVIDENCE_MAX}개까지 적습니다`} hint={`배포 주소 · 계약서 · 메일처럼 다른 사람이 확인할 수 있는 것. ${PROOF_TIP}`} onAdd={() => set("evidence", [...v.evidence, { id: shortId(), label: "" }])}>
        {v.evidence.map((e, i) => (
          <div key={e.id} className="grid grid-cols-[minmax(0,1fr)_36px] gap-2 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_36px]">
            <Input aria-label="근거 이름" value={e.label} placeholder="무엇이 확인되는지" onChange={(x) => set("evidence", v.evidence.map((y, n) => (n === i ? { ...y, label: x.target.value } : y)))} />
            <Input aria-label="근거 주소" className="max-sm:col-start-1 max-sm:row-start-2" value={e.url ?? ""} placeholder="https:// (있으면)" onChange={(x) => set("evidence", v.evidence.map((y, n) => (n === i ? { ...y, url: x.target.value } : y)))} />
            <IconButton icon={X} label="이 근거 지우기" onClick={() => set("evidence", v.evidence.filter((_, n) => n !== i))} />
          </div>
        ))}
      </Rows>

      <Disclosure className={FOLD} title="수량 · 금액 · 전부터 있던 것" description="있으면 적습니다" defaultOpen={v.qty.length > 0 || !!v.money || !!v.baseline}>
        <div className="flex flex-col gap-5">
          <Rows label="수량" full={v.qty.length >= QTY_MAX && `${QTY_MAX}줄까지 적습니다`} hint={`${m} 전에 이미 있던 수와 지금 전체 수를 함께 적습니다. 한 일의 양을 가장 잘 나타내는 수를 맨 위에 둡니다.`} onAdd={() => set("qty", [...v.qty, { label: "", before: 0, after: 0, unit: "개" }])}>
            {v.qty.length > 0 && <div aria-hidden className="hidden gap-2 px-1 text-[15px] text-nd-fg-2 sm:grid sm:grid-cols-[minmax(0,1fr)_120px_120px_64px_36px]"><span>무엇</span><span>{m} 전</span><span>지금 전체</span><span>단위</span></div>}
            {v.qty.map((q, i) => {
              const put = (patch: Partial<typeof q>) => set("qty", v.qty.map((y, n) => (n === i ? { ...y, ...patch } : y)));
              return (
                <div key={i}>
                  <div className="grid grid-cols-[minmax(0,1fr)_64px_36px] gap-2 sm:grid-cols-[minmax(0,1fr)_120px_120px_64px_36px]">
                    <Input aria-label="무엇을 셌나" value={q.label} placeholder="무엇 (예: 문항)" onChange={(e) => put({ label: e.target.value })} />
                    <label className="max-sm:col-start-1 max-sm:row-start-2"><span className="mb-1 block text-[15px] text-nd-fg-2 sm:sr-only">{m} 전에 있던 수</span><NumberInput className="w-full" value={q.before} onValueChange={(x) => put({ before: Number(x) || 0 })} /></label>
                    <label className="max-sm:col-span-2 max-sm:col-start-2 max-sm:row-start-2"><span className="mb-1 block text-[15px] text-nd-fg-2 sm:sr-only">지금 전체</span><NumberInput className="w-full" value={q.after} onValueChange={(x) => put({ after: Number(x) || 0 })} /></label>
                    <Input aria-label="단위" className="max-sm:col-start-2 max-sm:row-start-1" value={q.unit} onChange={(e) => put({ unit: e.target.value })} />
                    <IconButton icon={X} label="이 수량 지우기" onClick={() => set("qty", v.qty.filter((_, n) => n !== i))} />
                  </div>
                  {q.after > 0 && q.before > q.after && <p className="mt-1 text-[15px] text-nd-warning-text">지금 전체가 {m} 전보다 적습니다. 더한 수가 아니라 지금 있는 전체 수를 적었는지 봐 주세요.</p>}
                </div>
              );
            })}
          </Rows>
          <div className="grid gap-4 sm:grid-cols-[180px_minmax(0,1fr)]">
            <Field label="금액 (공급가)" hint={v.money?.projectId ? "장부와 묶여 있어 계약액 · 입금은 장부에서 읽습니다." : undefined}><NumberInput value={v.money?.amount || ""} disabled={!!v.money?.projectId} onValueChange={(x) => set("money", Number(x) > 0 || v.money?.note ? { ...v.money, amount: Number(x) || 0 } : undefined)} /></Field>
            <Field label="금액 메모" hint="확정이 아니면 「견적」 「예상」이라고 적어 주세요."><Input value={v.money?.note ?? ""} onChange={(e) => set("money", { amount: v.money?.amount ?? 0, projectId: v.money?.projectId, note: e.target.value || undefined })} /></Field>
          </div>
          {v.money?.projectId && <p className="flex flex-wrap items-center gap-2 text-[15px] text-nd-fg-2">묶인 장부: {project ? `${project.code} ${project.name}` : "ERP 프로젝트"}{bound ? <span className="text-nd-fg-2">앞 달에 이 계약으로 이미 셌으므로 바꿀 수 없습니다. 새 계약은 새 성과로 올려 주세요.</span> : <Button size="sm" variant="ghost" onClick={() => set("money", v.money?.amount ? { amount: v.money.amount, note: v.money.note } : undefined)}>장부와 묶음 풀기</Button>}</p>}
          <Field label={`${m} 전에 이미 있던 것`} hint={`전부터 있던 것을 ${m} 성과로 세지 않으려고 적습니다.`}><GrowArea rows={2} className="!min-h-[60px]" value={v.baseline ?? ""} onChange={(e) => set("baseline", e.target.value || undefined)} /></Field>
        </div>
      </Disclosure>

      {withLinks && (
        <Rows label="이 일이 도운 성과" hint="이 일 덕분에 된 것이 있으면 잇습니다. 결과가 난 성과의 점수 일부가 이 일로 넘어옵니다." full={v.links.length >= 10 && "10개까지 잇습니다"} onAdd={() => set("links", [...v.links, linkRow()])}>
          {v.links.map((l) => <LinkFields key={l.key} value={l} onChange={(x) => set("links", v.links.map((y) => (y.key === l.key ? { ...x, key: l.key } : y)))} onRemove={() => set("links", v.links.filter((y) => y.key !== l.key))} />)}
        </Rows>
      )}
    </div>
  );
}

function PeopleFields({ v, onChange }: { v: FormValue; onChange: (v: FormValue) => void }) {
  const { data } = usePerf();
  const sum = v.people.reduce((n, p) => n + p.claim, 0) + v.other;
  const m = monthName(data.month);
  const unknown = !v.other && [v.summary, ...v.people.map((p) => p.did)].some(isUnknown);
  const has = (id: string) => v.people.some((p) => p.id === id);
  // 사람을 더하거나 빼면 남은 몫을 똑같이 나눠 채워 둔다 — 그 뒤에 고친다
  const toggle = (id: string) => {
    const next = has(id) ? v.people.filter((p) => p.id !== id) : [...v.people, { id, did: "", claim: 0 }];
    const order = new Map(data.execs.map((e, i) => [e.id, i]));
    next.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
    const rest = 100 - v.other;
    const each = next.length ? Math.floor(rest / next.length) : 0;
    onChange({ ...v, people: next.map((p, i) => ({ ...p, claim: i === 0 ? rest - each * (next.length - 1) : each })) });
  };
  const put = (id: string, patch: Partial<(typeof v.people)[number]>) => onChange({ ...v, people: v.people.map((p) => (p.id === id ? { ...p, ...patch } : p)) });
  return (
    <fieldset>
      <legend className="mb-1 text-[15px] font-bold text-nd-fg">함께 한 사람과 몫 <span className="text-nd-danger" aria-hidden>*</span></legend>
      <p className="mb-3 text-[15px] leading-relaxed text-nd-fg-2">함께 한 사람을 빠뜨리지 마세요. 적힌 사람은 화면에서 내용과 몫을 확인하고, 다르면 이의를 남깁니다. 몫은 {m}에 한 일로 나눕니다. {m}에 계약이 됐으면 앞서 한 제안과 협상도 넣습니다.</p>
      <div className="flex flex-col divide-y divide-nd-line rounded-nd-md border border-nd-border">
        {data.execs.map((e) => {
          const p = v.people.find((x) => x.id === e.id);
          return (
            <div key={e.id} className="grid grid-cols-[104px_minmax(0,1fr)_84px] items-start gap-x-3 gap-y-2 px-3 py-2.5">
              <Checkbox className="h-9" checked={!!p} onChange={() => toggle(e.id)} label={<span className="inline-flex items-center gap-1.5"><Dot color={e.color} />{e.name}</span>} />
              {p ? (
                <>
                  <GrowArea aria-label={`${e.name}의 한 일`} rows={2} className="!min-h-[60px] max-sm:col-span-3 max-sm:row-start-2" value={p.did} placeholder="구체적으로 한 일" onChange={(x) => put(e.id, { did: x.target.value })} />
                  <span className="flex items-center gap-1 max-sm:col-start-3 max-sm:row-start-1"><NumberInput aria-label={`${e.name}의 몫`} className="w-full text-right" value={p.claim} onValueChange={(x) => put(e.id, { claim: Number(x) || 0 })} /><span className="text-[15px] text-nd-fg-2">%</span></span>
                </>
              ) : <span className="col-span-2 flex h-9 items-center text-[15px] text-nd-fg-2">참여하지 않음</span>}
            </div>
          );
        })}
        <div className="grid grid-cols-[minmax(0,1fr)_84px] items-center gap-3 px-3 py-2.5 text-[16px]">
          <span className="text-nd-fg">네 사람 밖: 직원이나 협력사가 한 몫<span className="mt-0.5 block text-[15px] leading-relaxed text-nd-fg-2">돈을 주고 맡긴 외주는 남는 돈에서 빠지니, 금액을 적은 일이면 여기에 넣지 않습니다. 소개만 해 준 분도 넣지 않습니다.</span></span>
          <span className="flex items-center gap-1"><NumberInput aria-label="네 사람 밖의 몫" className="w-full text-right" value={v.other} onValueChange={(x) => onChange({ ...v, other: Number(x) || 0 })} /><span className="text-[15px] text-nd-fg-2">%</span></span>
          {v.other > 0 && <Input className="col-span-2" aria-label="네 사람 밖에서 누가 무엇을 했나" value={v.otherWho ?? ""} placeholder="누가 무엇을 했나요 (예: 직원 ○○ — 12월 4일~7일 현장 운영과 철수)" onChange={(x) => onChange({ ...v, otherWho: x.target.value || undefined })} />}
        </div>
      </div>
      {unknown && <p className="mt-1.5 text-[15px] leading-relaxed text-nd-warning-text">누가 했는지 확인 중인 일이 있으면 그 몫을 「네 사람 밖」에 적고, 옆 칸에 「확인 중」이라고 남겨 주세요. 비워 두면 이름이 적힌 사람에게 모두 나뉩니다.</p>}
      <p className={cn("mt-1.5 text-right text-[15px]", Math.abs(sum - 100) > 1 ? "text-nd-danger-text" : "text-nd-fg-2")} role="status">모두 {sum}%{Math.abs(sum - 100) > 1 && " — 100%가 되게 맞춰 주세요"}</p>
    </fieldset>
  );
}

/** 이어진 일 한 줄 — 상세 화면의 「잇기」 창도 같이 쓴다 */
export function LinkFields({ value: l, onChange, onRemove, not }: { value: LinkInput; onChange: (l: LinkInput) => void; onRemove?: () => void; not?: string }) {
  const { data } = usePerf();
  /** 아직 없는 결과를 직접 적는 중인가 — 고른 값에서 그대로 읽는다 */
  const future = !l.to && l.toText !== undefined;
  const items = data.items.filter((i) => !i.void && i.id !== not).sort((a, b) => a.title.localeCompare(b.title, "ko"));
  return (
    <div className="flex flex-col gap-2.5 rounded-nd-md border border-nd-border p-3">
      <div className="flex items-start gap-2">
        <Select aria-label="도운 성과" value={future ? "future" : l.to ?? ""} onChange={(e) => { const x = e.target.value; onChange({ ...l, to: x && x !== "future" ? x : undefined, toText: x === "future" ? l.toText ?? "" : undefined }); }}>
          <option value="">어느 성과를 도왔나요</option>
          <option value="future">아직 없는 결과 — 직접 적기</option>
          {items.map((i) => <option key={i.id} value={i.id}>{i.title}</option>)}
        </Select>
        {onRemove && <IconButton icon={X} label="이 연결 지우기" onClick={onRemove} />}
      </div>
      {future && <Input aria-label="앞으로 될 결과" value={l.toText ?? ""} placeholder="앞으로 무엇이 될지 (예: 강의 수주)" onChange={(e) => onChange({ ...l, toText: e.target.value })} />}
      <Input aria-label="어떻게 도왔나" value={l.how} placeholder="어떻게 도왔는지 한 문장" onChange={(e) => onChange({ ...l, how: e.target.value })} />
      <div className="grid gap-2.5 sm:grid-cols-2">
        <Input aria-label="사이에 있는 사람" value={l.via ?? ""} placeholder="사이에 있는 사람 · 회사 (있으면)" onChange={(e) => onChange({ ...l, via: e.target.value || undefined })} />
        <Input aria-label="근거" value={l.proof ?? ""} placeholder="근거 (없으면 심사가 낮게 봅니다)" onChange={(e) => onChange({ ...l, proof: e.target.value || undefined })} />
      </div>
    </div>
  );
}

/** full 은 더 더할 수 없는 까닭 */
function Rows({ label, hint, full, onAdd, children }: { label: string; hint?: string; full?: string | false; onAdd: () => void; children: ReactNode }) {
  return (
    <div>
      <div className="mb-2 flex items-end justify-between gap-3">
        <div><p className="text-[15px] font-bold text-nd-fg">{label}</p>{hint && <p className="mt-0.5 text-[15px] leading-relaxed text-nd-fg-2">{hint}</p>}</div>
        {full ? <span className="shrink-0 text-[15px] text-nd-fg-2">{full}</span> : <Button size="sm" variant="secondary" icon={Plus} onClick={onAdd}>더하기</Button>}
      </div>
      <div className="flex flex-col gap-2">{children}</div>
    </div>
  );
}
