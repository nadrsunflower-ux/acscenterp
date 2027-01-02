"use client";

// ============================================================
//  성과 하나에 할 수 있는 일 — 덧붙이기 · 고치기 · 이의 · 잇기 · 조정 · 빼기 (확인은 ItemPeople)
// ------------------------------------------------------------
//  창마다 적던 글이 있으면 닫기 전에 묻는다. 고치기는 창을 열 때 본 내용의 지문을 함께 보내,
//  그 사이 다른 사람이 바꾼 것을 모르고 덮어쓰지 않게 한다. 열어 둔 사이에 달이 확정되거나 성과가
//  빠져도 창은 남기고 저장만 막는다. 적던 글이 말없이 사라지지 않게.
// ============================================================
import { useRef, useState } from "react";
import { Link2, MessageSquareWarning, Pencil, Plus, Scale, Trash2 } from "lucide-react";
import { Button, Dialog, Field, Input, NumberInput, Select, Textarea } from "@/components/neander/ui";
import { canonical } from "@/lib/neander/performance/chain";
import { appendItem, objectItem, proposeRuling, saveItem, saveLink, voidItem, type LinkInput } from "@/lib/neander/performance/client";
import { bodyPrint, onlyProofs } from "@/lib/neander/performance/content";
import { OBJECTION_LABEL, type ObjectionKind } from "@/lib/neander/performance/model";
import { BIZ_LABEL, LINK_SHARE, RULING_MAX, TYPE_RULE } from "@/lib/neander/performance/rules";
import type { ItemView } from "@/lib/neander/performance/server/service";
import { LONGEST, tooLong } from "@/lib/neander/performance/tidy";
import { isIn, isMine } from "@/lib/neander/performance/todo";
import { usePerf, writtenIn } from "./ctx";
import { ItemForm, LinkFields, formOf, linkProblem, problemOf, type FormValue } from "./ItemForm";
import { MoreFields, moreInput, moreProblem, type More } from "./MoreFields";
import { Note, WIN, Why, monthName, num, pct, shutWhy, won } from "./parts";
import { useGuard } from "./place";

type Open = "append" | "edit" | "object" | "link" | "rule" | "void" | null;

export function ItemActions({ item }: { item: ItemView }) {
  const { data, me, closed, goMonth, isOpen } = usePerf();
  const [open, setOpen] = useState<Open>(null);
  // 앞 달에 적은 내용은 앞 달 화면에서 확인하고 고친다. 이 달에 한 일은 덧붙인다
  const at = writtenIn(item);
  const here = at === data.month;
  const counted = here || !!item.months[data.month];
  const mine = isMine(item, me.id);
  const others = item.people.filter((p) => p.id !== me.id);
  const canVoid = mine && isOpen(item.month) && (!others.length || (item.createdBy === me.id && others.every((p) => !item.confirms[p.id] && !item.vouched?.[p.id] && !p.joined)));
  const close = () => setOpen(null);
  return (
    <>
      {!closed && !item.void && (
        <div className="flex flex-wrap items-center gap-2">
          {!here && (
            <p className="mb-1 basis-full text-[16px] leading-relaxed text-nd-fg-2">
              내용과 몫은 {monthName(at)}에 적은 그대로입니다. {monthName(data.month)}에 한 일은 덧붙여 주세요.{!mine && " 이름이 없는 사람도 덧붙이면 함께 한 사람으로 들어갑니다."}{" "}
              {isOpen(at) ? <button type="button" className="text-nd-accent-strong hover:underline" onClick={() => goMonth(at)}>{monthName(at)} 내용은 {monthName(at)} 화면에서 고칩니다</button> : `확정한 ${monthName(at)} 내용은 고칠 수 없습니다.`}
            </p>
          )}
          {(mine || !here) && <Button variant="secondary" icon={Plus} onClick={() => setOpen("append")}>덧붙이기</Button>}
          {mine && here && <Button variant="secondary" icon={Pencil} onClick={() => setOpen("edit")}>고치기</Button>}
          {counted && <Button variant="secondary" icon={MessageSquareWarning} onClick={() => setOpen("object")}>이의 남기기</Button>}
          {mine && <Button variant="ghost" icon={Link2} onClick={() => setOpen("link")}>잇기</Button>}
          {counted && <Button variant="ghost" icon={Scale} onClick={() => setOpen("rule")}>조정안</Button>}
          {canVoid && <Button variant="ghost" icon={Trash2} onClick={() => setOpen("void")}>빼기</Button>}
        </div>
      )}
      {open === "append" && <AppendDialog item={item} onClose={close} />}
      {open === "edit" && <EditDialog item={item} onClose={close} />}
      {open === "object" && <ObjectDialog item={item} onClose={close} />}
      {open === "link" && <LinkDialog item={item} onClose={close} />}
      {open === "rule" && <RuleDialog item={item} onClose={close} />}
      {open === "void" && <VoidDialog item={item} onClose={close} />}
    </>
  );
}
interface P { item: ItemView; onClose: () => void }

