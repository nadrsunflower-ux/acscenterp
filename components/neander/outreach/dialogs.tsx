"use client";

// ============================================================
//  시즌 영업 창들 — 초안(판정) · 수신 동의 기록 · 캠페인에 넣기 · 표 붙여넣기 · 설정 · 캠페인 추가
// ============================================================
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { MailPlus } from "lucide-react";
import { Badge, Button, Checkbox, Dialog, Field, InlineNotice, Input, Money, SearchInput, Select, Textarea, useToast } from "@/components/neander/ui";
import { useAppData } from "@/components/neander/app-data";
import { draftHref } from "@/lib/neander/clients/client";
import { isEmail, normName } from "@/lib/neander/clients/model";
import {
  CONSENT_KIND_LABEL, DEFAULT_POST_BASE, METHOD_LABEL, METHODS, findSameName, nearSends, parseTargets, placeKey, sanitizeBaseUrl,
  type Method, type SendRecord,
} from "@/lib/neander/outreach/model";
import { addCampaign, addConsent, addSends, draftSend, importTargets, saveSettings } from "@/lib/neander/outreach/client";
import { Legal, VerdictBadge, dayText, personOf, useOutreach } from "./parts";

const errText = (e: unknown) => (e instanceof Error ? e.message : "처리하지 못했습니다.");
const Large = ({ children }: { children: React.ReactNode }) => <div data-nd-text="comfortable" className="flex flex-col gap-4">{children}</div>;

// ---- 메일 판정 · 초안 -----------------------------------------------------

export function DraftDialog({ send, onClose }: { send: SendRecord | null; onClose: () => void }) {
  const o = useOutreach();
  const router = useRouter();
  const { members } = useAppData();
  const place = send ? o.placeOf(placeKey(send)) : undefined;
  const campaign = send ? o.campaignOf(send.campaignId) : undefined;
  const [acct, setAcct] = useState("");
  const [checks, setChecks] = useState<Record<string, { directContact?: boolean; sameGoods?: boolean }>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setChecks({});
    setError(null);
  }, [send?.id]);
  const account = acct || o.data.accounts[0]?.key || "";
  const guard = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={!!send} onClose={onClose} size="lg" title={`메일 판정과 초안 — ${place?.name ?? ""}`} description={campaign ? `${campaign.code} ${campaign.season} · ${send?.step}차` : undefined}>
      {send && (
        <Large>
          <InlineNotice>초안까지만 만듭니다. 제목 앞 「(광고)」와 본문 끝의 보낸 곳 정보 · 수신거부 링크를 붙이고, 보내기는 메일 화면에서 직접 합니다.</InlineNotice>
          {!place?.emails.length && <p className="text-[14px] text-nd-fg-2">이 곳에 적힌 메일 주소가 없습니다. 우편 · 대면 · 제휴 창구로 보내 주세요.</p>}
          {!!place?.emails.length && (
            <Field label="초안을 만들 메일 계정">
              <Select value={account} onChange={(e) => setAcct(e.target.value)}>
                {!o.data.accounts.length && <option value="">연결한 메일 계정이 없습니다</option>}
                {o.data.accounts.map((a) => <option key={a.key} value={a.key}>{a.address}{a.team ? " (팀 메일)" : ""}</option>)}
              </Select>
            </Field>
          )}
          <ul className="flex flex-col gap-3">
            {place?.emails.map((e) => {
              const v = e.byCampaign[send.campaignId] ?? e.verdict;
              const c = checks[e.address] ?? {};
              const set = (p: typeof c) => setChecks((x) => ({ ...x, [e.address]: { ...c, ...p } }));
              return (
                <li key={e.address} className="rounded-nd-md border border-nd-line p-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <VerdictBadge value={v} />
                    <span className="break-all text-[14px] font-medium">{e.address}</span>
                    {e.name && <span className="text-[13px] text-nd-fg-3">{e.name}</span>}
                  </div>
                  <p className="mt-2 text-[14px] leading-relaxed text-nd-fg-2">{v.reason}</p>
                  {v.checkedDate && <p className="mt-1 text-[13px] text-nd-fg-3">{v.checkedDate} {personOf(v.checkedBy, members)} 확인</p>}
                  {v.code === "trade-check" && (
                    <div className="mt-3 flex flex-col items-start gap-2.5 rounded-nd-md bg-nd-sunken p-3">
                      <Checkbox label="거래하면서 직접 받은 연락처입니다" checked={!!c.directContact} onChange={(x) => set({ directContact: x.target.checked })} />
                      <Checkbox label="이 캠페인의 상품이 거래했던 것과 같은 종류입니다" checked={!!c.sameGoods} onChange={(x) => set({ sameGoods: x.target.checked })} />
                      <Button size="sm" variant="secondary" disabled={busy || !c.directContact || !c.sameGoods} onClick={() => guard(async () => {
                        await addConsent({ kind: "trade-check", address: e.address, campaignId: send.campaignId, projectId: v.projectId, clientId: place.clientId, sendId: send.id, ...c });
                        await o.reload();
                      })}>두 가지를 확인했습니다</Button>
                      <span className="text-[13px] text-nd-fg-3">확인한 사람과 날짜가 남습니다.</span>
                    </div>
                  )}
                  {v.level === "allow" && (
                    <Button size="sm" className="mt-3" icon={MailPlus} disabled={busy || !account} onClick={() => guard(async () => {
                      const d = await draftSend(send.id, e.address, account);
                      router.push(draftHref(d.acct, d.id));
                    })}>{busy ? "만드는 중…" : "이 주소로 초안 만들기"}</Button>
                  )}
                </li>
              );
            })}
          </ul>
          {error && <p role="alert" className="text-[14px] text-nd-danger-text">{error}</p>}
          <Legal />
        </Large>
      )}
    </Dialog>
  );
}

