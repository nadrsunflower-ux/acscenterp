"use client";

// ============================================================
//  연결 — 내 쿠팡 키 · 쿠팡 채널 아이디 · 내 YouTube 검색 키 (사람마다 따로)
// ------------------------------------------------------------
//  쿠팡 키는 나만의 것이라 공유하지 않는다 (파트너스 FAQ — API 키 1개 · 공유 불가).
//  키는 서버에서 암호화되고, 화면에는 끝 4자리와 상태만 돌아온다.
//  (2026-12-26 — 내 채널(게시 계정 표)을 걷어 내면서 MyChannelSet 에서 이 카드들만 옮겨 왔다)
// ============================================================

import { useState } from "react";
import { Check, Link2, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { Badge, Button, Field, FieldAction, FormRow, IconButton, Input, cn, useConfirm } from "@/components/neander/ui";
import { mutate } from "@/lib/neander/shorts/client";
import { PLATFORM_LABEL } from "@/lib/neander/shorts/model";
import type { ProfileView } from "@/lib/neander/shorts/types";
import { useShorts } from "../ShortsProvider";
import { fmtWhen, useAction } from "../parts";
import { RecordTable, StudioCard, StudioNotice, type RecordColumn } from "../studio";

const STATUS: Record<ProfileView["coupang"]["status"], { label: string; tone: "neutral" | "warning" | "success" | "danger" }> = {
  none: { label: "키 없음", tone: "neutral" },
  unverified: { label: "넣음 · 확인 전", tone: "warning" },
  ok: { label: "키 확인됨", tone: "success" },
  failed: { label: "확인 실패", tone: "danger" },
};

// ---- 쿠팡 키 · 채널 아이디 · 검색 키 ------------------------------------------

/** 내 쿠팡 키 — 파트너스 아이디(기록용) · Access/Secret Key · 키 확인 · 지우기 */
export function CoupangKeyCard({ className }: { className?: string }) {
  const { data, refresh } = useShorts();
  const d = data!;
  const profile = d.profiles.find((x) => x.owner === d.me);
  const companyKey = d.status.companyCoupang.configured;
  const ask = useConfirm();
  const { busy, run } = useAction();
  const [keys, setKeys] = useState({ accessKey: "", secretKey: "" });
  const [af, setAf] = useState(profile?.coupang.afCode ?? "");
  const c = profile?.coupang;
  const st = STATUS[c?.status ?? "none"];
  const masked = c?.configured ? `•••• •••• ${c.keyHint ?? ""} · 바꿀 때만 입력` : "";
  return (
    <StudioCard
      id="my-coupang"
      className={cn("scroll-mt-24", className)}
      title={<span className="inline-flex flex-wrap items-center gap-2">내 쿠팡 키 <Badge size="lg" tone={st.tone}>{st.label}</Badge></span>}
      description={[c?.keyHint ? `Access Key 끝 ${c.keyHint}` : "아직 넣지 않았습니다", c?.checkedAt ? `${fmtWhen(c.checkedAt)} 확인` : ""].filter(Boolean).join(" · ")}
    >
      <div className="space-y-4">
        {c?.message && c.status !== "none" && (
          <StudioNotice tone={c.status === "ok" ? "success" : c.status === "failed" ? "danger" : "neutral"}>{c.message}</StudioNotice>
        )}
        <FormRow className="grid-cols-1 sm:grid-cols-2">
          <Field label="Access Key (접근 키)">
            <Input type="password" autoComplete="off" value={keys.accessKey} placeholder={masked} onChange={(e) => setKeys({ ...keys, accessKey: e.target.value.trim() })} />
          </Field>
          <Field label="Secret Key (비밀 키)">
            <Input type="password" autoComplete="off" value={keys.secretKey} placeholder={c?.configured ? "•••• •••• •••• · 바꿀 때만 입력" : ""} onChange={(e) => setKeys({ ...keys, secretKey: e.target.value.trim() })} />
          </Field>
        </FormRow>
        <FormRow className="grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto]">
          <Field label="파트너스 아이디 (AF…)" hint="기록용">
            <Input value={af} onChange={(e) => setAf(e.target.value)} />
          </Field>
          <FieldAction size="md">
            <Button
              icon={ShieldCheck}
              disabled={busy === "k" || (!keys.accessKey && !keys.secretKey && af === (c?.afCode ?? ""))}
              loading={busy === "k"}
              onClick={() =>
                void run(
                  "k",
                  async () => {
                    if (keys.accessKey || keys.secretKey) await mutate("profile.saveCoupangKeys", { ...keys, afCode: af });
                    else await mutate("profile.saveMeta", { afCode: af });
                    setKeys({ accessKey: "", secretKey: "" });
                    await refresh();
                  },
                  "저장했습니다 — 키는 서버에서 암호화해 보관합니다.",
                )
              }
            >
              저장
            </Button>
          </FieldAction>
        </FormRow>
        <p className="text-[13px] leading-relaxed text-nd-fg-3">
          키는 서버에서 암호화해 보관하고 원문은 화면에 다시 보이지 않습니다. 딥링크 · 리포트는 이 키로만 만듭니다 (수수료 · 실적이 키 주인에게 붙습니다). 검색은 이 키가 없으면 {companyKey ? "회사 공용 키" : "직접 검색"}로 합니다.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button icon={Check} variant="secondary" disabled={!c?.configured} loading={busy === "v"} onClick={() => void run("v", async () => { await mutate("profile.verifyCoupang"); await refresh(); })}>
            키 확인 (검색 1건)
          </Button>
          {c?.configured && (
            <Button
              variant="ghost"
              icon={Trash2}
              onClick={async () => {
                if (!(await ask({ title: "쿠팡 키를 지울까요?", message: "이미 만든 제휴 링크는 그대로입니다. 새 딥링크 · 리포트를 내 키로 못 만들게 됩니다.", tone: "danger", confirmLabel: "지우기" }))) return;
                await run("dk", async () => { await mutate("profile.deleteCoupangKeys"); await refresh(); });
              }}
            >
              키 지우기
            </Button>
          )}
        </div>
      </div>
    </StudioCard>
  );
}

/** 쿠팡 채널 아이디(subId) — 파트너스에 등록한 것만 · 최대 10개. 어느 게시 계정에 붙었는지 함께 */
export function CoupangSubIdsCard({ className }: { className?: string }) {
  const { data, refresh } = useShorts();
  const d = data!;
  const profile = d.profiles.find((x) => x.owner === d.me);
  const { busy, run } = useAction();
  const saved = profile?.subIds ?? [];
  const [subs, setSubs] = useState(saved);
  const [newSub, setNewSub] = useState({ id: "", label: "" });
  const dirty = JSON.stringify(subs) === JSON.stringify(saved) ? false : true;
  const mine = d.accounts.filter((a) => a.mine);
  const usedBy = (id: string) => mine.filter((a) => a.coupangSubId === id);
  const valid = /^[A-Za-z0-9]{8,20}$/.test(newSub.id);
  type R = { id: string; label: string };
  const columns: RecordColumn<R>[] = [
    {
      key: "id",
      header: "채널 아이디 · 이름",
      mobile: "title",
      cell: (x) => (
        <div className="min-w-0">
          <code className="rounded bg-nd-sunken px-1.5 py-0.5 text-[13px] font-medium text-nd-fg">{x.id}</code>
          <div className="mt-0.5 max-w-[200px] truncate text-[13px] font-normal text-nd-fg-3" title={x.label}>{x.label || "이름 없음"}</div>
        </div>
      ),
    },
    {
      key: "acc",
      header: "연결 계정",
      cell: (x) => {
        const list = usedBy(x.id);
        return list.length ? <span className="text-[14px]">{list.map((a) => `${PLATFORM_LABEL[a.platform]} ${a.externalName}`).join(", ")}</span> : <span className="text-[13px] text-nd-fg-3">붙은 계정 없음</span>;
      },
    },
    {
      key: "st",
      header: "상태",
      className: "whitespace-nowrap",
      cell: (x) => (
        <span className="inline-flex items-center gap-1">
          {saved.some((s) => s.id === x.id) ? <Badge size="lg" tone="success">목록에 있음</Badge> : <Badge size="lg" tone="warning">저장 전</Badge>}
          <IconButton icon={Trash2} label={`${x.id} 지우기`} size="sm" onClick={() => setSubs(subs.filter((s) => s.id !== x.id))} />
        </span>
      ),
    },
  ];
  return (
    <StudioCard
      id="my-coupang-subids"
      className={cn("scroll-mt-24", className)}
      title="쿠팡 채널 아이디"
      description={`파트너스에 등록한 것만 · 최대 10개 · 지금 ${subs.length}개`}
      action={
        dirty ? (
          <Button size="sm" loading={busy === "subs"} onClick={() => void run("subs", async () => { await mutate("profile.saveMeta", { subIds: subs }); await refresh(); }, "채널 아이디를 저장했습니다.")}>
            목록 저장
          </Button>
        ) : undefined
      }
      flush
    >
      <RecordTable
        rows={subs}
        columns={columns}
        rowKey={(x) => x.id}
        ariaLabel="쿠팡 채널 아이디"
        className="[&>ul]:px-4"
        empty={<p className="px-5 pb-2 text-[13px] text-nd-fg-3 sm:px-6">아직 등록한 채널 아이디가 없습니다 — 채널별로 리포트를 나눠 보려면 파트너스에 등록한 아이디를 더하세요 (미등록 아이디는 정산 제외).</p>}
      />
      <div className="border-t border-nd-line px-5 py-4 sm:px-6">
        <FormRow className="grid-cols-1 sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1.4fr)_auto]">
          <Field label="새 채널 아이디">
            <Input value={newSub.id} onChange={(e) => setNewSub({ ...newSub, id: e.target.value.replace(/[^A-Za-z0-9]/g, "").slice(0, 20) })} placeholder="8~20자 영문·숫자" />
          </Field>
          <Field label="이름">
            <Input value={newSub.label} onChange={(e) => setNewSub({ ...newSub, label: e.target.value })} placeholder="예: 유튜브 쇼츠" />
          </Field>
          <FieldAction size="md">
            <Button variant="secondary" icon={Plus} disabled={!valid || subs.length >= 10} onClick={() => { setSubs([...subs.filter((x) => x.id !== newSub.id), newSub]); setNewSub({ id: "", label: "" }); }}>
              더하기
            </Button>
          </FieldAction>
        </FormRow>
        {dirty && <p className="mt-2 text-[13px] text-nd-warning-text">목록을 바꿨습니다 — 「목록 저장」 을 눌러야 반영됩니다.</p>}
      </div>
    </StudioCard>
  );
}

/** 내 YouTube 검색 키 (선택) — 없으면 회사 키 */
export function YoutubeKeyCard({ className }: { className?: string }) {
  const { data, refresh } = useShorts();
  const d = data!;
  const profile = d.profiles.find((x) => x.owner === d.me);
  const companyKey = d.status.youtubeSearch.configured;
  const { busy, run } = useAction();
  const [key, setKey] = useState("");
  const y = profile?.youtubeKey;
  return (
    <StudioCard
      id="my-youtube-key"
      className={cn("scroll-mt-24", className)}
      title={
        <span className="inline-flex flex-wrap items-center gap-2">
          내 YouTube 검색 키 <span className="text-[13px] font-normal text-nd-fg-3">(선택)</span>
          {y?.configured ? <Badge size="lg" tone="success">끝 {y.hint}</Badge> : <Badge size="lg">{companyKey ? "회사 키 사용 중" : "없음"}</Badge>}
        </span>
      }
      description="내 Google Cloud 프로젝트의 키 — 검색 한도(하루 100회)를 회사 키와 따로 씁니다"
    >
      <FormRow className="grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
        <Field label="YouTube Data API 키">
          <Input type="password" autoComplete="off" value={key} placeholder={y?.configured ? `•••• ${y.hint ?? ""} · 바꿀 때만 입력` : ""} onChange={(e) => setKey(e.target.value.trim())} />
        </Field>
        <FieldAction size="md">
          <Button icon={Link2} disabled={!key} loading={busy === "y"} onClick={() => void run("y", async () => { await mutate("profile.saveYoutubeKey", { key }); setKey(""); await refresh(); }, "저장했습니다.")}>
            저장
          </Button>
        </FieldAction>
        <FieldAction size="md">
          <Button variant="ghost" icon={Trash2} disabled={!y?.configured} loading={busy === "yd"} onClick={() => void run("yd", async () => { await mutate("profile.saveYoutubeKey", { key: "" }); await refresh(); })}>
            지우기
          </Button>
        </FieldAction>
      </FormRow>
    </StudioCard>
  );
}