/** 저장 단추 — 성공하면 닫는다. dirty 면 닫기 전에 한 번 묻는다. shut 은 열어 둔 사이에 저장할 수 없게 된 까닭 */
function useSave({ item, onClose }: P, dirty: boolean) {
  const { run, closed } = usePerf();
  const [busy, setBusy] = useState(false);
  const close = useGuard(dirty, onClose, busy);
  const save = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    const r = await run(async () => { await fn(); return true; }, done);
    setBusy(false);
    if (r) onClose();
  };
  return { busy, save, close, shut: shutWhy(closed, item) };
}
/** why 는 아직 저장할 수 없는 까닭 */
const Foot = ({ busy, shut, why, disabled, label, onSave, onClose, danger }: { busy: boolean; shut: string | null; why?: string | null | false; disabled?: boolean; label: string; onSave: () => void; onClose: () => void; danger?: boolean }) => (
  <>
    {(shut || why) && <Why>{shut || why}</Why>}
    <Button variant="secondary" onClick={onClose} disabled={busy}>{shut ? "닫기" : "취소"}</Button>
    <Button variant={danger ? "danger" : "primary"} loading={busy} disabled={disabled || !!shut || !!why} onClick={onSave}>{label}</Button>
  </>
);

function AppendDialog({ item, onClose }: P) {
  const { data, me } = usePerf();
  const [v, setV] = useState<More>(() => ({ text: "", who: isIn(item, me.id) || !isMine(item, me.id) ? [me.id] : item.people.map((p) => p.id), after: "", url: "", label: "" }));
  const { busy, save, close, shut } = useSave({ item, onClose }, !!(v.text + v.after + v.url + v.label).trim());
  const problem = moreProblem(v, item);
  return (
    <Dialog open text="large" className={WIN} onClose={close} closeOnOverlay={false} title="이 성과에 덧붙이기"
      description={writtenIn(item) === data.month ? "새 성과를 만들지 않고 여기에 쌓습니다. 심사는 쌓인 전체를 다시 봅니다." : `앞 달까지 센 것은 그대로 두고, ${monthName(data.month)}에 더한 만큼만 새로 셉니다.`}
      footer={<Foot busy={busy} shut={shut} why={v.text.trim().length >= 5 && problem} label="덧붙이고 심사받기" disabled={!!problem} onClose={close} onSave={() => void save(() => appendItem(data.month, item.id, moreInput(v)), "덧붙이고 심사 줄에 세웠습니다.")} />}>
      <MoreFields item={item} value={v} onChange={setV} />
    </Dialog>
  );
}

