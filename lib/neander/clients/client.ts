// 발주처 — 브라우저 쪽 요청 (팀원 모두 · 서버는 app/api/neander/clients)
import { getNeanderAuth } from "@/lib/neander/firebase";
import type { ClientDoc, ClientInput, ClientLog, ClientTemplate, TemplateFile, TimelineItem, DueItem } from "./model";
import type { Candidate, ClientRow, DueRow, LeadRow, ProjectLite, QuoteLite, SentFile, UnlinkedProject } from "./server/service";
import type { MailAccountChoice } from "./server/outreach";

const URL_ = "/api/neander/clients";

async function headers(): Promise<HeadersInit> {
  const user = getNeanderAuth().currentUser;
  if (!user) throw new Error("로그인이 필요합니다.");
  return { Authorization: `Bearer ${await user.getIdToken()}`, "Content-Type": "application/json" };
}

async function readError(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: string };
    return body.error || `요청이 실패했습니다 (HTTP ${res.status})`;
  } catch {
    return `요청이 실패했습니다 (HTTP ${res.status})`;
  }
}

async function get<T>(query: string): Promise<T> {
  const res = await fetch(`${URL_}?${query}`, { headers: await headers(), cache: "no-store" });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

async function act<T = { ok: true }>(action: string, body: Record<string, unknown> = {}, url = URL_): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: await headers(), body: JSON.stringify({ action, ...body }) });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export interface ClientList {
  clients: ClientRow[];
  leads: LeadRow[];
  due: DueRow[];
  unlinked: UnlinkedProject[];
  candidates: Candidate[];
  financeAccess: boolean;
  indexing: { added: number; more: boolean };
}

export interface ClientDetailView {
  client: ClientDoc & { hiddenSections?: number };
  projects: ProjectLite[];
  quotes: QuoteLite[];
  timeline: TimelineItem[];
  due: DueItem[];
  files: SentFile[];
  stats: { projects: number; won: number; lost: number; open: number; rate: number | null; contractSum?: number; quotedSum?: number; lastContact?: string };
  keys: string[];
  accounts: MailAccountChoice[];
  templates: ClientTemplate[];
  financeAccess: boolean;
}

export interface ClientOption {
  id: string;
  name: string;
  kind: ClientDoc["kind"];
  aliases?: string[];
}

export const fetchClientList = () => get<ClientList>("view=list");
export const fetchClient = (id: string) => get<ClientDetailView>(`id=${encodeURIComponent(id)}`);
export const fetchClientDue = () => get<{ due: DueRow[] }>("view=due");
export const fetchClientOptions = () => get<{ clients: ClientOption[] }>("view=options");
export const fetchTemplates = () => get<{ templates: ClientTemplate[] }>("view=templates");

export const createClient = (patch: Partial<ClientInput>) => act<{ id: string }>("save", { patch });
export const saveClient = (id: string, patch: Partial<ClientInput>) => act<{ ok: true; updatedAt: number }>("save", { id, patch });
export const deleteClient = (id: string) => act<{ ok: true; unlinked: number }>("delete", { id });
/** 영업할 곳 → 발주처 (영업할 곳 목록에서는 빠진다) */
export const promoteLead = (id: string) => act("lead.promote", { id });
/** clientId: 발주처 id · 「-」(발주처 없음) · null(연결 풀기) */
export const linkProjects = (projectIds: string[], clientId: string | null) => act("link", { projectIds, clientId });
export const addClientLog = (id: string, log: Partial<ClientLog>) => act<{ ok: true; log: ClientLog }>("log.add", { id, log });
export const removeClientLog = (id: string, logId: string) => act("log.remove", { id, logId });
export const createFromCandidate = (c: { email: string; name?: string; company?: string; phone?: string; clientId?: string }) => act<{ id: string }>("candidate.create", c);
export const dismissCandidate = (email: string) => act("candidate.dismiss", { email });
export const createClientDraft = (input: { clientId: string; contactIds?: string[]; templateId?: string; acct: string }) => act<{ acct: string; id: string }>("draft", input);
export const refreshClientMail = () => act<{ ok: true; indexing: { added: number; more: boolean }; errors: string[] }>("mail.refresh");
export const saveTemplate = (template: Partial<ClientTemplate>) => act<{ template: ClientTemplate }>("template.save", { template });
export const deleteTemplate = (id: string) => act("template.delete", { id });

/** 메일 화면에서 그 초안을 바로 연다 */
export const draftHref = (acct: string, id: string) => `/neander/mail?acct=${encodeURIComponent(acct)}&box=drafts&id=${encodeURIComponent(id)}`;

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** 서식 첨부 올리기 — 메일 첨부처럼 조각으로 (진행률 0~1) */
export async function uploadTemplateFile(file: File, onProgress?: (p: number) => void): Promise<TemplateFile> {
  const url = `${URL_}/template-file`;
  const type = file.type || "application/octet-stream";
  const { id, partBytes, parts } = await act<{ id: string; partBytes: number; parts: number }>("create", { name: file.name, type, size: file.size }, url);
  let done = 0;
  const one = async (n: number) => {
    const buf = await file.slice(n * partBytes, (n + 1) * partBytes).arrayBuffer();
    await act("part", { id, n, base64: toBase64(buf) }, url);
    done++;
    onProgress?.(done / parts);
  };
  for (let n = 0; n < parts; n += 3) await Promise.all([n, n + 1, n + 2].filter((i) => i < parts).map(one));
  await act("done", { id }, url);
  return { id, name: file.name, type, size: file.size };
}