// ---- 수신 동의 · 거부 기록 ----------------------------------------------------

export type ConsentInit = { address?: string; kind: "consent" | "reconfirm" | "withdraw" | "refuse" };
export function ConsentDialog({ init, onClose }: { init: ConsentInit | null; onClose: () => void }) {
  const o = useOutreach();
  const toast = useToast();
  const [address, setAddress] = useState("");
  const [kind, setKind] = useState<ConsentInit["kind"]>("consent");
  const [date, setDate] = useState("");
  const [via, setVia] = useState("");
  const [evidence, setEvidence] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!init) return;
    setAddress(init.address ?? "");
    setKind(init.kind);
    setDate(o.data.today);
    setVia("");
    setEvidence("");
    setError(null);
    // 창을 열 때만
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [init]);
  const yes = kind === "consent" || kind === "reconfirm";
  const ready = isEmail(address.trim()) && !!date && (!yes || (!!via.trim() && !!evidence.trim()));
  return (
    <Dialog open={!!init} onClose={onClose} title="수신 동의 · 거부 기록" description="한 번 적으면 고치거나 지울 수 없고, 새 기록을 더하기만 합니다."
      footer={<><Button variant="secondary" onClick={onClose}>취소</Button><Button variant={kind === "refuse" ? "danger" : "primary"} disabled={!ready || busy} onClick={async () => {
        setBusy(true);
        setError(null);
        try {
          await addConsent({ address, kind, date, via, evidence });
          await o.reload();
          toast.success("기록했습니다. 14일 안에 처리 결과를 알려야 하면 할 일에 올라옵니다.");
          onClose();
        } catch (e) {
          setError(errText(e));
        } finally {
          setBusy(false);
        }
      }}>기록하기</Button></>}>
      <Large>
        <Field label="메일 주소"><Input type="email" value={address} onChange={(e) => setAddress(e.target.value)} readOnly={!!init?.address} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="무엇을"><Select value={kind} onChange={(e) => setKind(e.target.value as ConsentInit["kind"])}>{(["consent", "reconfirm", "withdraw", "refuse"] as const).map((k) => <option key={k} value={k}>{CONSENT_KIND_LABEL[k]}</option>)}</Select></Field>
          <Field label="있었던 날"><Input type="date" max={o.data.today} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        </div>
        <Field label={yes ? "방법 (꼭 적기)" : "방법"}><Input value={via} onChange={(e) => setVia(e.target.value)} placeholder="예: 명함을 받으며 소개 메일을 보내도 되는지 물음" /></Field>
        <Field label={yes ? "증거 (꼭 적기)" : "증거"} hint="동의를 받았다는 사실은 보내는 쪽이 증명해야 합니다."><Textarea className="w-full" rows={2} value={evidence} onChange={(e) => setEvidence(e.target.value)} placeholder="예: 명함 사진 위치, 신청서, 답장 메일 날짜" /></Field>
        {kind === "refuse" && <InlineNotice tone="danger">이 주소로는 모든 캠페인 메일을 막습니다. 되돌릴 수 없습니다.</InlineNotice>}
        {error && <p role="alert" className="text-[14px] text-nd-danger-text">{error}</p>}
      </Large>
    </Dialog>
  );
}