type Say = (v: FormValue, nameOf: (id: string) => string) => string;
/** 고치는 칸 — 함께 바뀌는 것끼리 묶고, 그 내용을 한 줄로 말하는 법 */
const PARTS: { label: string; keys: (keyof FormValue)[]; say: Say }[] = [
  { label: "제목", keys: ["title"], say: (v) => v.title },
  { label: "내용", keys: ["summary"], say: (v) => v.summary },
  { label: "사업", keys: ["biz"], say: (v) => BIZ_LABEL[v.biz] },
  { label: "유형", keys: ["type"], say: (v) => TYPE_RULE[v.type].label },
  { label: "묶음 이름", keys: ["root", "rootLabel"], say: (v) => v.rootLabel },
  { label: "날짜", keys: ["start", "end"], say: (v) => [v.start, v.end].filter(Boolean).join(" ~ ") },
  { label: "함께 한 사람과 몫", keys: ["people", "other", "otherWho"], say: (v, nameOf) => [...v.people.map((p) => `${nameOf(p.id)} ${p.claim}% (${p.did})`), ...(v.other ? [`네 사람 밖 ${v.other}%`] : [])].join(" · ") },
  { label: "수량", keys: ["qty"], say: (v) => v.qty.map((q) => `${q.label} ${q.before.toLocaleString("ko-KR")} → ${q.after.toLocaleString("ko-KR")}${q.unit}`).join(" · ") },
  { label: "금액", keys: ["money"], say: (v) => [v.money?.amount ? won(v.money.amount) : "", v.money?.note ?? ""].filter(Boolean).join(" · ") },
  { label: "전부터 있던 것", keys: ["baseline"], say: (v) => v.baseline ?? "" },
  { label: "근거", keys: ["evidence"], say: (v) => v.evidence.map((e) => e.label || e.url).join(" · ") },
];
const same = (a: FormValue, b: FormValue, keys: (keyof FormValue)[]) => keys.every((k) => canonical(a[k]) === canonical(b[k]));

function EditDialog({ item, onClose }: P) {
  const { data, me, execOf } = usePerf();
  const [v, setV] = useState(() => formOf(item));
  /** 창을 열 때(또는 바뀐 것을 보고 이어서 고칠 때) 본 내용 */
  const [seen, setSeen] = useState(() => ({ print: bodyPrint(item), form: formOf(item) }));
  const first = useRef(v);
  const { busy, save, close, shut } = useSave({ item, onClose }, canonical(v) !== canonical(first.current));
  const now = formOf(item);
  const moved = bodyPrint(item) === seen.print ? [] : PARTS.filter((p) => !same(seen.form, now, p.keys));
  const both = moved.filter((p) => !same(seen.form, v, p.keys));
  /** 내가 손대지 않은 칸은 새 내용을 받고, 둘 다 고친 칸은 내가 적은 것을 둔다 */
  const take = () => {
    setV(Object.assign({}, v, ...moved.filter((p) => !both.includes(p)).flatMap((p) => p.keys.map((k) => ({ [k]: now[k] })))) as FormValue);
    setSeen({ print: bodyPrint(item), form: now });
  };
  const problem = moved.length ? "그 사이 바뀐 내용을 먼저 보아 주세요." : problemOf(v);
  // 근거를 더하기만 하면 확인이 남고, 있던 근거를 고치거나 지워도 비워진다 — 서버와 같은 자로 잰다
  const kept = canonical(v) !== canonical(seen.form) && onlyProofs({ ...seen.form, confirms: {} }, { ...v, confirms: {} });
  const told = item.people.some((p) => p.id !== me.id && item.confirms[p.id]);
  return (
    <Dialog open text="large" className={WIN} onClose={close} closeOnOverlay={false} size="lg" title="성과 고치기"
      description={!told ? "고친 내용은 앞뒤가 모두 기록에 남습니다." : kept ? "근거만 더했으므로 다른 사람이 한 확인은 그대로 남습니다." : "근거를 더하는 것 말고 무엇이든 고치면, 다른 사람이 한 확인은 지워지고 다시 물어봅니다."}
      footer={<Foot busy={busy} shut={shut} why={problem} label="저장하고 다시 심사" onClose={close} onSave={() => { const { links: _, ...input } = v; void save(() => saveItem(data.month, input, { id: item.id, seen: seen.print }), "고치고 심사 줄에 세웠습니다."); }} />}>
      {moved.length > 0 && (
        <Note tone="warning" className="mb-5" action={<Button size="sm" variant="secondary" onClick={take}>보았습니다. 이어서 고치기</Button>}>
          <b className="font-semibold">고치는 사이에 다른 사람이 이 성과를 바꿨습니다.</b>
          <span className="mt-1 flex flex-col gap-1 text-[15px]">
            {moved.map((p) => <span key={p.label}>{p.label} — {(p.say(now, (id) => execOf(id)?.name ?? "?") || "비움").slice(0, 200)}</span>)}
            <span>{both.length ? `「${both.map((p) => p.label).join(" · ")}」 칸은 둘 다 고쳤습니다. 이어서 고치면 이 창에 적은 것으로 저장됩니다. 나머지 칸은 새 내용을 받습니다.` : "이어서 고치면 새 내용을 받고, 이 창에서 고친 칸은 그대로 둡니다."}</span>
          </span>
        </Note>
      )}
      <ItemForm value={v} onChange={setV} withLinks={false} bound={!!item.bound} />
    </Dialog>
  );
}

