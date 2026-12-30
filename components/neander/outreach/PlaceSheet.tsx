"use client";

// ============================================================
//  받는 곳 상세 — 후보면 전부 고치고, 발주처면 보기만(고치기는 발주처 화면에서)
//  메일 주소마다 판정과 이유, 수신 동의 · 거부 기록을 보여 준다
// ============================================================
import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRightLeft, Building2, ExternalLink, Merge, Plus, Trash2, X } from "lucide-react";
import { Button, EmptyState, Field, Icon, IconButton, InlineNotice, Input, NumberInput, Select, Sheet, Textarea, buttonClass, useConfirm, useToast } from "@/components/neander/ui";
import { ClientPickerDialog, KindBadge, forgetClientOptions } from "@/components/neander/clients/parts";
import { useAppData } from "@/components/neander/app-data";
import { CLIENT_KINDS, CLIENT_KIND_LABEL, type ClientKind } from "@/lib/neander/clients/model";
import { CONSENT_KIND_LABEL, placeKey, urlIn, wasSent, type TargetInput, type TargetJob } from "@/lib/neander/outreach/model";
import type { PlaceRow } from "@/lib/neander/outreach/server/service";
import { OutreachError, deleteTarget, promoteTarget, saveTarget } from "@/lib/neander/outreach/client";
import { Legal, Section, VerdictBadge, dayText, personOf, useAutosave, useOutreach } from "./parts";
import { SendLine } from "./SendLine";

export function PlaceSheet({ place, onClose, onAddTo }: { place: PlaceRow | undefined; onClose: () => void; onAddTo: (key: string) => void }) {
  return (
    <Sheet open={!!place} onClose={onClose} side="right" width={820} title={place?.name ?? ""} ariaLabel="받는 곳 상세">
      {place && <Body key={place.key} place={place} onClose={onClose} onAddTo={onAddTo} />}
    </Sheet>
  );
}

