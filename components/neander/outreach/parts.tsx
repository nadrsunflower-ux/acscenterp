"use client";

// ============================================================
//  시즌 영업 화면 공용 부품
// ------------------------------------------------------------
//  Ctx        다섯 탭과 상세가 함께 쓰는 자료 · 다시 받기 · 여는 창
//  useAutosave  손을 멈추면 바뀐 칸만 저장 (프로젝트 상세 ProjectOps 와 같은 방식)
// ============================================================
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { Badge, Button, Icon, Select, cn, useToast, type Tone } from "@/components/neander/ui";
import { useAppData } from "@/components/neander/app-data";
import { shortDate } from "@/components/neander/clients/parts";
import { CAMPAIGN_STATUS_LABEL, VERDICT_LABEL, VERDICT_SHORT, type Campaign, type CampaignPatch, type CampaignStatus, type Priority, type SendRecord, type Verdict } from "@/lib/neander/outreach/model";
import type { OutreachData, PlaceRow } from "@/lib/neander/outreach/server/service";
import { fetchCampaignOptions, linkProjectCampaign } from "@/lib/neander/outreach/client";

export interface OutreachCtx {
  data: OutreachData;
  year: number;
  /** 서버에서 다시 받는다 (메일 확인은 빼고) */
  reload: () => Promise<void>;
  /** 저장한 캠페인 칸을 화면에 바로 */
  patchCampaign: (id: string, patch: CampaignPatch) => void;
  openCampaign: (id: string) => void;
  openPlace: (key: string) => void;
  openDraft: (send: SendRecord) => void;
  openConsent: (init: { address?: string; kind: "consent" | "reconfirm" | "withdraw" | "refuse" }) => void;
  /** 저장 · 실패 알림까지 한 번에 */
  run: <T>(fn: () => Promise<T>, done?: string | ((r: T) => string)) => Promise<T | undefined>;
  placeOf: (key: string) => PlaceRow | undefined;
  campaignOf: (id: string) => Campaign | undefined;
}
export const Ctx = createContext<OutreachCtx | null>(null);
export function useOutreach(): OutreachCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error("시즌 영업 화면 밖에서 쓸 수 없습니다.");
  return v;
}

// ---- 자동 저장 ------------------------------------------------------------

const AUTOSAVE_MS = 700;

export function useAutosave<T extends object>(saved: T, save: (patch: Partial<T>) => Promise<unknown>) {
  const [draft, setDraft] = useState<Partial<T>>({});
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [failed, setFailed] = useState<{ draft: Partial<T>; count: number; message: string } | null>(null);
  const saveRef = useRef(save);
  saveRef.current = save;
  const inflight = useRef<Promise<unknown> | null>(null);
  const left = useRef<Partial<T>>({});
  left.current = draft;

  useEffect(() => {
    if (!Object.keys(draft).length || inflight.current) return;
    const retry = failed?.draft === draft;
    if (retry && failed.count >= 2) return;
    const t = window.setTimeout(async () => {
      const snap = draft;
      setSaving(true);
      try {
        await (inflight.current = saveRef.current(snap));
        setSavedAt(Date.now());
        setFailed(null);
        // 보낸 뒤 더 고친 칸만 남긴다
        setDraft((d) => Object.fromEntries(Object.entries(d).filter(([k, v]) => !(k in snap) || snap[k as keyof T] !== v)) as Partial<T>);
      } catch (e) {
        const message = e instanceof Error ? e.message : "저장하지 못했습니다.";
        setFailed((f) => ({ draft: snap, count: f?.draft === snap ? f.count + 1 : 1, message }));
      } finally {
        inflight.current = null;
        setSaving(false);
      }
    }, retry ? 3000 : AUTOSAVE_MS);
    return () => window.clearTimeout(t);
  }, [draft, saving, failed]);

  // 닫을 때 남은 것을 보낸다 — 보내는 중이면 그다음에
  useEffect(
    () => () => {
      const rest = left.current;
      if (!Object.keys(rest).length) return;
      void (inflight.current ?? Promise.resolve()).catch(() => undefined).then(() => saveRef.current(rest)).catch(() => undefined);
    },
    [],
  );

  const edit = useCallback(<K extends keyof T>(k: K, v: T[K]) => setDraft((d) => ({ ...d, [k]: v })), []);
  const state = saving ? (
    <span className="text-[13px] text-nd-fg-3">저장하는 중…</span>
  ) : failed && failed.count >= 2 ? (
    <span className="flex flex-wrap items-center gap-2 text-[13px] text-nd-danger-text" role="alert">
      저장하지 못했습니다 — {failed.message}
      <Button size="sm" variant="secondary" onClick={() => setFailed({ ...failed, count: 0 })}>다시 시도</Button>
    </span>
  ) : savedAt ? (
    <span className="flex items-center gap-1 text-[13px] text-nd-fg-3"><Icon icon={Check} size={14} /> 저장했습니다</span>
  ) : null;
  return { form: { ...saved, ...draft } as T, edit, state };
}

// ---- 표시 ------------------------------------------------------------------

