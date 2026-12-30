"use client";

// ============================================================
//  캠페인 상세 — 전부 고칠 수 있고 손을 멈추면 저장한다
// ============================================================
import { useMemo } from "react";
import { CopyPlus, Download, FileSpreadsheet, Plus, Trash2 } from "lucide-react";
import { Button, Checkbox, EmptyState, Field, InlineNotice, Input, Select, Sheet, Textarea, cn, useConfirm, useToast } from "@/components/neander/ui";
import { EQUIPMENT_KINDS, EQUIPMENT_LABEL, EQUIPMENT_OWNED } from "@/lib/neander/finance/equipment";
import {
  CAMPAIGN_FIELDS, CAMPAIGN_STATUSES, CAMPAIGN_STATUS_LABEL, METHODS, METHOD_LABEL, PRIORITIES, monthSpan, placeKey, postLink,
  type Campaign, type CampaignPatch, type CampaignStatus, type Priority,
} from "@/lib/neander/outreach/model";
import { pickResearch, type SeasonRow } from "@/lib/neander/outreach/research";
import { copyCampaigns, deleteCampaign, saveCampaign } from "@/lib/neander/outreach/client";
import { CopyButton, MemberSelect, Section, useAutosave, useOutreach } from "./parts";
import { SendLine } from "./SendLine";
import { downloadPostList, qrDataUrl } from "./post";

const TEXTS = [
  ["products", "제안 상품"], ["subject", "제목안"], ["message", "핵심 메시지"], ["showCases", "보여줄 사례"], ["startPrice", "시작 금액"], ["methodNote", "방법 설명"], ["evidence", "근거"],
] as const;

export function CampaignSheet({ campaign, onClose, onAddPlaces }: { campaign: Campaign | undefined; onClose: () => void; onAddPlaces: (id: string) => void }) {
  return (
    <Sheet open={!!campaign} onClose={onClose} side="right" width={820} title={campaign ? `${campaign.code} ${campaign.season}` : ""} ariaLabel="캠페인 상세">
      {campaign && <Body key={campaign.id} campaign={campaign} onClose={onClose} onAddPlaces={onAddPlaces} />}
    </Sheet>
  );
}

