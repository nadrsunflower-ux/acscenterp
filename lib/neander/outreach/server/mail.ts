import "server-only";

// ============================================================
//  시즌 영업 — 캠페인 메일 초안 · 보낸 메일 확인 · 수신거부
// ------------------------------------------------------------
//  초안까지만 만든다. 보내기는 사람이 메일 화면에서 한 통씩 한다.
//  「보냄」 은 보낸메일함 색인(clients/server/mail-index.ts)에서 그 메일을 찾았을 때만 바뀐다.
// ============================================================

import { randomBytes } from "node:crypto";
import type { Firestore } from "firebase-admin/firestore";
import { NEANDER_COL } from "@/lib/neander/collections";
import { isEmail, kstDate, kstToday, normEmail } from "@/lib/neander/clients/model";
import { createDraftTo } from "@/lib/neander/clients/server/outreach";
import { AccessError } from "@/lib/neander/server/auth";
import { SUPPLIER_PRESETS } from "@/lib/neander/finance/supplier";
import {
  DEFAULT_POST_BASE, UNSUBSCRIBE_PATH, adFooter, applyStatus, maskEmail, withAdMark,
  type Campaign, type OutreachSettings, type SendRecord, type Sender, type Target,
} from "../model";
import type { ClientDoc } from "@/lib/neander/clients/model";
import { tokenHash, type OutreachLink } from "./guard";
import { judgeAddress } from "./judge";

export async function readSettings(db: Firestore): Promise<OutreachSettings> {
  const d = (await db.collection(NEANDER_COL.outreachMeta).doc("settings").get()).data() as Partial<OutreachSettings> | undefined;
  return { postBase: d?.postBase || DEFAULT_POST_BASE, sender: d?.sender ?? {} };
}

/** 본문 끝에 적는 보낸 곳 — 설정에 적은 값, 없으면 견적서의 (주)네안데르 공급자 칸 */
export function senderOf(settings: OutreachSettings, from: string): Sender {
  const base = SUPPLIER_PRESETS.find((p) => p.id === "neander")!.supplier;
  const s = settings.sender;
  return { name: s.name || base.name, email: s.email || from, phone: s.phone || base.phone, address: s.address || base.address };
}

/** 받는 곳의 메일 주소들 */
export function emailsOf(target: Target | undefined, client: ClientDoc | undefined): { address: string; name?: string }[] {
  const out = new Map<string, string | undefined>();
  for (const c of client?.contacts ?? []) if (c.email && isEmail(c.email)) out.set(normEmail(c.email), c.name || undefined);
  if (target?.email && !out.has(target.email)) out.set(target.email, target.contact);
  return [...out].map(([address, name]) => ({ address, name }));
}

export async function createCampaignDraft(
  db: Firestore,
  me: string,
  input: { sendId: string; address: string; acct: string; origin: string | undefined },
): Promise<{ acct: string; id: string }> {
  const sref = db.collection(NEANDER_COL.outreachSends).doc(input.sendId);
  const ssnap = await sref.get();
  if (!ssnap.exists) throw new Error("보낸 기록이 없습니다.");
  const send = { id: ssnap.id, ...ssnap.data() } as SendRecord;
  if (send.status !== "planned") throw new Error("이미 보낸 기록입니다.");
  const [csnap, tsnap, clsnap, settings] = await Promise.all([
    db.collection(NEANDER_COL.outreachCampaigns).doc(send.campaignId).get(),
    send.targetId ? db.collection(NEANDER_COL.outreachTargets).doc(send.targetId).get() : null,
    send.clientId ? db.collection(NEANDER_COL.clients).doc(send.clientId).get() : null,
    readSettings(db),
  ]);
  if (!csnap.exists) throw new Error("캠페인이 없습니다.");
  const campaign = { id: csnap.id, ...csnap.data() } as Campaign;
  const target = tsnap?.exists ? ({ id: tsnap.id, ...tsnap.data() } as Target) : undefined;
  const client = clsnap?.exists ? ({ id: clsnap.id, ...clsnap.data() } as ClientDoc) : undefined;
  const address = normEmail(input.address);
  const who = emailsOf(target, client).find((e) => e.address === address);
  if (!who) throw new Error("이 받는 곳에 적힌 메일 주소가 아닙니다.");

  // 화면의 버튼과 상관없이 여기서 다시 판정한다
  const v = await judgeAddress(db, address, campaign.id, send.clientId);
  if (v.level !== "allow") throw new AccessError(403, `메일 초안을 만들 수 없습니다 — ${v.reason}`);
  if (!input.origin) throw new Error("로컬 주소에서는 받는 사람이 열 수 있는 수신거부 링크를 만들 수 없습니다. 배포된 ERP 에서 초안을 만들어 주세요.");

  const token = randomBytes(27).toString("base64url");
  const link: OutreachLink = { address, sendId: send.id, campaignId: campaign.id, createdAt: Date.now(), createdBy: me };
  await db.collection(NEANDER_COL.outreachLinks).doc(tokenHash(token)).set(link);
  const url = `${input.origin.replace(/\/$/, "")}${UNSUBSCRIBE_PATH}${token}`;

  let subject = "";
  const draft = await createDraftTo(db, me, {
    acct: input.acct,
    templateId: campaign.templateId,
    clientName: client?.name ?? target?.name ?? "",
    to: [who.name ? { name: who.name, address } : { address }],
    finish: (d) => {
      const footer = adFooter(senderOf(settings, d.from.address), url);
      subject = withAdMark(campaign.subject || d.subject);
      return { subject, text: d.text.replace(/\s+$/, "") + footer.text, html: d.html.replace(/(<br>)+$/, "") + footer.html, outreach: send.id };
    },
  });
  const now = Date.now();
  await sref.update({ method: "mail", draft: { ...draft, address, subject, at: now, by: me }, updatedAt: now, updatedBy: me });
  return draft;
}