// ---- 캠페인에 넣기 ------------------------------------------------------------

/** 곳을 먼저 골랐으면 캠페인을 고르고, 캠페인에서 열었으면 곳을 고른다 */
export function AddToCampaignDialog({ open, places: fixed, campaignId, onClose, onDone }: { open: boolean; places?: string[]; campaignId?: string; onClose: () => void; onDone?: () => void }) {
  const o = useOutreach();
  const { data } = o;
  const [cid, setCid] = useState("");
  const [method, setMethod] = useState<Method | "">("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setCid(campaignId ?? "");
    setMethod("");
    setPicked(new Set());
    setQ("");
  }, [open, campaignId]);
  const campaign = o.campaignOf(cid);
  const use = method || campaign?.methods[0] || "post";
  const keys = fixed ?? [...picked];
  const already = new Set(data.sends.filter((s) => s.campaignId === cid && s.step === 1).map(placeKey));
  const byId = useMemo(() => new Map(data.campaigns.map((c) => [c.id, c])), [data.campaigns]);
  const near = campaign ? keys.filter((k) => !already.has(k)).flatMap((k) => nearSends(k, campaign.send1, campaign.id, data.sends, byId).slice(0, 1).map((n) => ({ ...n, name: o.placeOf(k)?.name ?? "" }))) : [];
  const n = normName(q);
  const shown = fixed ? [] : data.places.filter((p) => !already.has(p.key) && (!n || [p.name, ...(p.aliases ?? []), ...p.jobs.map((j) => j.event)].some((s) => normName(s).includes(n))));
  const fresh = keys.filter((k) => !already.has(k));
  return (
    <Dialog open={open} onClose={onClose} size="lg" title={fixed ? `${fixed.length}곳을 캠페인에 넣기` : `받는 곳 넣기 — ${campaign?.season ?? ""}`}
      footer={<><Button variant="secondary" onClick={onClose}>취소</Button><Button disabled={!campaign || !fresh.length || busy} onClick={async () => {
        setBusy(true);
        const r = await o.run(() => addSends(cid, fresh, 1, use), (x) => `${x.added}곳을 「보낼 예정」으로 넣었습니다.`);
        setBusy(false);
        if (r) {
          onDone?.();
          onClose();
        }
      }}>{fresh.length}곳 넣기</Button></>}>
      <Large>
        <div className="grid gap-3 sm:grid-cols-2">
          {fixed && (
            <Field label="캠페인">
              <Select value={cid} onChange={(e) => setCid(e.target.value)}>
                <option value="">고르기</option>
                {data.campaigns.filter((c) => c.status !== "done" && c.status !== "skipped").map((c) => <option key={c.id} value={c.id}>{c.code} [{c.priority}] {c.season} · {dayText(c.send1, data.today)}</option>)}
              </Select>
            </Field>
          )}
          <Field label="방법"><Select value={use} onChange={(e) => setMethod(e.target.value as Method)}>{METHODS.map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}</Select></Field>
        </div>
        {use === "mail" && <InlineNotice tone="warning">메일은 주소마다 판정을 통과해야 초안을 만들 수 있습니다. 넣는 것만으로는 아무것도 보내지 않습니다.</InlineNotice>}
        {near.length > 0 && (
          <InlineNotice tone="warning">
            30일 안에 두 번 보내게 되는 곳이 {near.length}곳 있습니다.
            <ul className="mt-1">{near.slice(0, 8).map((x, i) => <li key={i}>{x.name} — {x.campaign.code} {x.campaign.season} ({dayText(x.date, data.today)}, {x.days}일 차이)</li>)}</ul>
          </InlineNotice>
        )}
        {fixed && campaign && fresh.length < fixed.length && <p className="text-[14px] text-nd-fg-2">이미 들어 있는 {fixed.length - fresh.length}곳은 그대로 둡니다.</p>}
        {!fixed && (
          <>
            <SearchInput size="md" value={q} onValueChange={setQ} placeholder="이름 · 맡은 행사" ariaLabel="받는 곳 찾기" />
            <ul className="max-h-[45vh] divide-y divide-nd-line overflow-y-auto rounded-nd-md border border-nd-line">
              {shown.map((p) => (
                <li key={p.key} className="px-3 py-2.5">
                  <Checkbox checked={picked.has(p.key)} onChange={(e) => setPicked((s) => { const x = new Set(s); if (e.target.checked) x.add(p.key); else x.delete(p.key); return x; })}
                    label={<span>{p.name} <span className="text-[13px] text-nd-fg-3">{p.clientId ? "발주처" : "후보"}{p.jobs[0] ? ` · ${p.jobs[0].event}` : ""}</span></span>} />
                </li>
              ))}
              {!shown.length && <li className="px-3 py-4 text-[14px] text-nd-fg-3">맞는 곳이 없습니다.</li>}
            </ul>
          </>
        )}
      </Large>
    </Dialog>
  );
}

