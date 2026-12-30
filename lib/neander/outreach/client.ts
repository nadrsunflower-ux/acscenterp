// 시즌 영업 — 브라우저 쪽 요청 (팀원 모두 · 서버는 app/api/neander/outreach)
import { getNeanderAuth } from "@/lib/neander/firebase";
import type { CampaignPatch, CheckItem, ConsentEvent, Method, OutreachSettings, SendRecord, SendStatus, TargetInput } from "./model";
import type { ResearchKind } from "./research";
import type { OutreachData, WeekCampaign } from "./server/service";

const URL_ = "/api/neander/outreach";

export class OutreachError extends Error {
  constructor(message: string, readonly status: number, readonly body: { same?: { id: string; name: string } }) {
    super(message);
  }
}

async function call<T>(query: string, init?: RequestInit): Promise<T> {
  const user = getNeanderAuth().currentUser;
  if (!user) throw new Error("로그인이 필요합니다.");
  const res = await fetch(`${URL_}${query}`, { cache: "no-store", ...init, headers: { Authorization: `Bearer ${await user.getIdToken()}`, "Content-Type": "application/json" } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new OutreachError(body.error || `요청이 실패했습니다 (HTTP ${res.status})`, res.status, body);
  return body as T;
}
const act = <T = { ok: true }>(action: string, body: Record<string, unknown> = {}) => call<T>("", { method: "POST", body: JSON.stringify({ action, ...body }) });

/** quick 이면 메일 확인을 건너뛴다 */
export const fetchOutreach = (quick = false) => call<OutreachData>(quick ? "?view=quick" : "");
export const fetchOutreachWeek = () => call<{ week: WeekCampaign[] }>("?view=week");
export const fetchCampaignOptions = () => call<{ campaigns: { id: string; code: string; season: string }[] }>("?view=options");

/** undefined 는 JSON 에서 사라진다 — 비운 칸을 null 로 보내야 서버가 지운다 */
const nulls = (o: object) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v === undefined ? null : v]));

export const saveCampaign = (id: string, patch: CampaignPatch) => act("campaign.save", { id, patch: nulls(patch) });
export const addCampaign = (year: number, season: string) => act<{ id: string }>("campaign.add", { year, season });
export const copyCampaigns = (ids: string[]) => act<{ made: string[]; skipped: string[] }>("campaign.copy", { ids });
export const deleteCampaign = (id: string) => act("campaign.delete", { id });

export const saveTarget = (id: string | null, patch: Partial<TargetInput>) => act<{ id?: string }>("target.save", { id, patch: nulls(patch) });
export const deleteTarget = (id: string) => act("target.delete", { id });
export const importTargets = (rows: { input: TargetInput; into: string }[], campaignId?: string) => act<{ made: number; merged: number; added: number }>("target.import", { rows, campaignId });
export const promoteTarget = (id: string, clientId?: string) => act<{ clientId: string }>("target.promote", { id, clientId });

export const addSends = (campaignId: string, places: string[], step: 1 | 2, method?: Method) => act<{ added: number; skipped: number }>("send.add", { campaignId, places, step, method });
export const saveSend = (id: string, patch: Partial<Pick<SendRecord, "method" | "assigneeId" | "memo" | "projectId" | "sentDate">>) => act("send.save", { id, patch: nulls(patch) });
export const setSendStatus = (id: string, status: SendStatus, date?: string) => act("send.status", { id, status, date });
export const removeSend = (id: string) => act("send.remove", { id });
export const draftSend = (id: string, address: string, acct: string) => act<{ acct: string; id: string }>("send.draft", { id, address, acct });

export const addConsent = (event: Partial<ConsentEvent> & { clientId?: string }) => act<{ id: string }>("consent.add", { event });
export const linkProjectCampaign = (projectId: string, outreachId: string | null) => act("project.link", { projectId, outreachId });

export const saveCheck = (id: string | null, patch: Partial<CheckItem>, year?: number) => act("check.save", { id, patch, year });
export const deleteCheck = (id: string) => act("check.delete", { id });
export const saveSettings = (patch: Partial<OutreachSettings>) => act("settings.save", { patch });

export const addResearch = (input: { kind: ResearchKind; year: number; surveyedAt: string; table?: string; data?: unknown }) => act<{ id: string }>("research.add", input);
export const confirmDate = (input: { id: string; rowId: string; confirmed: boolean; url?: string; date?: string; start?: string; end?: string }) => act("research.confirmDate", input);