function Body({ campaign, onClose, onAddPlaces }: { campaign: Campaign; onClose: () => void; onAddPlaces: (id: string) => void }) {
  const o = useOutreach();
  const toast = useToast();
  const confirm = useConfirm();
  const { data } = o;
  const base = useMemo(() => Object.fromEntries(CAMPAIGN_FIELDS.map((k) => [k, campaign[k]])) as CampaignPatch, [campaign]);
  const { form, edit, state } = useAutosave<CampaignPatch>(base, async (patch) => {
    await saveCampaign(campaign.id, patch);
    o.patchCampaign(campaign.id, patch);
  });
  const sends = data.sends.filter((s) => s.campaignId === campaign.id).sort((a, b) => a.step - b.step || (o.placeOf(placeKey(a))?.name ?? "").localeCompare(o.placeOf(placeKey(b))?.name ?? "", "ko"));
  const season = pickResearch(data.research, "season", campaign.year) ?? pickResearch(data.research, "season", campaign.year - 1);
  const topics = form.topics ?? [];
  const months = monthSpan(`${campaign.year}-01`, `${campaign.year + 1}-06`);
  const toggle = <T extends string>(list: readonly T[] | undefined, v: T): T[] => (list?.includes(v) ? list.filter((x) => x !== v) : [...(list ?? []), v]);
  const post = sends.filter((s) => s.method === "post" && s.status === "planned");
  const nextCode = `${campaign.year + 1}-${String(campaign.no).padStart(2, "0")}`;

  return (
    <div data-nd-text="comfortable" className="flex flex-col gap-5 px-5 pb-10 pt-4">
      <div className="flex min-h-[1.5rem] flex-wrap items-center justify-between gap-2">
        <span className="text-[13px] text-nd-fg-3">고치면 바로 저장합니다</span>
        {state}
      </div>
      {campaign.copiedFrom && <InlineNotice tone="warning">{campaign.copiedFrom}에서 복사했습니다. 보내는 날과 행사 달만 옮겼고, 행사 시기 글자 · 제목안 · 사례 · 금액은 작년 그대로입니다.</InlineNotice>}

      <Section title="기본">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="캠페인 이름" className="sm:col-span-3"><Input value={form.season ?? ""} onChange={(e) => edit("season", e.target.value)} /></Field>
          <Field label="우선순위"><Select value={form.priority} onChange={(e) => edit("priority", e.target.value as Priority)}>{PRIORITIES.map((p) => <option key={p}>{p}</option>)}</Select></Field>
          <Field label="상태"><Select value={form.status} onChange={(e) => edit("status", e.target.value as CampaignStatus)}>{CAMPAIGN_STATUSES.map((s) => <option key={s} value={s}>{CAMPAIGN_STATUS_LABEL[s]}</option>)}</Select></Field>
          <Field label="담당자"><MemberSelect size="md" value={form.assigneeId} onChange={(id) => edit("assigneeId", id)} /></Field>
        </div>
      </Section>

      <Section title="시기">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="1차 보내는 날"><Input type="date" value={form.send1 ?? ""} onChange={(e) => edit("send1", e.target.value || undefined)} /></Field>
          <Field label="2차 보내는 날"><Input type="date" value={form.send2 ?? ""} onChange={(e) => edit("send2", e.target.value || undefined)} /></Field>
          <Field label="행사 시기 (글자)"><Input value={form.eventWhen ?? ""} onChange={(e) => edit("eventWhen", e.target.value)} /></Field>
        </div>
        <p className="mb-1.5 mt-4 text-[13px] font-medium text-nd-fg-2">행사 달 (눌러서 켜고 끕니다)</p>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="행사 달">
          {months.map((m) => {
            const on = !!form.eventMonths?.includes(m);
            return (
              <button key={m} type="button" aria-pressed={on} onClick={() => edit("eventMonths", toggle(form.eventMonths, m).sort())}
                className={cn("h-9 rounded-nd-md border px-2.5 text-[13px]", on ? "border-[#256abf] bg-[#cde2fb] font-semibold text-[#184f95]" : "border-nd-border text-nd-fg-2 hover:bg-nd-sunken")}>
                {m.slice(0, 4) !== String(campaign.year) && `${m.slice(0, 4)}년 `}{Number(m.slice(5))}월
              </button>
            );
          })}
        </div>
        <Equipment months={form.eventMonths ?? []} />
      </Section>

      <Section title="제안 내용">
        <div className="flex flex-col gap-3">
          <Field label="보낼 곳 (어떤 곳인가)"><Textarea className="w-full" rows={2} value={form.audience ?? ""} onChange={(e) => edit("audience", e.target.value)} /></Field>
          {TEXTS.map(([k, label]) => (
            <Field key={k} label={label}><Textarea className="w-full" rows={2} value={form[k] ?? ""} onChange={(e) => edit(k, e.target.value)} /></Field>
          ))}
          <div>
            <p className="mb-1.5 text-[13px] font-medium text-nd-fg-2">방법</p>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {METHODS.map((m) => <Checkbox key={m} label={METHOD_LABEL[m]} checked={!!form.methods?.includes(m)} onChange={() => edit("methods", toggle(form.methods, m))} />)}
            </div>
          </div>
          <Field label="연결한 연락 서식" hint="메일 초안을 만들 때 본문으로 씁니다. 제목은 위 제목안을 씁니다.">
            <Select value={form.templateId ?? ""} onChange={(e) => edit("templateId", e.target.value || undefined)}>
              <option value="">없음</option>
              {data.templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </Select>
          </Field>
        </div>
      </Section>

      <Section title="관련 주제의 검색 지수" hint={season ? `${season.surveyedAt} 조사 · 주제마다 평균 100` : undefined}>
        {season ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              {topics.map((t) => {
                const row = season.data.rows.find((r) => r.topic === t);
                return row ? <Spark key={t} row={row} eventMonths={form.eventMonths ?? []} onRemove={() => edit("topics", topics.filter((x) => x !== t))} /> : null;
              })}
            </div>
            <Select className="mt-3" aria-label="주제 더하기" value="" onChange={(e) => e.target.value && edit("topics", [...topics, e.target.value])}>
              <option value="">주제 더하기…</option>
              {season.data.rows.filter((r) => !topics.includes(r.topic)).map((r) => <option key={r.topic}>{r.topic}</option>)}
            </Select>
            <p className="mt-2 text-[13px] text-nd-fg-3">높이는 그 주제 안에서만 견줍니다. 주제끼리 검색이 많고 적음은 알 수 없습니다.</p>
          </>
        ) : <p className="text-[14px] text-nd-fg-3">{campaign.year}년 검색 지수 자료가 없습니다.</p>}
      </Section>

      <Section title="우편 QR과 링크">
        <PostLink code={campaign.code} />
      </Section>

      <Section
        title="받는 곳과 기록"
        hint={`${sends.length}건`}
        action={
          <div className="flex flex-wrap gap-2">
            {post.length > 0 && (
              <Button size="sm" variant="secondary" icon={FileSpreadsheet} onClick={() => o.run(async () => {
                const places = [...new Set(post.map(placeKey))].map((k) => o.placeOf(k)).filter((p): p is NonNullable<typeof p> => !!p);
                const empty = await downloadPostList(places, data.today, campaign, data.settings.postBase);
                if (empty.length) toast.toast({ tone: "warning", message: `주소가 빈 곳 ${empty.length}곳 — ${empty.slice(0, 5).map((p) => p.name).join(", ")}${empty.length > 5 ? " 외" : ""}`, duration: 10_000 });
              })}>우편 명단</Button>
            )}
            <Button size="sm" icon={Plus} onClick={() => onAddPlaces(campaign.id)}>받는 곳 넣기</Button>
          </div>
        }
      >
        {sends.length ? (
          <ul className="divide-y divide-nd-line rounded-nd-md border border-nd-line [&>li]:px-3.5">{sends.map((s) => <SendLine key={s.id} send={s} show="place" />)}</ul>
        ) : <EmptyState compact title="아직 고른 곳이 없습니다" description="「받는 곳 넣기」를 누르면 후보와 발주처에서 고릅니다." />}
      </Section>

      <div className="flex flex-wrap gap-2 border-t border-nd-line pt-5">
        <Button variant="secondary" icon={CopyPlus} onClick={async () => {
          const r = await o.run(() => copyCampaigns([campaign.id]), (x) => (x.made.length ? `${x.made[0]}로 복사했습니다.` : `${nextCode}가 이미 있어 그대로 두었습니다.`));
          if (r?.made.length) o.openCampaign(r.made[0]);
        }}>다음 해로 복사</Button>
        <Button variant="ghost" icon={Trash2} onClick={async () => {
          if (!(await confirm({ title: "이 캠페인을 지울까요?", message: "아직 안 보낸 명단도 함께 지웁니다. 보낸 기록이 있으면 지울 수 없습니다.", confirmLabel: "지우기", tone: "danger" }))) return;
          if (await o.run(() => deleteCampaign(campaign.id), "캠페인을 지웠습니다.")) onClose();
        }}>지우기</Button>
      </div>
    </div>
  );
}