// ---- 표 붙여넣기 ----------------------------------------------------------------

export function PasteDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const o = useOutreach();
  const { data } = o;
  const [raw, setRaw] = useState("");
  const [cid, setCid] = useState("");
  const [choice, setChoice] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) {
      setRaw("");
      setCid("");
      setChoice({});
    }
  }, [open]);
  const rows = useMemo(() => {
    const list = parseTargets(raw);
    return list.map((r, i) => {
      const same = findSameName(r.input.name, data.places);
      // 붙여 넣은 표 안에서 같은 이름이 또 나오면 먼저 나온 줄에 합친다 (서버가 이름으로 막으므로 미리 알린다)
      const twin = list.findIndex((x, n) => n < i && normName(x.input.name) === normName(r.input.name));
      return { ...r, same, twin };
    });
  }, [raw, data.places]);
  /** 같은 이름의 줄은 행사만 앞줄에 얹어 한 줄로 */
  const merged = useMemo(() => {
    const out = new Map<number, (typeof rows)[number]>();
    rows.forEach((r, i) => {
      if (r.twin < 0) out.set(i, r);
      else {
        const first = out.get(r.twin);
        if (first) out.set(r.twin, { ...first, badBudget: first.badBudget ?? r.badBudget, input: { ...first.input, jobs: [...first.input.jobs, ...r.input.jobs] } });
      }
    });
    return [...out];
  }, [rows]);
  const undecided = merged.filter(([i, r]) => r.same && !choice[i]).length;
  const send = merged.filter(([i]) => choice[i] !== "skip");
  return (
    <Dialog open={open} onClose={onClose} size="xl" title="표를 붙여 넣어 후보 추가" description="엑셀에서 복사해 붙여 넣으세요. 칸 차례는 회사명 · 맡은 행사 · 시기 · 금액 · 출처이고, 머리글이 있으면 머리글대로 읽습니다."
      footer={<><Button variant="secondary" onClick={onClose}>취소</Button><Button disabled={!send.length || undecided > 0 || busy} onClick={async () => {
        setBusy(true);
        const r = await o.run(() => importTargets(send.map(([i, x]) => ({ input: x.input, into: choice[i] ?? "" })), cid || undefined), (x) => `새 후보 ${x.made}곳 · 합침 ${x.merged}곳${x.added ? ` · 캠페인에 ${x.added}곳` : ""}`);
        setBusy(false);
        if (r) onClose();
      }}>{undecided ? `합칠지 ${undecided}곳 고르기` : `${send.length}곳 넣기`}</Button></>}>
      <Large>
        <Textarea className="w-full" rows={6} aria-label="붙여 넣을 표" value={raw} onChange={(e) => { setRaw(e.target.value); setChoice({}); }} placeholder={"회사명\t맡은 행사\t시기\t금액\t출처\n가상기획\t가상 봄꽃축제\t2028년 4월\t1억 2,000만\thttps://example.com/1"} />
        <Field label="바로 넣을 캠페인 (안 골라도 됩니다)"><Select value={cid} onChange={(e) => setCid(e.target.value)}><option value="">후보에만 넣기</option>{data.campaigns.map((c) => <option key={c.id} value={c.id}>{c.code} {c.season}</option>)}</Select></Field>
        {raw.trim() && !merged.length && <p className="text-[14px] text-nd-danger-text">읽을 수 있는 줄이 없습니다. 첫 칸에 회사명이 있는지 확인해 주세요.</p>}
        {merged.length > 0 && (
          <ul className="divide-y divide-nd-line rounded-nd-md border border-nd-line" aria-label="읽은 줄">
            {merged.map(([i, r]) => (
              <li key={i} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3.5 py-3">
                <div className="min-w-0 flex-1 basis-[18rem]">
                  <p className="text-[14px] font-medium">{r.input.name}</p>
                  {r.input.jobs.map((j, n) => <p key={n} className="text-[13px] text-nd-fg-2">{[j.event, j.when].filter(Boolean).join(" · ")}{j.budgetWon !== undefined && data.financeAccess && <> · <Money value={j.budgetWon} /></>}{j.sources?.length ? ` · 출처 ${j.sources.length}` : ""}</p>)}
                  {r.badBudget && <p className="text-[13px] text-nd-warning-text">금액 「{r.badBudget}」을 읽지 못해 비워 둡니다.</p>}
                </div>
                {r.same ? (
                  <Select size="sm" className="w-[17rem]" aria-label={`${r.input.name} 합치기`} value={choice[i] ?? ""} onChange={(e) => setChoice((c) => ({ ...c, [i]: e.target.value }))}>
                    <option value="">같은 이름이 있습니다 — 고르기</option>
                    <option value={r.same.key}>{r.same.clientId ? "발주처" : "후보"} 「{r.same.name}」에 합치기</option>
                    <option value="new">다른 곳이니 새로 만들기</option>
                    <option value="skip">이 줄은 넣지 않기</option>
                  </Select>
                ) : <Badge size="lg" tone="success">새 후보</Badge>}
              </li>
            ))}
          </ul>
        )}
      </Large>
    </Dialog>
  );
}