/** 보낸메일함 색인에서 캠페인 메일을 찾아 「보냄」 으로 바꾼다. 찾은 것만 바꾼다 */
export async function confirmSent(db: Firestore): Promise<number> {
  const waiting = (await db.collection(NEANDER_COL.outreachSends).where("status", "==", "planned").get()).docs.filter((d) => d.data().draft);
  let n = 0;
  for (let i = 0; i < waiting.length; i += 30) {
    const part = waiting.slice(i, i + 30);
    const found = await db.collection(NEANDER_COL.clientMail).where("outreach", "in", part.map((d) => d.id)).select("outreach", "date", "box").get();
    const at = new Map<string, number>();
    for (const m of found.docs) if (m.data().box === "sent") at.set(String(m.data().outreach), Number(m.data().date));
    for (const d of part) {
      const when = at.get(d.id);
      if (!when) continue;
      const changed = await db.runTransaction(async (tx) => {
        const snap = await tx.get(d.ref);
        const s = { id: snap.id, ...snap.data() } as SendRecord;
        if (s.status !== "planned" || !s.draft) return false;
        const next = applyStatus(s, "sent", { today: kstToday(), date: kstDate(when), confirmed: true });
        if (!next.ok) return false;
        const { id: _id, ...rest } = next.value;
        tx.set(d.ref, clean({ ...rest, method: "mail", mail: { address: s.draft.address, at: when }, updatedAt: Date.now() }));
        return true;
      });
      if (changed) n++;
    }
  }
  return n;
}

export const clean = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

// ---- 수신거부 (로그인 없음) ----------------------------------------------

const isToken = (t: unknown): t is string => typeof t === "string" && /^[\w-]{30,60}$/.test(t);

async function linkOf(db: Firestore, token: unknown) {
  if (!isToken(token)) throw new AccessError(404, "링크가 올바르지 않습니다. / This link is not valid.");
  const ref = db.collection(NEANDER_COL.outreachLinks).doc(tokenHash(token));
  const snap = await ref.get();
  if (!snap.exists) throw new AccessError(404, "링크를 찾지 못했습니다. / This link was not found.");
  return { ref, link: snap.data() as OutreachLink };
}

/** 열기만 — 아무것도 바꾸지 않는다. 메일 보안 프로그램이 미리 열어도 처리되지 않게 */
export async function unsubscribeInfo(db: Firestore, token: unknown): Promise<{ masked: string; done: boolean }> {
  const { link } = await linkOf(db, token);
  const refused = await db.collection(NEANDER_COL.outreachConsents).where("address", "==", link.address).where("kind", "==", "refuse").limit(1).get();
  return { masked: maskEmail(link.address), done: !refused.empty };
}

/** 버튼을 눌렀을 때 — 그 주소를 모든 캠페인에서 막는다. 두 번 눌러도 기록은 하나 */
export async function unsubscribe(db: Firestore, token: unknown): Promise<{ masked: string; done: boolean }> {
  const { ref, link } = await linkOf(db, token);
  const now = Date.now();
  await db.runTransaction(async (tx) => {
    const cur = (await tx.get(ref)).data() as OutreachLink;
    if (cur.usedAt) return;
    const sref = db.collection(NEANDER_COL.outreachSends).doc(link.sendId);
    const send = await tx.get(sref);
    tx.create(db.collection(NEANDER_COL.outreachConsents).doc(`refuse-${ref.id.slice(0, 32)}`), {
      address: link.address, kind: "refuse", date: kstDate(now), at: now, via: "메일의 수신거부 링크", sendId: link.sendId, campaignId: link.campaignId,
    });
    tx.update(ref, { usedAt: now });
    // 보낸메일함에서 이미 확인된 기록만 상태를 바꾼다. 아직이면 판정이 막는다
    if (send.exists && ["sent", "reply"].includes(String(send.data()?.status))) tx.update(sref, { status: "refused", updatedAt: now });
  });
  return { masked: maskEmail(link.address), done: true };
}
