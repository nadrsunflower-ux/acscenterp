"use client";

// ============================================================
//  보낸 기록 한 줄 — 기록 탭 · 캠페인 상세 · 받는 곳 상세가 함께 쓴다
// ------------------------------------------------------------
//  메일은 여기서 「보냄」 으로 못 바꾼다 — 보낸메일함에서 확인돼야 바뀐다(서버도 막는다).
// ============================================================
import { useEffect, useState } from "react";
import Link from "next/link";
import { ExternalLink, MailPlus, X } from "lucide-react";
import { Badge, Button, Icon, IconButton, Input, Select, buttonClass, useConfirm } from "@/components/neander/ui";
import { METHODS, METHOD_LABEL, SEND_STATUSES, SEND_STATUS_LABEL, nearSends, placeKey, sendDay, wasSent, type Method, type SendRecord, type SendStatus } from "@/lib/neander/outreach/model";
import { removeSend, saveSend, setSendStatus } from "@/lib/neander/outreach/client";
import { draftHref } from "@/lib/neander/clients/client";
import { MemberSelect, VerdictBadge, dayText, placeVerdict, useOutreach, whoText } from "./parts";

export function SendLine({ send, show = "both" }: { send: SendRecord; show?: "both" | "place" | "campaign" }) {
  const o = useOutreach();
  const confirm = useConfirm();
  const key = placeKey(send);
  const place = o.placeOf(key);
  const campaign = o.campaignOf(send.campaignId);
  const [memo, setMemo] = useState(send.memo ?? "");
  useEffect(() => setMemo(send.memo ?? ""), [send.memo]);
  const [busy, setBusy] = useState(false);

  const act = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    await o.run(fn, done);
    setBusy(false);
  };
  const patch = (p: Parameters<typeof saveSend>[1]) => act(() => saveSend(send.id, p));
  const sent = wasSent(send);
  const mailWaiting = send.method === "mail" && !sent;
  const near = sent ? [] : nearSends(key, sendDay(send, campaign), send.campaignId, o.data.sends, new Map(o.data.campaigns.map((c) => [c.id, c])));
  const verdict = mailWaiting ? placeVerdict(place, send.campaignId) : null;
  const mine = o.data.projects.filter((p) => send.clientId && p.clientId === send.clientId);
  const others = o.data.projects.filter((p) => !mine.includes(p));
  const label = `${place?.name ?? "받는 곳"} ${send.step}차`;

  const onStatus = async (next: SendStatus) => {
    if (next === "refused") {
      const ok = await confirm({ title: "수신거부로 바꿀까요?", message: "이 곳에 적힌 메일 주소로는 모든 캠페인의 메일을 막습니다. 이 기록은 지울 수 없습니다.", confirmLabel: "수신거부로", tone: "danger" });
      if (!ok) return;
    }
    await act(() => setSendStatus(send.id, next));
  };

  return (
    <li className="px-5 py-3.5" aria-label={label}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="min-w-[14rem] flex-1 basis-[16rem]">
          {show !== "campaign" && (
            <button type="button" className="block max-w-full truncate text-left text-[14px] font-medium text-nd-fg hover:underline" onClick={() => o.openPlace(key)}>
              {place?.name ?? "지워진 곳"}
              {place && (!place.clientId || place.lead) && <span className="ml-1.5 text-[13px] font-normal text-nd-fg-3">{whoText(place)}</span>}
            </button>
          )}
          {show !== "place" && (
            <button type="button" className="block max-w-full truncate text-left text-[13px] text-nd-fg-2 hover:underline" onClick={() => o.openCampaign(send.campaignId)}>
              {campaign ? `${campaign.code} ${campaign.season}` : send.campaignId}
            </button>
          )}
        </div>
        <Badge size="lg" tone={send.step === 2 ? "info" : "neutral"}>{send.step}차</Badge>
        <Select size="sm" className="w-[7rem]" aria-label={`${label} 방법`} value={send.method} disabled={busy || (sent && send.method === "mail")} onChange={(e) => patch({ method: e.target.value as Method })}>
          {METHODS.filter((m) => !sent || m !== "mail" || send.method === "mail").map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}
        </Select>
        <Select size="sm" className="w-[7.5rem]" aria-label={`${label} 상태`} value={send.status} disabled={busy} onChange={(e) => onStatus(e.target.value as SendStatus)}>
          {SEND_STATUSES.map((s) => <option key={s} value={s} disabled={(mailWaiting && s !== "planned") || (!!send.mail && s === "planned")}>{SEND_STATUS_LABEL[s]}</option>)}
        </Select>
        {sent && !send.mail ? (
          <Input size="sm" type="date" className="w-[9.5rem]" aria-label={`${label} 보낸 날`} max={o.data.today} value={send.sentDate ?? ""} disabled={busy} onChange={(e) => e.target.value && patch({ sentDate: e.target.value })} />
        ) : (
          <span className="w-[9.5rem] text-[13px] text-nd-fg-2">{sent ? `${dayText(send.sentDate, o.data.today)} 메일 확인됨` : `${dayText(sendDay(send, campaign), o.data.today)} 예정`}</span>
        )}
        <MemberSelect className="w-[8rem]" ariaLabel={`${label} 담당자`} value={send.assigneeId} onChange={(id) => patch({ assigneeId: id })} />
        {!sent && <IconButton icon={X} label={`${label} 빼기`} size="sm" onClick={() => act(() => removeSend(send.id), "캠페인에서 뺐습니다.")} disabled={busy} />}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
        <Input
          size="sm"
          className="min-w-[12rem] flex-1 basis-[16rem]"
          aria-label={`${label} 메모`}
          placeholder="메모"
          value={memo}
          onChange={(e) => setMemo(e.target.value)}
          onBlur={() => memo.trim() !== (send.memo ?? "") && patch({ memo: memo.trim() || undefined })}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        />
        {(sent || send.projectId) && (
          <Select size="sm" className="w-full max-w-[20rem] sm:w-[16rem]" aria-label={`${label} 프로젝트`} value={send.projectId ?? ""} disabled={busy} onChange={(e) => patch({ projectId: e.target.value || undefined })}>
            <option value="">연결한 프로젝트 없음</option>
            {mine.length > 0 && <optgroup label="이 발주처">{mine.map((p) => <option key={p.id} value={p.id}>{p.code} {p.name}</option>)}</optgroup>}
            <optgroup label="다른 프로젝트">{others.map((p) => <option key={p.id} value={p.id}>{p.code} {p.name}</option>)}</optgroup>
          </Select>
        )}
        {send.projectId && <Link href={`/neander/projects/${send.projectId}`} className={buttonClass("ghost", "sm")}>프로젝트 <Icon icon={ExternalLink} size={13} /></Link>}
        {mailWaiting && (
          <>
            {verdict ? <VerdictBadge value={verdict} /> : <Badge size="lg">메일 주소 없음</Badge>}
            {send.draft && <Link href={draftHref(send.draft.acct, send.draft.id)} className={buttonClass("secondary", "sm")}>초안 열기</Link>}
            <Button size="sm" variant="soft" icon={MailPlus} onClick={() => o.openDraft(send)}>{send.draft ? "초안 다시 만들기" : "판정 · 초안"}</Button>
          </>
        )}
      </div>
      {mailWaiting && send.draft && <p className="mt-2 text-[13px] text-nd-fg-3">초안만 만들었습니다. 메일 화면에서 보낸 뒤 「보낸 메일 확인」을 누르면 「보냄」이 됩니다.</p>}
      {o.data.answered[send.id] && (
        <p className="mt-2 flex flex-wrap items-center gap-2 text-[13px] text-nd-info-text">
          {dayText(o.data.answered[send.id], o.data.today)} 이 곳에서 연락이 왔습니다.
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => act(() => setSendStatus(send.id, "reply", o.data.answered[send.id]))}>「답장」으로 바꾸기</Button>
        </p>
      )}
      {near.length > 0 && (
        <p className="mt-2 text-[13px] text-nd-warning-text">
          30일 안에 같은 곳에 또 보냅니다 — {near.map((n) => `${n.campaign.code} ${n.campaign.season} (${dayText(n.date, o.data.today)}, ${n.days}일 차이)`).join(" · ")}
        </p>
      )}
    </li>
  );
}