/** 행사 달에 이미 잡힌 장비 — 제안해도 나갈 수 있는지 */
function Equipment({ months }: { months: string[] }) {
  const { data } = useOutreach();
  const rows = months.filter((m) => data.equipment[m] && EQUIPMENT_KINDS.some((k) => (data.equipment[m][k] ?? 0) > 0));
  if (!months.length) return null;
  return (
    <div className="mt-4 text-[13px] text-nd-fg-2">
      <p className="mb-1 font-medium">행사 달에 이미 잡힌 장비 <span className="font-normal text-nd-fg-3">(하루에 가장 많이 나가는 대수 / 보유)</span></p>
      {rows.length === 0 ? <p>아직 없습니다.</p> : (
        <ul className="flex flex-col gap-0.5">
          {rows.map((m) => (
            <li key={m}>
              {m.slice(0, 4)}년 {Number(m.slice(5))}월 —{" "}
              {EQUIPMENT_KINDS.filter((k) => (data.equipment[m][k] ?? 0) > 0).map((k) => {
                const n = data.equipment[m][k]!;
                return <span key={k} className={cn("mr-3", n >= EQUIPMENT_OWNED[k] && "font-semibold text-nd-danger-text")}>{EQUIPMENT_LABEL[k]} {n}/{EQUIPMENT_OWNED[k]}{n >= EQUIPMENT_OWNED[k] && " 꽉 참"}</span>;
              })}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** 열두 달 막대 — 자료 없는 달은 막대 대신 빗금 */
function Spark({ row, eventMonths, onRemove }: { row: SeasonRow; eventMonths: string[]; onRemove: () => void }) {
  const max = Math.max(...row.index.map((v) => v ?? 0), 1);
  const event = new Set(eventMonths.map((m) => Number(m.slice(5))));
  return (
    <figure className="rounded-nd-md border border-nd-line px-3 pb-2 pt-2.5">
      <figcaption className="mb-2 flex items-start justify-between gap-2 text-[13px] font-medium text-nd-fg">
        {row.topic}
        <button type="button" onClick={onRemove} className="shrink-0 font-normal text-nd-fg-3 hover:underline" aria-label={`${row.topic} 빼기`}>빼기</button>
      </figcaption>
      <div className="flex h-16 items-end gap-1" role="img" aria-label={`${row.topic} — ${row.index.map((v, i) => `${i + 1}월 ${v === null ? "자료 없음" : Math.round(v)}`).join(", ")}`}>
        {row.index.map((v, i) => (
          <span key={i} title={`${i + 1}월 ${v === null ? "자료 없음" : Math.round(v)}`} className="flex h-full flex-1 items-end">
            {v === null ? <span className="h-full w-full rounded-sm opacity-60" style={{ background: HATCH }} /> : <span className="w-full rounded-t-sm" style={{ height: `${Math.max(3, (v / max) * 100)}%`, background: event.has(i + 1) ? "#256abf" : "#9ec5f4" }} />}
          </span>
        ))}
      </div>
      <div className="mt-1 flex gap-1 text-center text-[13px] text-nd-fg-3">{row.index.map((_, i) => <span key={i} className="flex-1">{(i + 1) % 3 === 1 ? i + 1 : ""}</span>)}</div>
      <p className="mt-1 text-[13px] text-nd-fg-3">진한 막대 = 행사 달{row.index.includes(null) && " · 빗금 = 자료 없음"}</p>
    </figure>
  );
}
export const HATCH = "repeating-linear-gradient(135deg, transparent 0 4px, rgba(100,116,139,.35) 4px 5px)";

function PostLink({ code }: { code: string }) {
  const { data } = useOutreach();
  const url = postLink(data.settings.postBase, code);
  const src = useMemo(() => qrDataUrl(url), [url]);
  return (
    <div className="flex flex-wrap items-start gap-4">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={`${code} 우편 QR`} className="h-36 w-36 rounded-nd-md border border-nd-line" />
      <div className="min-w-0 flex-1 basis-[16rem]">
        <p className="break-all text-[14px] text-nd-fg">{url}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <CopyButton text={url} label="링크 복사" />
          <Button size="sm" variant="secondary" icon={Download} onClick={() => {
            const a = document.createElement("a");
            a.href = src;
            a.download = `우편QR_${code}.png`;
            a.click();
          }}>QR 내려받기</Button>
        </div>
        <p className="mt-2 text-[13px] text-nd-fg-3">기본 주소는 화면 위 「설정」에서 바꿉니다.</p>
      </div>
    </div>
  );
}