// ---- 설정 -----------------------------------------------------------------------

export function SettingsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const o = useOutreach();
  const s = o.data.settings;
  const [base, setBase] = useState("");
  const [sender, setSender] = useState({ name: "", email: "", phone: "", address: "" });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setBase(s.postBase);
    setSender({ name: s.sender.name ?? "", email: s.sender.email ?? "", phone: s.sender.phone ?? "", address: s.sender.address ?? "" });
    // 창을 열 때만
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const ok = !!sanitizeBaseUrl(base);
  const field = (k: keyof typeof sender, label: string, placeholder: string) => <Field label={label}><Input value={sender[k]} placeholder={placeholder} onChange={(e) => setSender((x) => ({ ...x, [k]: e.target.value }))} /></Field>;
  return (
    <Dialog open={open} onClose={onClose} title="시즌 영업 설정" footer={<><Button variant="secondary" onClick={onClose}>취소</Button><Button disabled={!ok || busy} onClick={async () => {
      setBusy(true);
      if (await o.run(() => saveSettings({ postBase: base, sender }), "설정을 저장했습니다.")) onClose();
      setBusy(false);
    }}>저장</Button></>}>
      <Large>
        <Field label="우편 QR 기본 주소" hint="캠페인 코드가 뒤에 저절로 붙습니다. 실제로 열리는 주소인지 먼저 확인해 주세요." error={ok ? undefined : "https:// 로 시작하는 주소를 넣어 주세요."}>
          <Input value={base} onChange={(e) => setBase(e.target.value)} placeholder={DEFAULT_POST_BASE} />
        </Field>
        <p className="text-[14px] font-medium">광고 메일 끝에 적는 보낸 곳 <span className="text-[13px] font-normal text-nd-fg-3">비우면 흐린 글자 그대로 나갑니다</span></p>
        <div className="grid gap-3 sm:grid-cols-2">
          {field("name", "회사명", s.senderPreview.name)}
          {field("phone", "전화", s.senderPreview.phone)}
          {field("email", "메일", "보내는 계정의 주소")}
          {field("address", "주소", s.senderPreview.address)}
        </div>
      </Large>
    </Dialog>
  );
}

export function AddCampaignDialog({ open, year, onClose }: { open: boolean; year: number; onClose: () => void }) {
  const o = useOutreach();
  const [season, setSeason] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setSeason(""); }, [open]);
  return (
    <Dialog open={open} onClose={onClose} title={`${year}년 캠페인 추가`} description="나머지 칸은 만든 뒤 상세에서 적습니다." footer={<><Button variant="secondary" onClick={onClose}>취소</Button><Button disabled={!season.trim() || busy} onClick={async () => {
      setBusy(true);
      const r = await o.run(() => addCampaign(year, season), "캠페인을 만들었습니다.");
      setBusy(false);
      if (r) {
        onClose();
        o.openCampaign(r.id);
      }
    }}>만들기</Button></>}>
      <Large><Field label="캠페인 이름"><Input value={season} onChange={(e) => setSeason(e.target.value)} placeholder="예: 여름 물놀이 축제" /></Field></Large>
    </Dialog>
  );
}