function Body({ place, onClose, onAddTo }: { place: PlaceRow; onClose: () => void; onAddTo: (key: string) => void }) {
  const o = useOutreach();
  const { members } = useAppData();
  const confirm = useConfirm();
  const toast = useToast();
  const [picking, setPicking] = useState(false);
  const sends = o.data.sends.filter((s) => placeKey(s) === place.key).sort((a, b) => a.campaignId.localeCompare(b.campaignId) || a.step - b.step);
  const addresses = new Set(place.emails.map((e) => e.address));
  const history = o.data.consents.filter((c) => addresses.has(c.address));
  const replied = sends.some((s) => s.repliedDate);

  const moved = (clientId: string) => {
    forgetClientOptions();
    o.openPlace(`c:${clientId}`);
  };
  const promote = async () => {
    try {
      const { clientId } = await promoteTarget(place.targetId!);
      await o.reload();
      toast.success("발주처로 옮기고 기록을 이어 붙였습니다.");
      moved(clientId);
    } catch (e) {
      const same = e instanceof OutreachError ? e.body.same : undefined;
      if (!same) return void toast.error(e instanceof Error ? e.message : "옮기지 못했습니다.");
      if (await confirm({ title: `「${same.name}」 발주처가 이미 있습니다`, message: "새로 만들지 않고 그 발주처에 합칩니다. 보낸 기록도 그쪽에 이어집니다.", confirmLabel: "합치기" })) {
        if (await o.run(() => promoteTarget(place.targetId!, same.id), "발주처에 합쳤습니다.")) moved(same.id);
      }
    }
  };

  return (
    <div data-nd-text="comfortable" className="flex flex-col gap-5 px-5 pb-10 pt-4">
      <div className="flex flex-wrap items-center gap-2">
        <KindBadge kind={place.kind} />
        {place.clientId ? (
          <Link href={`/neander/clients/${place.clientId}`} className={buttonClass("secondary", "sm")}><Icon icon={Building2} size={14} /> 발주처 화면에서 고치기</Link>
        ) : (
          <>
            <Button size="sm" icon={ArrowRightLeft} disabled={!replied} title={replied ? undefined : "답이 오거나 견적이 나간 뒤에 옮깁니다"} onClick={promote}>발주처로 옮기기</Button>
            <Button size="sm" variant="secondary" icon={Merge} onClick={() => setPicking(true)}>있는 발주처에 합치기</Button>
          </>
        )}
      </div>
      {!place.clientId && !replied && <p className="-mt-2 text-[13px] text-nd-fg-3">아직 거래가 없는 후보입니다. 기록의 상태가 답장이나 견적이 되면 발주처로 옮길 수 있습니다.</p>}
      {place.lead && <p className="-mt-2 text-[13px] text-nd-fg-3">발주처 화면의 「영업할 곳」에 있는 회사입니다. 거래가 시작되면 그 화면에서 발주처로 옮깁니다.</p>}

      {place.targetId && !place.clientId ? <TargetForm place={place} /> : <ClientFacts place={place} />}

      <Section title="메일 판정" hint="주소마다 봅니다">
        {place.emails.length === 0 ? <p className="text-[14px] text-nd-fg-2">적힌 메일 주소가 없습니다. 우편 · 대면 · 제휴 창구로 보내 주세요.</p> : (
          <ul className="flex flex-col gap-3">
            {place.emails.map((e) => (
              <li key={e.address} className="rounded-nd-md border border-nd-line p-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <VerdictBadge value={e.verdict} />
                  <span className="break-all text-[14px] font-medium">{e.address}</span>
                  {e.name && <span className="text-[13px] text-nd-fg-3">{e.name}</span>}
                </div>
                <p className="mt-2 text-[14px] leading-relaxed text-nd-fg-2">{e.verdict.reason}</p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {e.verdict.code !== "refused" && <Button size="sm" variant="secondary" onClick={() => o.openConsent({ address: e.address, kind: "consent" })}>동의 받음 기록</Button>}
                  {e.verdict.code === "consent" && <Button size="sm" variant="secondary" onClick={() => o.openConsent({ address: e.address, kind: "withdraw" })}>동의 철회 기록</Button>}
                  {e.verdict.code !== "refused" && <Button size="sm" variant="ghost" onClick={() => o.openConsent({ address: e.address, kind: "refuse" })}>수신거부 기록</Button>}
                  {e.verdict.projectId && ["need-end", "need-paid"].includes(e.verdict.code) && <Link href={`/neander/projects/${e.verdict.projectId}`} className={buttonClass("ghost", "sm")}>프로젝트 열기</Link>}
                </div>
              </li>
            ))}
          </ul>
        )}
        {history.length > 0 && (
          <div className="mt-4">
            <p className="mb-1.5 text-[13px] font-medium text-nd-fg-2">수신 동의 · 거부 기록 (지우거나 고치지 않고 쌓습니다)</p>
            <ul className="flex flex-col gap-1.5 text-[13px] text-nd-fg-2">
              {history.map((h) => (
                <li key={h.id}>
                  {h.date} · {CONSENT_KIND_LABEL[h.kind]} · {h.address}
                  {h.via && ` · ${h.via}`}{h.evidence && ` · 증거: ${h.evidence}`}
                  {h.kind === "trade-check" && ` · ${h.campaignId} · 직접 받은 연락처 ${h.directContact ? "맞음" : "아님"} · 같은 종류 상품 ${h.sameGoods ? "맞음" : "아님"}`}
                  {h.by && ` · ${personOf(h.by, members)}`}
                </li>
              ))}
            </ul>
          </div>
        )}
        <Legal className="mt-3" />
      </Section>

      <Section title="넣은 캠페인과 기록" hint={`${sends.length}건`} action={<Button size="sm" icon={Plus} onClick={() => onAddTo(place.key)}>캠페인에 넣기</Button>}>
        {sends.length ? <ul className="divide-y divide-nd-line rounded-nd-md border border-nd-line [&>li]:px-3.5">{sends.map((s) => <SendLine key={s.id} send={s} show="campaign" />)}</ul> : <EmptyState compact title="아직 넣은 캠페인이 없습니다" />}
      </Section>

      {place.targetId && !place.clientId && !sends.some(wasSent) && (
        <div className="border-t border-nd-line pt-5">
          <Button variant="ghost" icon={Trash2} onClick={async () => {
            if (!(await confirm({ title: `「${place.name}」 후보를 지울까요?`, message: "캠페인에 넣어 둔 것도 함께 빠집니다.", confirmLabel: "지우기", tone: "danger" }))) return;
            if (await o.run(() => deleteTarget(place.targetId!), "후보를 지웠습니다.")) onClose();
          }}>후보 지우기</Button>
        </div>
      )}

      <ClientPickerDialog open={picking} onClose={() => setPicking(false)} title="어느 발주처에 합칠까요?" allowNone={false} suggestText={place.name} onPick={async (id) => {
        if (!id) return;
        await promoteTarget(place.targetId!, id);
        await o.reload();
        toast.success("발주처에 합치고 기록을 이어 붙였습니다.");
        moved(id);
      }} />
    </div>
  );
}

const jobLine = (j: TargetJob) => [j.event, j.when].filter(Boolean).join(" · ");

function ClientFacts({ place }: { place: PlaceRow }) {
  const { data } = useOutreach();
  const t = place.trade;
  return (
    <Section title="정보">
      <dl className="grid gap-x-4 gap-y-2 text-[14px] sm:grid-cols-[7rem_1fr] [&>dt]:text-nd-fg-3">
        <dt>담당자</dt><dd>{[place.contact, place.phone].filter(Boolean).join(" · ") || "—"}</dd>
        <dt>주소</dt><dd>{place.address || "비어 있음 (우편을 보내려면 발주처 화면에서 적어 주세요)"}</dd>
        {t && t.kind !== "none" && <><dt>최근 거래</dt><dd><Link className="hover:underline" href={`/neander/projects/${t.projectId}`}>{t.code} {t.name}</Link>{t.end && ` · ${dayText(t.end, data.today)} 끝남`}</dd></>}
        {place.jobs.length > 0 && <><dt>맡은 행사</dt><dd>{place.jobs.map((j, i) => <span key={i} className="block">{jobLine(j)}</span>)}</dd></>}
      </dl>
    </Section>
  );
}

