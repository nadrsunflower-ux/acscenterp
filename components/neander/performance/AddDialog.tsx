"use client";

// ============================================================
//  성과 추가 — 말하듯 적으면 기록 AI 가 칸을 채우고, 사람이 고쳐서 올린다
// ------------------------------------------------------------
//  이미 있는 성과와 같은 일이면 새로 만들지 않고 그 성과에 덧붙이도록 먼저 묻는다.
//  기록 AI 는 점수를 보지도 매기지도 않는다. 본인 PC 의 심사기가 부르므로, 꺼져 있으면 적은 글로 칸을 직접 채운다.
//  적던 글과 칸은 이 탭에 남겨 두므로, 닫거나 새로 고쳐도 다시 열면 이어서 적는다.
// ============================================================
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, FileText, PenLine, X } from "lucide-react";
import { Button, Dialog, Disclosure, InlineNotice, LoadingState, SegmentedControl, Textarea, useToast } from "@/components/neander/ui";
import { fitJosa } from "@/lib/neander/performance/blind";
import { canonical } from "@/lib/neander/performance/chain";
import { appendItem, draftItems, saveItem } from "@/lib/neander/performance/client";
import { RECORDER } from "@/lib/neander/performance/panel";
import { ableOf, haltText, isOn } from "@/lib/neander/performance/pcs";
import type { Draft } from "@/lib/neander/performance/server/record";
import { LONGEST, tooLong } from "@/lib/neander/performance/tidy";
import { isIn, isMine } from "@/lib/neander/performance/todo";
import { BooksNote, useBooks } from "./Books";
import { usePerf, type AddInit } from "./ctx";
import { SAY } from "./JudgePcs";
import { ItemForm, blankForm, formOfProject, linkRow, problemOf, type FormValue } from "./ItemForm";
import { MoreFields, moreInput, moreProblem, type More } from "./MoreFields";
import { KEEP, Why, Working, monthName, shutWhy, useAsk, won } from "./parts";
import { useGuard } from "./place";

interface Card {
  key: number;
  form: FormValue;
  ask?: string;
  attach?: { id: string; title: string };
  /** 덧붙일 때 적는 칸 */
  more: More;
  /** 덧붙이기로 둘까, 새 성과로 만들까 */
  mode: "attach" | "new";
  /** 올리지 못한 까닭 */
  bad?: string;
}
let serial = 0;
const cardOf = (form: FormValue, extra: Partial<Card> = {}): Card => {
  const e = form.evidence[0];
  return { key: ++serial, form, mode: "new", more: { text: form.summary, who: form.people.map((p) => p.id), after: form.qty[0]?.after ? String(form.qty[0].after) : "", url: e?.url ?? "", label: e?.label ?? "" }, ...extra };
};
const fromDraft = (d: Draft): Card => {
  const { attachId, attachTitle, helps, ask, ...input } = d;
  const links = helps.map((h) => linkRow({ to: h.to, toText: h.to ? undefined : h.toText, via: h.via, how: h.how }));
  return cardOf({ ...input, links }, { ask, attach: attachId ? { id: attachId, title: attachTitle ?? "" } : undefined, mode: attachId ? "attach" : "new" });
};
/** 고쳤는지 견줄 때 쓰는 모양 */
const shapeOf = (cards: Card[] | null) => canonical((cards ?? []).map(({ form, more, mode }) => ({ form, more, mode })));

// ---- 적다 만 것 ----------------------------------------------------
interface Kept { text: string; cards: Card[] | null; skipped: string[] }
const recall = (slot: string): Kept | null => {
  try {
    const v = JSON.parse(sessionStorage.getItem(slot) ?? "null") as Kept | null;
    return v && { ...v, cards: v.cards?.map((c) => ({ ...c, key: ++serial })) ?? null };
  } catch {
    return null;
  }
};
const keep = (slot: string, v: Kept | null) => {
  try {
    if (v) sessionStorage.setItem(slot, JSON.stringify(v));
    else sessionStorage.removeItem(slot);
  } catch {
    // 저장할 수 없는 창에서는 닫으면 사라진다
  }
};

