import "server-only";

// ============================================================
//  시즌 영업 — 캠페인 메일을 보내기 직전의 문지기
// ------------------------------------------------------------
//  mail/server/send.ts(바로 보내기 · 예약이 나갈 때)와 compose.ts(예약 잡기)가 부른다.
//  캠페인 메일이 아니면 아무것도 하지 않는다 — 견적 답장 같은 보통 메일의 흐름은 그대로다.
//
//  캠페인 메일인지 아는 길 셋 — 하나만 맞아도 캠페인 메일이다
//    1 화면이 보낸 표시(outreach)   2 임시보관함 초안에 남은 표시   3 본문의 수신거부 링크
//  그래서 제목의 (광고)나 링크를 지워도, 옛 화면이 표시를 빼먹어도 걸린다.
// ============================================================

import { createHash } from "node:crypto";
import type { Firestore } from "firebase-admin/firestore";
import { NEANDER_COL } from "@/lib/neander/collections";
import { normEmail } from "@/lib/neander/clients/model";
import type { MailComposeState } from "@/lib/neander/mail/types";
import { hasAdMark, tokensIn, type SendRecord } from "../model";
import { judgeAddress } from "./judge";

export class CampaignMailError extends Error {}

export const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");

export interface OutreachLink {
  address: string;
  sendId: string;
  campaignId: string;
  createdAt: number;
  createdBy: string;
  /** 수신거부를 처리한 때 */
  usedAt?: number;
}

type Outgoing = MailComposeState & { draftId?: string };

const bodyOf = (m: Outgoing) => (m.mode !== "text" && m.html ? m.html : m.text);

async function linksOf(db: Firestore, m: Outgoing): Promise<OutreachLink[]> {
  const tokens = [...new Set([...tokensIn(m.html), ...tokensIn(m.text)])].slice(0, 10);
  if (!tokens.length) return [];
  const snaps = await db.getAll(...tokens.map((t) => db.collection(NEANDER_COL.outreachLinks).doc(tokenHash(t))));
  return snaps.filter((s) => s.exists).map((s) => s.data() as OutreachLink);
}

/** 캠페인 메일이면 그 보낸 기록 id, 아니면 null */
export async function findCampaignMail(db: Firestore, owner: string, m: Outgoing): Promise<string | null> {
  if (m.outreach) return m.outreach;
  if (m.draftId) {
    const d = await db.collection(NEANDER_COL.mailAccounts).doc(owner).collection("drafts").doc(m.draftId).get();
    const tag = (d.data()?.compose as MailComposeState | undefined)?.outreach;
    if (tag) return tag;
  }
  return (await linksOf(db, m))[0]?.sendId ?? null;
}

/** 보내도 되는지 다시 본다. 어기면 CampaignMailError — 메일은 나가지 않는다 */
export async function guardCampaignMail(db: Firestore, owner: string, m: Outgoing): Promise<{ sendId: string } | null> {
  const sendId = await findCampaignMail(db, owner, m);
  if (!sendId) return null;
  const snap = await db.collection(NEANDER_COL.outreachSends).doc(sendId).get();
  if (!snap.exists) throw new CampaignMailError("이 캠페인 메일의 보낸 기록이 없습니다. 시즌 영업 화면에서 초안을 다시 만들어 주세요.");
  const send = { id: snap.id, ...snap.data() } as SendRecord;
  if (send.mail || send.status !== "planned") throw new CampaignMailError("이미 보낸 기록입니다. 다시 보내려면 시즌 영업 화면에서 2차 초안을 만들어 주세요.");

  if (!hasAdMark(m.subject)) throw new CampaignMailError("캠페인 메일은 제목이 「(광고)」 로 시작해야 합니다. 제목 맨 앞에 (광고)를 다시 넣어 주세요.");
  const people = [...new Set([...m.to, ...m.cc, ...m.bcc].map((a) => normEmail(a.address)))];
  if (people.length !== 1) throw new CampaignMailError("캠페인 메일은 한 번에 한 곳에만 보냅니다. 받는 사람을 한 명만 남겨 주세요.");
  const links = await linksOf(db, { ...m, html: undefined, text: bodyOf(m) });
  const link = links.find((l) => l.sendId === sendId);
  if (!link) throw new CampaignMailError("본문의 수신거부 링크가 없어졌습니다. 시즌 영업 화면에서 초안을 다시 만들어 주세요.");
  if (link.address !== people[0]) throw new CampaignMailError(`받는 사람이 초안을 만들 때와 다릅니다. ${people[0]} 의 초안을 시즌 영업 화면에서 따로 만들어 주세요.`);

  // 초안을 만든 뒤 수신거부가 들어왔거나 거래가 시작됐을 수 있다
  const v = await judgeAddress(db, people[0], send.campaignId, send.clientId);
  if (v.level !== "allow") throw new CampaignMailError(`지금은 이 주소에 캠페인 메일을 보낼 수 없습니다 — ${v.reason}`);
  return { sendId };
}