function TargetForm({ place }: { place: PlaceRow }) {
  const o = useOutreach();
  const base = useMemo<TargetInput>(() => ({ name: place.name, kind: place.kind, jobs: place.jobs, fit: place.fit, rank: place.rank, contact: place.contact, email: place.email, phone: place.phone, address: place.address, formUrl: place.formUrl, note: place.note }), [place]);
  const { form, edit, state } = useAutosave<TargetInput>(base, async (patch) => {
    await saveTarget(place.targetId!, patch);
    await o.reload();
  });
  const text = (k: "contact" | "email" | "phone" | "address" | "formUrl" | "fit") => ({ value: form[k] ?? "", onChange: (e: { target: { value: string } }) => edit(k, e.target.value) });
  const setJob = (i: number, p: Partial<TargetJob>) => edit("jobs", form.jobs.map((j, x) => (x === i ? { ...j, ...p } : j)));
  const open = urlIn(form.formUrl);
  return (
    <Section title="정보" hint="고치면 바로 저장합니다" action={state}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="회사명"><Input value={form.name} onChange={(e) => edit("name", e.target.value)} /></Field>
        <Field label="구분"><Select value={form.kind} onChange={(e) => edit("kind", e.target.value as ClientKind)}>{CLIENT_KINDS.map((k) => <option key={k} value={k}>{CLIENT_KIND_LABEL[k]}</option>)}</Select></Field>
        <Field label="담당자"><Input {...text("contact")} /></Field>
        <Field label="전화"><Input {...text("phone")} /></Field>
        <Field label="메일" hint="공개된 주소라도 동의 없이 광고를 보내면 안 됩니다. 판정을 확인하세요."><Input type="email" {...text("email")} /></Field>
        <Field label="제휴 창구 주소" hint={open ? undefined : "https:// 로 시작하는 주소"}><Input {...text("formUrl")} /></Field>
        <Field label="우편 주소" className="sm:col-span-2"><Input {...text("address")} /></Field>
        <Field label="맞는 상품 · 이유" className="sm:col-span-2"><Input {...text("fit")} /></Field>
        <Field label="메모" className="sm:col-span-2"><Textarea className="w-full" rows={2} value={form.note ?? ""} onChange={(e) => edit("note", e.target.value)} /></Field>
      </div>
      {open && <a href={open} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-[14px] text-nd-accent-strong hover:underline">제휴 창구 열기 <Icon icon={ExternalLink} size={14} /></a>}
      <div className="mt-4 flex flex-col gap-3">
        <p className="text-[13px] font-medium text-nd-fg-2">맡은 행사</p>
        {form.jobs.map((j, i) => (
          <div key={i} className="rounded-nd-md border border-nd-line p-3">
            <div className="flex flex-wrap items-center gap-2">
              <Input size="sm" className="min-w-[12rem] flex-1 basis-[14rem]" aria-label={`행사 ${i + 1} 이름`} placeholder="행사 이름" value={j.event} onChange={(e) => setJob(i, { event: e.target.value })} />
              <Input size="sm" className="w-[9rem]" aria-label={`행사 ${i + 1} 시기`} placeholder="시기" value={j.when ?? ""} onChange={(e) => setJob(i, { when: e.target.value })} />
              {o.data.financeAccess && <NumberInput size="sm" className="w-[10rem]" aria-label={`행사 ${i + 1} 추정 금액(원)`} placeholder="추정 금액(원)" value={j.budgetWon} onValueChange={(v) => setJob(i, { budgetWon: v ? Number(v) : undefined })} />}
              <IconButton icon={X} size="sm" label={`행사 ${i + 1} 빼기`} onClick={() => edit("jobs", form.jobs.filter((_, x) => x !== i))} />
            </div>
            {!!j.sources?.length && (
              <p className="mt-2 flex flex-wrap gap-x-3 text-[13px]">
                {j.sources.map((s, n) => { const u = urlIn(s); return u ? <a key={n} href={u} target="_blank" rel="noreferrer" className="text-nd-accent-strong hover:underline">출처 {n + 1}</a> : <span key={n} className="text-nd-fg-3">{s}</span>; })}
              </p>
            )}
          </div>
        ))}
        <Button size="sm" variant="secondary" icon={Plus} className="self-start" onClick={() => edit("jobs", [...form.jobs, { event: "" }])}>행사 더하기</Button>
      </div>
    </Section>
  );
}