function ObjectDialog({ item, onClose }: P) {
  const { data } = usePerf();
  const [kind, setKind] = useState<ObjectionKind>("share");
  const [text, setText] = useState("");
  const { busy, save, close, shut } = useSave({ item, onClose }, !!text.trim());
  return (
    <Dialog open text="large" className={WIN} onClose={close} closeOnOverlay={false} title="이의 남기기" description="심사 셋이 이 말까지 읽고 다시 매깁니다. 심사에는 이름을 알려 주지 않고, 이 성과에 적힌 사람이 남겼는지 아닌지만 알려 줍니다. 네 사람에게는 누가 남겼는지 보입니다."
      footer={<Foot busy={busy} shut={shut} why={tooLong("사실", text, LONGEST.objection)} label="남기고 다시 심사" disabled={text.trim().length < 10} onClose={close} onSave={() => void save(() => objectItem(data.month, item.id, kind, text), "이의를 남기고 심사 줄에 세웠습니다.")} />}>
      <div className="flex flex-col gap-4">
        <Field label="무엇이 다른가요"><Select value={kind} onChange={(e) => setKind(e.target.value as ObjectionKind)}>{(Object.keys(OBJECTION_LABEL) as ObjectionKind[]).map((k) => <option key={k} value={k}>{OBJECTION_LABEL[k]}</option>)}</Select></Field>
        <Field label="사실" required hint="사람에 대한 말이 아니라 날짜 · 숫자 · 한 일로 10자 이상 적어 주세요."><Textarea rows={5} data-autofocus value={text} onChange={(e) => setText(e.target.value)} /></Field>
      </div>
    </Dialog>
  );
}

function LinkDialog({ item, onClose }: P) {
  const { data } = usePerf();
  const [l, setL] = useState<LinkInput>({ how: "" });
  const { busy, save, close, shut } = useSave({ item, onClose }, Object.values(l).some((x) => !!x?.trim()));
  const problem = linkProblem(l);
  return (
    <Dialog open text="large" className={WIN} onClose={close} closeOnOverlay={false} title="이 일이 도운 성과 잇기" description={`얼마나 도왔는지는 심사 셋이 0~3으로 매깁니다. 도왔다고 보면 그 성과 점수의 ${pct(LINK_SHARE[1], 0)} ~ ${pct(LINK_SHARE[3], 0)}가 이 일로 옮겨 옵니다.`}
      footer={<Foot busy={busy} shut={shut} why={!!l.how.trim() && (!!l.to || !!l.toText?.trim()) && problem} label="잇기" disabled={!!problem} onClose={close} onSave={() => void save(() => saveLink(data.month, item.id, l), "이었습니다.")} />}>
      <LinkFields value={l} onChange={setL} not={item.id} />
    </Dialog>
  );
}

