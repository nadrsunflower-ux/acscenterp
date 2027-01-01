"use client";

// ============================================================
//  덧붙이는 칸 — 상세의 「덧붙이기」 창과 「성과 추가」 창이 같이 쓴다
// ------------------------------------------------------------
//  무엇을 · 누가 · 지금 전체 수. 앞 달까지 센 것은 서버가 따로 보관해 두므로 여기서는
//  이번에 더한 것만 적는다.
// ============================================================
import { Checkbox, Field, Input, NumberInput, Textarea } from "@/components/neander/ui";
import { fitJosa } from "@/lib/neander/performance/blind";
import type { appendItem } from "@/lib/neander/performance/client";
import type { ItemView } from "@/lib/neander/performance/server/service";
import { EVIDENCE_MAX, LONGEST, tooLong, urlOf } from "@/lib/neander/performance/tidy";
import { isMine } from "@/lib/neander/performance/todo";
import { usePerf, writtenIn } from "./ctx";
import { Dot, Who, monthName } from "./parts";

export interface More {
  text: string;
  who: string[];
  /** 지금 전체 수 — 적은 그대로 */
  after: string;
  url: string;
  label: string;
}
const n = (x: number) => x.toLocaleString("ko-KR");
export const PROOF_TIP = "보낸 메일이면 제목과 날짜를 적어 주세요. AI는 주소를 열어 보지 않으니, 열면 무엇이 보이는지 이름에 적습니다.";

/** 무엇이 비어 있거나 어긋나거나 넘치는지 */
export function moreProblem(v: More, item?: ItemView): string | null {
  if (v.text.trim().length < 5) return "무엇을 더 했는지 적어 주세요.";
  if (!v.who.length) return "누가 했는지 골라 주세요.";
  const q = item?.qty[0];
  if (q && Number(v.after) > 0 && Number(v.after) < q.after) return `「${q.label}」${fitJosa(q.label, "은")} 이미 ${n(q.after)}${q.unit}입니다. 더한 수가 아니라 지금 전체 수를 적어 주세요.`;
  if (item && item.evidence.length >= EVIDENCE_MAX && (v.url + v.label).trim()) return `이 성과에는 근거가 이미 ${EVIDENCE_MAX}개 있습니다. 「고치기」에서 비슷한 근거를 하나로 묶은 뒤 덧붙여 주세요.`;
  return tooLong("무엇을 더 했나요", v.text, LONGEST.entry) ?? tooLong("근거 이름", v.label, LONGEST.proof) ?? badUrl(v.url);
}
/** 근거 주소를 읽을 수 없으면 그 까닭 — 서버와 같은 말로 */
export const badUrl = (url?: string) => (urlOf(url) === null ? `근거 주소 「${url!.trim().slice(0, 40)}」를 읽을 수 없습니다. https:// 로 시작하는 주소를 적거나, 주소는 비우고 이름만 적어 주세요.` : null);
/** 주소가 없어도 이름만으로 근거가 된다 (보낸 메일의 제목과 날짜처럼) */
export const moreInput = (v: More): Parameters<typeof appendItem>[2] => ({
  text: v.text, who: v.who, ...(Number(v.after) > 0 ? { qtyAfter: Number(v.after) } : {}), ...(v.url.trim() || v.label.trim() ? { url: v.url, urlLabel: v.label } : {}),
});

export function MoreFields({ item, value: v, onChange }: { item?: ItemView; value: More; onChange: (v: More) => void }) {
  const { data, me } = usePerf();
  const set = (patch: Partial<More>) => onChange({ ...v, ...patch });
  const q = item?.qty[0];
  const first = !!item && writtenIn(item) !== data.month;
  const joined = !first && !!item && v.who.some((id) => !item.people.some((p) => p.id === id));
  const zero = !first && !!item && v.who.some((id) => item.people.some((p) => p.id === id && !p.claim));
  // 이름이 없는 성과에는 본인이 한 일만 덧붙이고, 덧붙이면 함께 한 사람으로 들어간다 — 서버도 그렇게 저장한다
  const out = !!item && !isMine(item, me.id);
  const order = data.execs.map((e) => e.id);
  const toggle = (id: string) => set({ who: order.filter((x) => (x === id ? !v.who.includes(x) : v.who.includes(x))) });
  return (
    <div className="flex flex-col gap-5">
      <Field label="무엇을 더 했나요" required><Textarea rows={4} data-autofocus value={v.text} onChange={(e) => set({ text: e.target.value })} /></Field>
      <fieldset>
        <legend className="mb-2 text-[13px] font-medium text-nd-fg-2">누가 했나요 {!out && <span className="text-nd-danger" aria-hidden>*</span>}</legend>
        {out ? <Who exec={me} className="text-[14px] text-nd-fg" /> : <div className="flex flex-wrap gap-x-5 gap-y-2.5">
          {data.execs.map((e) => <Checkbox key={e.id} checked={v.who.includes(e.id)} onChange={() => toggle(e.id)} label={<span className="inline-flex items-center gap-1.5"><Dot color={e.color} />{e.name}</span>} />)}
        </div>}
        <p className="mt-2 text-[13px] leading-relaxed text-nd-fg-3">
          {out && `덧붙이면 ${me.name} 님이 함께 한 사람으로 들어갑니다. 본인이 한 일만 적어 주세요. ${first ? `${monthName(data.month)} 몫은 우선 본인 것으로 두고, 심사 셋이 적은 일을 읽고 정합니다. ` : "몫은 0%로 들어가고, 심사 셋이 적은 일을 읽고 다시 봅니다. "}`}
          {!out && first && `${monthName(data.month)} 몫은 고른 사람끼리 똑같이 나눠 둡니다. 다르면 덧붙인 뒤 「고치기」에서 바꿔 주세요. `}
          {!out && (joined ? "새로 고른 사람의 몫은 0%로 들어갑니다. 덧붙인 뒤 「고치기」에서 정해 주세요. " : zero && "고른 사람 가운데 지금 몫이 0%인 사람이 있습니다. 덧붙인 뒤 「고치기」에서 정해 주세요. ")}
          직원이나 협력사가 함께 했으면 위에 같이 적어 주세요.
        </p>
      </fieldset>
      {q && <Field label={`${q.label} — 지금 전체 수 (${q.unit})`} hint={`${first ? `${monthName(writtenIn(item!))}까지` : "지금 적힌 수는"} ${n(q.after)}${q.unit}입니다. 더한 수가 아니라 전체 수를 적습니다. 그대로면 비워 둡니다.`}><NumberInput className="w-48" value={v.after} onValueChange={(after) => set({ after })} /></Field>}
      <div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="근거 이름"><Input value={v.label} placeholder="무엇이 확인되는지" onChange={(e) => set({ label: e.target.value })} /></Field>
          <Field label="근거 주소 (있으면)"><Input value={v.url} placeholder="https://" onChange={(e) => set({ url: e.target.value })} /></Field>
        </div>
        <p className="mt-1.5 text-[13px] leading-relaxed text-nd-fg-3">{PROOF_TIP}</p>
      </div>
    </div>
  );
}
