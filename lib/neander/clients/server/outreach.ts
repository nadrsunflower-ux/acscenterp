import "server-only";

// ============================================================
//  발주처에 연락하기 — 서식(제목 · 본문 · 첨부)으로 메일 초안을 만든다
// ------------------------------------------------------------
//  ERP 메일의 「임시보관함」 에 초안을 만들고 메일 화면이 그 초안을 바로 연다
//  (/neander/mail?acct=&box=drafts&id=). 보내기는 사람이 메일 화면에서 한다 —
//  받는 사람 · 문구를 한 번 보고 보내게. 보낸 메일은 메일 색인을 거쳐 소통 기록에 저절로 붙는다.
//
//  서식 첨부(회사소개서 · 포트폴리오 PDF)는 메일 첨부 조각 저장소에 「client-templates」 주인으로
//  pinned 상태로 둔다. 초안을 만들 때 쓰는 사람 몫으로 복사한다 — 초안을 지우면 그 복사본만 지워진다.
// ============================================================

import type { Firestore } from "firebase-admin/firestore";
import { NEANDER_COL } from "@/lib/neander/collections";
import { deleteBlobs, readBlob, saveBuffer, setPinned } from "@/lib/neander/mail/server/blobs";
import { saveDraft } from "@/lib/neander/mail/server/compose";
import { textToHtml } from "@/lib/neander/mail/server/send";
import { canUse, listUserAccounts, readAccount } from "@/lib/neander/mail/server/store";
import type { MailAddr, MailComposeState } from "@/lib/neander/mail/types";
import { TEMPLATE_BLOB_OWNER, fillTemplate, shortId, type ClientDoc, type ClientTemplate, type TemplateFile } from "../model";

export interface MailAccountChoice {
  key: string;
  address: string;
  label?: string;
  team: boolean;
}

/** 이 사람이 쓸 수 있는 메일 계정 — 초안을 만들 자리 */
export async function mailChoices(db: Firestore, me: string): Promise<MailAccountChoice[]> {
  const list = await listUserAccounts(db, me);
  return list.map((a) => ({ key: a.owner, address: a.address, label: a.label, team: !!a.team }));
}

// ---- 서식 ---------------------------------------------------------------

export async function listTemplates(db: Firestore): Promise<ClientTemplate[]> {
  const snap = await db.collection(NEANDER_COL.clientTemplates).get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as ClientTemplate).sort((a, b) => a.name.localeCompare(b.name, "ko"));
}

const s = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

export async function saveTemplate(db: Firestore, me: string, raw: Partial<ClientTemplate> & { id?: string }): Promise<ClientTemplate> {
  const name = s(raw.name, 80).trim();
  if (!name) throw new Error("서식 이름을 적어 주세요.");
  const files: TemplateFile[] = (Array.isArray(raw.files) ? raw.files : [])
    .filter((f) => f && typeof f.id === "string")
    .map((f) => ({ id: f.id, name: s(f.name, 200) || "첨부", type: s(f.type, 120) || "application/octet-stream", size: Number(f.size) || 0 }))
    .slice(0, 10);
  const total = files.reduce((a, f) => a + f.size, 0);
  if (total > 24 * 1024 * 1024) throw new Error("첨부가 모두 24MB 를 넘습니다 — 메일 서버가 받지 않을 수 있습니다. 「메일용」 작은 파일을 넣어 주세요.");
  const col = db.collection(NEANDER_COL.clientTemplates);
  const ref = raw.id ? col.doc(raw.id) : col.doc();
  const prev = raw.id ? ((await ref.get()).data() as ClientTemplate | undefined) : undefined;
  if (raw.id && !prev) throw new Error("서식이 없습니다.");
  // 빠진 첨부는 지우고 남은 첨부는 늘 잡아 둔다(하루 뒤 청소에 안 걸리게)
  const keep = new Set(files.map((f) => f.id));
  const dropped = (prev?.files ?? []).filter((f) => !keep.has(f.id)).map((f) => f.id);
  if (dropped.length) await deleteBlobs(db, TEMPLATE_BLOB_OWNER, dropped);
  await setPinned(db, TEMPLATE_BLOB_OWNER, [...keep], true);
  const doc: Omit<ClientTemplate, "id"> = {
    name,
    subject: s(raw.subject, 300),
    text: s(raw.text, 20_000),
    files,
    createdAt: prev?.createdAt ?? Date.now(),
    updatedAt: Date.now(),
    updatedBy: me,
  };
  await ref.set(doc);
  return { id: ref.id, ...doc };
}