function RuleDialog({ item, onClose }: P) {
  const { data, me } = usePerf();
  const [factor, setFactor] = useState("1.2");
  const [reason, setReason] = useState("");
  const { busy, save, close, shut } = useSave({ item, onClose }, !!reason.trim());
  // 이미 걸린 조정은 새 배수로 바뀌는 것이라, 조정하기 전 점수에 곱해 본다
  const s = data.settlement.items[item.id];
  const base = s ? s.merged * (1 - s.cut) : 0;
  const old = (item.rulings ?? []).find((r) => r.month === data.month && r.by === me.id && !data.execs.every((e) => r.approvals[e.id]));
  const f = Number(factor);
  const good = factor !== "" && f >= 0 && f <= RULING_MAX;
  return (
    <Dialog open text="large" className={WIN} onClose={close} closeOnOverlay={false} title="조정안 내기" description="AI가 놓친 사정이 있을 때 씁니다. 네 사람이 모두 찬성해야 점수에 들어가고, 한 사람이라도 찬성하지 않으면 심사 점수가 그대로 갑니다. 0배로 정하면 이 달에는 이 성과를 세지 않습니다. 앞 달에 센 점수는 그대로입니다."
      footer={<Foot busy={busy} shut={shut} why={tooLong("까닭", reason, LONGEST.reason)} label={old ? "앞서 낸 안을 바꾸기" : "조정안 올리기"} disabled={!good || reason.trim().length < 10} onClose={close} onSave={() => void save(() => proposeRuling(data.month, item.id, f, reason), "조정안을 올렸습니다. 네 사람의 찬성을 기다립니다.")} />}>
      <div className="flex flex-col gap-4">
        {old && <Note tone="info">앞서 낸 ×{old.factor} 안이 아직 정해지지 않았습니다. 새로 올리면 그 안은 사라지고 이것으로 바뀝니다. 한 사람이 한 달에 하나씩만 내놓을 수 있습니다.</Note>}
        <Field label={`점수에 곱할 배수 (0~${RULING_MAX})`} hint={!good ? `0에서 ${RULING_MAX} 사이로 적어 주세요.` : s ? `조정하기 전 ${num(base)}점이 ${num(base * f)}점쯤 됩니다.` : "아직 점수가 없습니다. 심사가 끝나면 그 점수에 곱합니다."}><NumberInput decimal className="w-32" value={factor} onValueChange={setFactor} /></Field>
        <Field label="까닭" required hint="10자 이상 적어 주세요."><Textarea rows={4} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      </div>
    </Dialog>
  );
}

function VoidDialog({ item, onClose }: P) {
  const { data } = usePerf();
  const [reason, setReason] = useState("");
  const { busy, save, close, shut } = useSave({ item, onClose }, !!reason.trim());
  const born = monthName(item.month);
  return (
    <Dialog open text="large" className={WIN} onClose={close} title="이 성과를 뺄까요?" description="지워지지 않고 「뺀 성과」에 까닭과 함께 남습니다. 점수와 금액에서는 빠집니다."
      footer={<Foot busy={busy} shut={shut} why={tooLong("까닭", reason, LONGEST.memo)} danger label="빼기" disabled={reason.trim().length < 2} onClose={close} onSave={() => void save(() => voidItem(data.month, item.id, reason), "성과를 뺐습니다.")} />}>
      {item.month < data.month && <Note tone="warning" className="mb-4">{born}에 처음 올린 성과라, 빼면 {born}에 센 점수와 금액도 함께 빠집니다.{writtenIn(item) === data.month && ` ${monthName(data.month)}에 적은 것만 바로잡으려면, 사람 · 몫 · 수량 · 근거는 「고치기」에서 고치고 덧붙인 글은 바른 내용을 한 번 더 덧붙이세요.`}</Note>}
      <Field label="까닭" required><Input data-autofocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="예: 다른 성과와 같은 일" /></Field>
    </Dialog>
  );
}