const PRIORITY_TONE: Record<Priority, Tone> = { A: "accent", B: "neutral", C: "neutral" };
export const PriorityBadge = ({ value }: { value: Priority }) => <Badge size="lg" tone={PRIORITY_TONE[value]}>{value}</Badge>;

const STATUS_TONE: Record<CampaignStatus, Tone> = { planned: "neutral", preparing: "info", sending: "accent", done: "success", skipped: "neutral" };
export const CampaignStatusBadge = ({ value }: { value: CampaignStatus }) => <Badge size="lg" dot tone={STATUS_TONE[value]}>{CAMPAIGN_STATUS_LABEL[value]}</Badge>;

const VERDICT_TONE = { allow: "success", check: "warning", block: "danger" } as const;
export const verdictLabel = (v: Verdict) => VERDICT_SHORT[v.code] ?? VERDICT_LABEL[v.level];
export const VerdictBadge = ({ value }: { value: Verdict }) => <Badge size="lg" dot tone={VERDICT_TONE[value.level]}>{verdictLabel(value)}</Badge>;

/** 받는 곳 구분 — 후보 · 영업할 곳 · 발주처 */
export const whoText = (p: Pick<PlaceRow, "clientId" | "lead">) => (!p.clientId ? "후보" : p.lead ? "영업할 곳" : "발주처");

/** 한 곳에 주소가 여럿이면 가장 풀린 판정을 앞세운다 — 어느 주소인지는 상세에서 */
export function placeVerdict(p: PlaceRow | undefined, campaignId?: string): Verdict | null {
  const list = (p?.emails ?? []).map((e) => (campaignId ? e.byCampaign[campaignId] ?? e.verdict : e.verdict));
  return list.find((v) => v.level === "allow") ?? list.find((v) => v.level === "check") ?? list[0] ?? null;
}

export const Legal = ({ className }: { className?: string }) => (
  <p className={cn("text-[13px] leading-relaxed text-nd-fg-3", className)}>메일 판정은 업무 실수를 줄이는 장치이며 법률 판단이 아닙니다. 애매하면 보내지 말고 확인해 주세요.</p>
);

export const personOf = (email: string | undefined, members: { name: string; email?: string }[]) =>
  !email ? "" : members.find((m) => m.email?.toLowerCase() === email.toLowerCase())?.name ?? email;

export function MemberSelect({ value, onChange, size = "sm", className, ariaLabel, emptyLabel = "담당자 없음" }: { emptyLabel?: string; value?: string; onChange: (id: string | undefined) => void; size?: "sm" | "md"; className?: string; ariaLabel?: string }) {
  const { members } = useAppData();
  return (
    <Select size={size} className={className} aria-label={ariaLabel} value={value ?? ""} onChange={(e) => onChange(e.target.value || undefined)}>
      <option value="">{emptyLabel}</option>
      {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
    </Select>
  );
}

export function CopyButton({ text, label = "복사" }: { text: string; label?: string }) {
  const toast = useToast();
  return (
    <Button
      size="sm"
      variant="secondary"
      icon={Copy}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          toast.success("복사했습니다.");
        } catch {
          toast.error("복사하지 못했습니다. 주소를 직접 골라 복사해 주세요.");
        }
      }}
    >
      {label}
    </Button>
  );
}

export const Section = ({ title, hint, action, children, className }: { title: ReactNode; hint?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) => (
  <section className={cn("border-t border-nd-line pt-5 first:border-t-0 first:pt-0", className)}>
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-[15px] font-semibold text-nd-fg">
        {title}
        {hint && <span className="ml-2 text-[13px] font-normal text-nd-fg-3">{hint}</span>}
      </h3>
      {action}
    </div>
    {children}
  </section>
);

export const dayText = (d: string | undefined, today: string) => (d ? shortDate(d, today) : "날짜 미정");

/** 프로젝트 화면 — 어느 시즌 영업 캠페인에서 온 일인가 */
export function ProjectCampaignSelect({ projectId, outreachId, onChanged }: { projectId: string; outreachId?: string; onChanged: () => void | Promise<void> }) {
  const toast = useToast();
  const [list, setList] = useState<{ id: string; code: string; season: string }[]>([]);
  const [value, setValue] = useState(outreachId ?? "");
  useEffect(() => setValue(outreachId ?? ""), [outreachId]);
  useEffect(() => {
    let alive = true;
    fetchCampaignOptions().then((r) => alive && setList(r.campaigns)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  // 캠페인이 하나도 없으면 고를 것이 없다
  if (!list.length && !outreachId) return null;
  return (
    <Select
      className="max-w-[16rem]"
      aria-label="시즌 영업 캠페인"
      value={value}
      onChange={async (e) => {
        const next = e.target.value;
        const before = value;
        setValue(next);
        try {
          await linkProjectCampaign(projectId, next || null);
          await onChanged();
        } catch (err) {
          setValue(before);
          toast.error(err instanceof Error ? err.message : "연결하지 못했습니다.");
        }
      }}
    >
      <option value="">시즌 영업 아님</option>
      {!list.some((c) => c.id === value) && value && <option value={value}>{value}</option>}
      {list.map((c) => <option key={c.id} value={c.id}>{c.code} {c.season}</option>)}
    </Select>
  );
}