export async function deleteTemplate(db: Firestore, id: string): Promise<void> {
  const ref = db.collection(NEANDER_COL.clientTemplates).doc(id);
  const t = (await ref.get()).data() as ClientTemplate | undefined;
  if (!t) return;
  await deleteBlobs(db, TEMPLATE_BLOB_OWNER, t.files.map((f) => f.id));
  await ref.delete();
}

// ---- 초안 ---------------------------------------------------------------

export async function createDraft(
  db: Firestore,
  me: string,
  input: { clientId: string; contactIds?: string[]; templateId?: string; acct: string },
): Promise<{ acct: string; id: string }> {
  const csnap = await db.collection(NEANDER_COL.clients).doc(input.clientId).get();
  if (!csnap.exists) throw new Error("발주처가 없습니다.");
  const client = { id: csnap.id, ...csnap.data() } as ClientDoc;
  const picked = (client.contacts ?? []).filter((c) => c.email && (!input.contactIds?.length || input.contactIds.includes(c.id)));
  return createDraftTo(db, me, {
    acct: input.acct,
    templateId: input.templateId,
    clientName: client.name,
    to: picked.map((c) => (c.name ? { name: c.name, address: c.email! } : { address: c.email! })),
  });
}

/**
 * 받는 사람을 정해 초안을 만든다 — 발주처 연락(위)과 시즌 영업(lib/neander/outreach/server/mail.ts)이 함께 쓴다.
 * finish 는 서식을 채운 제목 · 본문을 마지막으로 다듬는 자리다(광고 표시 · 수신거부 안내).
 */
export async function createDraftTo(
  db: Firestore,
  me: string,
  input: {
    acct: string;
    templateId?: string;
    clientName: string;
    to: MailAddr[];
    finish?: (d: { subject: string; text: string; html: string; from: { address: string } }) => { subject: string; text: string; html: string; outreach?: string };
  },
): Promise<{ acct: string; id: string }> {
  const acc = await readAccount(db, input.acct);
  if (!acc || !canUse(acc, me)) throw new Error("그 메일 계정을 쓸 수 없습니다. 메일 화면에서 계정을 연결해 주세요.");
  const tpl = input.templateId
    ? ((await db.collection(NEANDER_COL.clientTemplates).doc(input.templateId).get()).data() as ClientTemplate | undefined)
    : undefined;
  if (input.templateId && !tpl) throw new Error("서식이 없습니다.");

  const vars = { contact: input.to[0]?.name, client: input.clientName, sender: acc.name };
  const text = fillTemplate(tpl?.text ?? "{담당자} 님, 안녕하세요.\n네안데르입니다.\n\n", vars);
  const filled = { subject: fillTemplate(tpl?.subject ?? "[네안데르] ", vars), text, html: textToHtml(text) };
  const done = input.finish ? input.finish({ ...filled, from: { address: acc.address } }) : filled;
  // 첨부 — 서식의 것을 쓰는 사람 몫으로 복사
  const blobs = [];
  for (const f of tpl?.files ?? []) {
    const { meta, bytes } = await readBlob(db, TEMPLATE_BLOB_OWNER, f.id);
    const copy = await saveBuffer(db, me, meta.name, meta.type, bytes);
    blobs.push({ id: copy.id, name: copy.name, type: copy.type, size: copy.size });
  }
  const compose: MailComposeState = {
    to: input.to,
    cc: [],
    bcc: [],
    ...done,
    mode: "rich",
    blobs,
  };
  const draft = await saveDraft(db, input.acct, undefined, compose, me);
  return { acct: input.acct, id: draft.id };
}

export const newLogId = shortId;
