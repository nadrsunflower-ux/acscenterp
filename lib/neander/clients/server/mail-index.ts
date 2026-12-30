import "server-only";

// ============================================================
//  발주처 소통 기록용 메일 색인
// ------------------------------------------------------------
//  메일은 계정마다 · 메일함마다 하위 컬렉션에 흩어져 있어(mail/server/store.ts) 「이 주소와
//  주고받은 메일」을 한 번에 찾을 수 없다. 그래서 받은 · 보낸 메일 한 통마다 색인 한 줄을
//  neander_client_mail 에 둔다 — 상대 주소와 회사 도메인을 peers 배열에 넣어
//  array-contains-any 로 찾는다(단일 필드 자동 색인이라 색인 게시가 필요 없다).
//
//    읽는 자리   계정마다 inbox · sent 의 createdAt(ERP 에 들어온 때) 오름차순 — 커서 다음부터
//    언제        발주처 화면을 열 때(시간 한도 안에서 조금씩) · 매일 아침 주기 실행
//    보이는 사람 팀 공용 계정의 메일은 팀원 모두 · 개인 계정의 메일은 그 계정 주인만 (visibleTo)
//
//  메일을 지우거나 옮겨도 색인 줄은 남는다 — 소통 「기록」 이라서다. 누르면 원래 자리로 가는데
//  지웠으면 메일 화면이 「없음」 을 보인다.
// ============================================================

import { createHash } from "node:crypto";
import type { Firestore } from "firebase-admin/firestore";
import { NEANDER_COL } from "@/lib/neander/collections";
import { boxRef, userOf, type MailAccountDoc } from "@/lib/neander/mail/server/store";
import { unpackBody } from "@/lib/neander/mail/server/parse";
import type { MailAddr } from "@/lib/neander/mail/types";
import { INQUIRY_SUBJECT, normEmail, parseInquiry, peersOfAddresses, type InquiryInfo } from "../model";

export interface ClientMailEntry {
  /** 메일 계정 키 */
  acct: string;
  /** 계정 주인 (ERP 이메일) */
  user: string;
  /** 팀 공용 계정의 메일 — 모두에게 보인다 */
  team: boolean;
  box: "inbox" | "sent";
  /** 메일 문서 id */
  id: string;
  messageId?: string;
  date: number;
  subject: string;
  from: MailAddr;
  to: MailAddr[];
  snippet: string;
  files: string[];
  peers: string[];
  dir: "in" | "out";
  inquiry?: InquiryInfo;
  /** 시즌 영업 캠페인 메일의 보낸 기록 id */
  outreach?: string;
  indexedAt: number;
}

const BOXES = ["inbox", "sent"] as const;
const BATCH = 300;

const entryId = (acct: string, box: string, id: string) => createHash("sha256").update(`${acct}|${box}|${id}`).digest("base64url").slice(0, 28);
const cursorId = (acct: string) => createHash("sha256").update(acct).digest("base64url").slice(0, 28);

const clean = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const addr = (a: unknown): MailAddr | null => {
  const r = a as MailAddr | undefined;
  if (!r?.address) return null;
  return r.name ? { name: String(r.name).slice(0, 80), address: normEmail(r.address) } : { address: normEmail(r.address) };
};

/** 우리 쪽 주소 — 모든 메일 계정 주소 + 외부 메일 주소 */
function ownAddressesOf(accounts: MailAccountDoc[]): Set<string> {
  const s = new Set<string>();
  for (const a of accounts) {
    if (a.address) s.add(normEmail(a.address));
    for (const x of a.externals ?? []) if (x.address) s.add(normEmail(x.address));
  }
  return s;
}

export async function readAccounts(db: Firestore): Promise<MailAccountDoc[]> {
  const snap = await db.collection(NEANDER_COL.mailAccounts).get();
  return snap.docs.map((d) => ({ ...(d.data() as MailAccountDoc), owner: d.id }));
}

/**
 * 새로 들어온 메일을 색인에 더한다. budgetMs 를 넘기면 멈추고 다음 번에 잇는다.
 * 돌려주는 값: 이번에 더한 줄 수 · 아직 남았는지.
 */