export function AddDialog({ init, onClose }: { init: AddInit; onClose: () => void }) {
  const { data, me, run, itemOf, closed } = usePerf();
  const toast = useToast();
  const confirm = useAsk();
  // 장부의 계약을 골라 연 창은 그 계약만 다룬다 — 적다 만 글을 되살리지도, 덮어쓰지도 않는다
  const own = !!(init.projectId || init.text);
  const slot = `performance.add.${data.month}.${me.id}`;
  const [kept, setKept] = useState(() => (own ? null : recall(slot)));
  const [text, setText] = useState(init.text ?? kept?.text ?? "");
  // 덧붙이려던 성과가 그 사이 없어졌으면 새 성과로 돌린다
  const [cards, setCards] = useState<Card[] | null>(() => kept?.cards?.map((c) => (c.attach && !itemOf(c.attach.id) ? { ...c, attach: undefined, mode: "new" as const } : c)) ?? null);
  const [skipped, setSkipped] = useState<string[]>(kept?.skipped ?? []);
  const [busy, setBusy] = useState<"draft" | "save" | null>(null);
  /** 정리하지 못한 까닭 */
  const [stuck, setStuck] = useState<string | null>(null);
  const books = useBooks(data.month);
  const base = useRef("");
  const edited = !!cards && shapeOf(cards) !== base.current;
  /** 장부에서 저절로 채운 것이 아니라, 적은 글을 정리하거나 옮겨 만든 칸인가 */
  const [made, setMade] = useState(false);
  /** 「글로 돌아갈까요」 를 묻는 중 — 그 물음을 닫은 Esc 가 이 창까지 닫지 않게 */
  const [asking, setAsking] = useState(false);
  /** 장부에서 저절로 채우는 것은 한 번뿐 — 그 사이에 다른 칸을 채웠으면 덮어쓰지 않는다 */
  const filled = useRef(false);
  const start = (next: Card[], byText = false) => {
    filled.current = true;
    base.current = shapeOf(next);
    setStuck(null);
    setMade(byText);
    setCards(next);
  };
  // 이 탭에 남겨 두지 않는 창은, 적은 글이 있거나 정리한 칸이 있으면 닫기 전에 묻는다
  const close = useGuard(own && (edited || (!!cards && made) || text.trim() !== (init.text ?? "").trim()), onClose, busy === "save" || asking);
  const shut = shutWhy(closed);
  /** 글을 정리해 줄 내 PC 가 켜져 있나 */
  const helper = ableOf(data.pcs, RECORDER.tool, me.id).length > 0;
  const mine = data.pcs.filter((p) => p.who === me.id && p.judge);
  const noHelp = helper ? "" : mine.some(isOn) ? `지금은 글을 성과별로 나눠 드리지 못합니다(${haltText(mine, RECORDER.tool)}).` : `내 PC${mine.length ? "를 켜 두면" : "로 심사도 돕게 연결해 두면"}, 여기에 적은 글도 성과별로 나눠 칸까지 채워 드립니다.`;
  const linked = data.pcs.some((p) => p.who === me.id && p.linked && p.used);
  const long = tooLong("한 일", text, LONGEST.draft);

  useEffect(() => {
    if (!own) keep(slot, text.trim() || cards ? { text, cards, skipped } : null);
  }, [own, slot, text, cards, skipped]);
  const { found } = books;
  const wanted = init.projectId && found ? found.find((x) => x.projectId === init.projectId) : undefined;
  useEffect(() => {
    if (!wanted || filled.current) return;
    start([cardOf(formOfProject(wanted, me.id))]);
  }, [wanted, me.id]);

  /** 이름이 없는 성과에는 본인이 한 일만 덧붙인다 — 다른 사람이 한 일을 적은 것이면 새 성과로 두고 먼저 묻는다 */
  const fit = (c: Card): Card => {
    const there = c.attach && itemOf(c.attach.id);
    if (!there || isMine(there, me.id)) return c;
    return isIn(c.form, me.id) ? { ...c, more: { ...c.more, who: [me.id] } } : { ...c, mode: "new" };
  };
  const draft = async () => {
    setBusy("draft");
    setStuck(null);
    try {
      const r = await draftItems(data.month, text);
      setSkipped(r.skipped);
      if (r.drafts.length) start(r.drafts.map(fromDraft).map(fit), true);
      else setStuck("성과로 정리할 내용을 찾지 못했습니다. 무엇을 했는지 조금 더 적거나, 적은 글로 칸을 직접 채워 주세요.");
    } catch (e) {
      setStuck(e instanceof Error ? e.message : "정리하지 못했습니다.");
    } finally {
      setBusy(null);
    }
  };
  /** 기록 AI 없이 — 적어 둔 글은 내용 칸에 그대로 옮긴다. 너무 길면 칸 아래에서 줄여 달라고 한다 */
  const byHand = () => {
    setSkipped([]);
    start([cardOf({ ...blankForm(me.id), summary: text.trim() })], !!text.trim());
  };
  const back = async () => {
    if (edited) {
      setAsking(true);
      const ok = await confirm({ title: "고친 칸을 버리고 글로 돌아갈까요?", message: text.trim() ? "처음에 적은 글은 그대로 남아 있습니다." : "채우던 칸은 사라집니다.", confirmLabel: "글로 돌아가기", cancelLabel: "계속 고치기", tone: "danger" });
      window.setTimeout(() => setAsking(false), 0);
      if (!ok) return;
    }
    setCards(null);
  };
  const clear = () => {
    setKept(null);
    setText("");
    setCards(null);
    setSkipped([]);
  };
  const put = (key: number, patch: Partial<Card>) => setCards((c) => c && c.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  const drop = (key: number) => setCards((c) => (c && c.length > 1 ? c.filter((x) => x.key !== key) : null));
  const problems = (cards ?? []).map((c) => (c.mode === "attach" ? moreProblem(c.more, c.attach && itemOf(c.attach.id)) : problemOf(c.form)));
  const bad = problems.findIndex((p) => !!p);

  const save = async () => {
    if (!cards) return;
    setBusy("save");
    const left: Card[] = [];
    await run(async () => {
      for (const c of cards) {
        try {
          const { links, ...input } = c.form;
          if (c.mode === "attach" && c.attach) await appendItem(data.month, c.attach.id, moreInput(c.more));
          else await saveItem(data.month, input, { links });
        } catch (e) {
          left.push({ ...c, bad: e instanceof Error ? e.message : "저장하지 못했습니다." });
        }
      }
    });
    setBusy(null);
    const done = cards.length - left.length;
    if (done) toast.success(`${done}건을 올려 심사 줄에 세웠습니다.`);
    if (left.length) {
      toast.error(`${left.length}건은 올리지 못했습니다. 까닭을 칸 위에 적어 두었습니다.`);
      // 올린 것까지 담긴 글로 다시 정리하면 두 번 올라간다
      if (done) setText("");
      setKept(null);
      setCards(left);
    } else {
      if (!own) keep(slot, null);
      onClose();
    }
  };

  return (
    <Dialog
      open
      className={KEEP}
      onClose={close}
      closeOnOverlay={false}
      size="lg"
      title={cards ? "이렇게 올릴까요?" : `${monthName(data.month)}에 한 일 올리기`}
      description={cards ? "틀린 곳을 고치고 올리면 심사 줄에 섭니다." : helper ? "말하듯 적으면 성과별로 나눠 칸을 채워 드립니다. 점수나 크기는 적지 않아도 됩니다." : "한 일을 적고 다음에서 칸을 채웁니다. 점수나 크기는 적지 않아도 됩니다."}
      footer={cards ? (
        <>
          {(shut || bad >= 0) && <Why>{shut ?? <>{cards.length > 1 && `${bad + 1}번째 — `}{problems[bad]}</>}</Why>}
          <Button variant="secondary" icon={ArrowLeft} disabled={!!busy} onClick={() => void back()}>{text.trim() ? "글로 돌아가기" : "다시 적기"}</Button>
          <Button loading={busy === "save"} disabled={!!shut || bad >= 0 || !!busy} onClick={() => void save()}>{cards.length}건 올리기</Button>
        </>
      ) : (
        <>
          {(shut || long) && <Why>{shut ?? `${long} 몇 번에 나눠 정리해 주세요.`}</Why>}
          <Button variant={helper ? "secondary" : "primary"} icon={PenLine} disabled={!!busy} onClick={byHand}>칸을 직접 채우기</Button>
          {helper && <Button loading={busy === "draft"} disabled={!!shut || !!long || text.trim().length < 5} onClick={() => void draft()}>정리하기</Button>}
        </>
      )}
    >
      {kept && <InlineNotice tone="neutral" className="mb-4" action={<Button size="sm" variant="secondary" disabled={!!busy} onClick={clear}>비우고 새로 적기</Button>}>앞서 적던 것을 이어서 엽니다.</InlineNotice>}
      {!cards ? (
        <div className="flex flex-col gap-5">
          {init.projectId && !wanted && (books.found
            ? <InlineNotice tone="info">그 계약은 이미 성과로 올라왔거나 장부에서 바뀌었습니다. 아래에 직접 적어 올릴 수 있습니다.</InlineNotice>
            : !books.bad && <LoadingState size="inline" label="장부에서 계약을 불러오는 중" />)}
          <Textarea aria-label="한 일" rows={9} data-autofocus value={text} onChange={(e) => setText(e.target.value)} disabled={busy === "draft"} className="text-[15px]"
            placeholder={"예: 이번 주에 ○○ 고객 부스를 설치하고 이틀 동안 현장을 봤어요. 제작은 △△가 했고 견적과 연락은 내가 했어요.\n문제은행에 1,000문항을 더 넣었고 지금은 모두 16만 1,000문항이에요."} />
          {busy === "draft" ? <Working>글을 읽고 성과별로 나누는 중입니다. 보통 30초쯤 걸립니다.</Working>
            : stuck ? <InlineNotice tone="warning" action={<Button size="sm" variant="secondary" onClick={byHand}>적은 글로 직접 채우기</Button>}>{stuck}</InlineNotice>
              : <p className="text-[13px] leading-relaxed text-nd-fg-3">함께 한 사람, 숫자(전에 있던 수와 지금 전체 수), 확인할 수 있는 주소를 같이 적으면 심사가 덜 되묻습니다. 이미 올린 일을 더 했으면 그 성과에 덧붙입니다. {noHelp}{linked && ` 여기에 적는 대신 클로드 코드에 「${SAY}」라고 해도 됩니다.`}</p>}
          {!!found?.length && (
            <div>
              <p className="mb-2 text-[14px] font-medium text-nd-fg">장부에는 있는데 아직 올리지 않은 계약 {found.length}건</p>
              <ul className="nd-scroll flex max-h-[220px] flex-col divide-y divide-nd-line overflow-y-auto rounded-nd-md border border-nd-border">
                {found.map((c) => (
                  <li key={c.projectId}>
                    <button type="button" disabled={!!busy} onClick={() => start([cardOf(formOfProject(c, me.id))])} className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-nd-sunken">
                      <FileText size={16} className="shrink-0 text-nd-fg-3" aria-hidden />
                      <span className="min-w-0 flex-1"><span className="block truncate text-[14px] text-nd-fg">{c.name}</span><span className="block text-[13px] text-nd-fg-3">{c.code} · {c.status}</span></span>
                      <span className="nd-num shrink-0 text-[13px] text-nd-fg-2">{won(c.supply)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <BooksNote books={books} month={data.month} />
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {skipped.length > 0 && <InlineNotice tone="neutral">성과에 넣지 않은 것: {skipped.join(" / ")}</InlineNotice>}
          {cards.map((c, i) => {
            const body = (
              <div className="flex flex-col gap-4">
                {c.bad && <InlineNotice tone="danger">올리지 못했습니다. {c.bad}</InlineNotice>}
                {c.ask && <InlineNotice tone="info">{c.ask}</InlineNotice>}
                {c.attach && (
                  <div>
                    <p className="mb-2 text-[14px] leading-relaxed text-nd-fg">이미 있는 「{c.attach.title}」{fitJosa(c.attach.title, "과")} 같은 일로 보입니다. 덧붙이면 한 성과로 이어서 재고, 새로 만들어도 묶음 이름이 같으면 합쳐서 잽니다.</p>
                    <SegmentedControl ariaLabel="올리는 방법" value={c.mode} onChange={(mode) => put(c.key, { mode })} options={[{ value: "attach", label: "그 성과에 덧붙이기" }, { value: "new", label: "새 성과로 올리기" }]} />
                  </div>
                )}
                {c.mode === "attach" && c.attach
                  ? <MoreFields item={itemOf(c.attach.id)} value={c.more} onChange={(more) => put(c.key, { more })} />
                  : <ItemForm value={c.form} onChange={(form) => put(c.key, { form })} />}
                {cards.length > 1 && <Button size="sm" variant="ghost" icon={X} className="self-end" onClick={() => drop(c.key)}>이 성과는 올리지 않기</Button>}
              </div>
            );
            return cards.length === 1 ? <div key={c.key}>{body}</div> : (
              <Disclosure key={c.key} title={c.form.title || `${i + 1}번째 성과`} description={c.bad ? "올리지 못함" : problems[i] ?? (c.mode === "attach" ? "있는 성과에 덧붙임" : undefined)} defaultOpen={i === 0 || !!c.bad}>{body}</Disclosure>
            );
          })}
        </div>
      )}
    </Dialog>
  );
}