export async function indexClientMail(db: Firestore, opts: { budgetMs?: number } = {}): Promise<{ added: number; more: boolean }> {
  const started = Date.now();
  const budget = opts.budgetMs ?? 8_000;
  const accounts = await readAccounts(db);
  const own = ownAddressesOf(accounts);
  // 팀원 로그인 주소(구글)도 우리 쪽이다 — 팀원이 사이트를 시험하며 낸 문의가 고객으로 잡히지 않게
  for (const d of (await db.collection(NEANDER_COL.memberEmails).get()).docs) own.add(normEmail(d.id));
  let added = 0;
  let more = false;

  for (const acc of accounts) {
    const cref = db.collection(NEANDER_COL.clientMailCursor).doc(cursorId(acc.owner));
    const cur = ((await cref.get()).data() ?? {}) as { acct?: string; inbox?: number; sent?: number };
    for (const box of BOXES) {
      if (Date.now() - started > budget) {
        more = true;
        break;
      }
      const after = cur[box] ?? 0;
      const snap = await boxRef(db, acc.owner, box).where("createdAt", ">", after).orderBy("createdAt").limit(BATCH).get();
      if (snap.empty) continue;
      if (snap.size === BATCH) more = true;
      let last = after;
      const writer = db.batch();
      for (const d of snap.docs) {
        const m = d.data();
        last = Math.max(last, Number(m.createdAt) || last);
        const from = addr(m.from);
        const to = [...(m.to ?? []), ...(m.cc ?? [])].map(addr).filter((x): x is MailAddr => !!x);
        const replyTo = (m.replyTo ?? []).map(addr).filter((x: MailAddr | null): x is MailAddr => !!x);
        const peers = peersOfAddresses([from?.address, ...to.map((x) => x.address), ...replyTo.map((x: MailAddr) => x.address)], own);
        const subject = String(m.subject ?? "").slice(0, 300);
        // 사이트 알림 메일 — 본문 「키: 값」 줄에 고객이 적은 회사 · 연락처가 있다.
        // 사이트가 공용 Gmail 에서 자기 자신에게 보내 보낸메일함에도 사본이 있다 — 어느 쪽이든 「고객이 보낸 것(받음)」 이다
        let inquiry: InquiryInfo | undefined;
        if (INQUIRY_SUBJECT.test(subject)) {
          const body = unpackBody(m.body as Buffer | undefined);
          inquiry = parseInquiry(subject, body.text ?? "");
          if (inquiry?.email && own.has(inquiry.email)) inquiry = { ...inquiry, email: undefined };
          if (inquiry?.email && !peers.includes(inquiry.email)) peers.push(...peersOfAddresses([inquiry.email], own));
        }
        if (!peers.length) continue;
        const entry: ClientMailEntry = {
          acct: acc.owner,
          user: userOf(acc),
          team: !!acc.team,
          box,
          id: d.id,
          messageId: typeof m.messageId === "string" ? m.messageId.slice(0, 300) : undefined,
          date: Number(m.date) || Number(m.createdAt) || 0,
          subject,
          from: from ?? { address: "" },
          to: to.slice(0, 6),
          snippet: String(m.snippet ?? "").slice(0, 200),
          files: (m.attachments ?? []).map((a: { name?: string }) => String(a?.name ?? "")).filter(Boolean).slice(0, 20),
          peers: [...new Set(peers)].slice(0, 40),
          dir: inquiry ? "in" : box === "sent" ? "out" : "in",
          inquiry,
          outreach: box === "sent" && typeof m.outreach === "string" ? m.outreach : undefined,
          indexedAt: Date.now(),
        };
        writer.set(db.collection(NEANDER_COL.clientMail).doc(entryId(acc.owner, box, d.id)), clean(entry));
        added++;
      }
      await writer.commit();
      cur[box] = last;
      await cref.set({ acct: acc.owner, [box]: last }, { merge: true });
    }
    // 계정이 바뀌어 팀 공용으로 됐거나 풀렸으면 — 그 계정 줄의 team 을 맞춘다 (드물다)
  }
  return { added, more };
}

/** 이 사람이 볼 수 있는 색인 줄인가 */
export const visibleTo = (e: Pick<ClientMailEntry, "team" | "user">, viewer: string) => e.team || e.user === viewer;

/** 열쇠(주소 · 「@도메인」)로 색인 줄을 찾는다 — array-contains-any 는 한 번에 30개까지 */
export async function findClientMail(db: Firestore, keys: string[], viewer: string): Promise<ClientMailEntry[]> {
  const out = new Map<string, ClientMailEntry>();
  for (let i = 0; i < keys.length; i += 30) {
    const part = keys.slice(i, i + 30);
    if (!part.length) continue;
    const snap = await db.collection(NEANDER_COL.clientMail).where("peers", "array-contains-any", part).get();
    for (const d of snap.docs) {
      const e = d.data() as ClientMailEntry;
      if (visibleTo(e, viewer)) out.set(d.id, e);
    }
  }
  return dedupe([...out.values()]);
}

/** 같은 메일이 여러 계정에 들어온 것(같은 ok@ 를 둘이 연결 등)을 하나로 — messageId, 없으면 제목+날짜 */
export function dedupe(list: ClientMailEntry[]): ClientMailEntry[] {
  const seen = new Map<string, ClientMailEntry>();
  for (const e of list.sort((a, b) => Number(b.team) - Number(a.team))) {
    const k = e.messageId ? `m:${e.messageId}` : `s:${e.subject}|${Math.round(e.date / 60_000)}|${e.dir}`;
    if (!seen.has(k)) seen.set(k, e);
  }
  return [...seen.values()];
}

/** 모든 색인 줄 (목록 화면의 「마지막 연락」 · 새 후보) — 본문 없이 가벼운 칸만 */
export async function readAllClientMail(db: Firestore, viewer: string): Promise<ClientMailEntry[]> {
  const snap = await db
    .collection(NEANDER_COL.clientMail)
    .select("acct", "user", "team", "box", "id", "messageId", "date", "subject", "from", "peers", "dir", "inquiry")
    .get();
  return dedupe(snap.docs.map((d) => d.data() as ClientMailEntry).filter((e) => visibleTo(e, viewer)));
}
