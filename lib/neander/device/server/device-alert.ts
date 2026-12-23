// ============================================================
//  매장 기기 문제 → 노션 「기기알림」 표 + 폰 알림 (서버 전용)
// ------------------------------------------------------------
//  api/neander/device/alert 가 부른다 — acscent 사이트(www.acscent.co.kr)가 매장에 둔 우리 기기
//  (펀그라운드 별내 체험기 등)의 꺼짐 · 카메라 · 프린터 · 인쇄 실패 · 결과 만들기 실패를 보낸다
//  (acscent 저장소 src/lib/device-remote/alerts.ts — 무엇을 언제 알릴지는 거기서 정한다).
//    ① neander_device_alerts 에 한 건
//    ② 노션 「재무알림」 페이지 아래 「기기알림」 표 — 처음 한 번 만든다. 한 건 = 한 줄
//       (원격 관리 칸을 누르면 그 기기의 원격 관리 화면이 열린다 · 「확인함」 체크)
//    ③ 그 줄에 받는 사람 @멘션 댓글 — 노션 앱이 폰으로 알림을 띄운다
//
//  노션 연결 · 표를 둘 페이지는 재무 알림의 것을 그대로 쓴다(NOTION_MONEY_TOKEN · sms-feed.notionPage).
//  받는 사람: neander_fin_settings/device-alert 의 recipients(노션 계정 메일), 없으면 돈 나가는 날의 recipients
//  (API 키 알림과 같은 사람). 끄려면 같은 문서 enabled=false. 메일은 코드에 적지 않는다(공개 저장소).
//  열쇠: 같은 문서 tokenHash(sha256) — scripts/neander/device-alert-token.ts 로 정한다.
//
//  노션이 실패해도 저장은 끝났다 — notify.state=failed 로 두고, 다음 알림 때 하루 안의 실패분을 다시 보낸다.
// ============================================================

/* eslint-disable @typescript-eslint/no-explicit-any */

import { createHash, randomUUID, timingSafeEqual } from "crypto";
import type { DocumentReference, Firestore } from "firebase-admin/firestore";
import { NEANDER_COL } from "@/lib/neander/collections";
import { NotionArchiveError, parseNotionPageId } from "@/lib/neander/notion/archive-client";
import { moneyCall, moneyToken, notifyMention, recipientIds } from "@/lib/neander/finance/server/money-calendar";

const DOC = "device-alert";
const RETRY_WINDOW_MS = 24 * 3600_000;
const RETRY_MAX = 5;
const RETRY_QUIET_MS = 2 * 60_000;

// screen = 화면 · 송출(2026-12-23 — acscent 사무실 상황판의 사이니지 화면 · 터치 화면 연결)
export const DEVICE_ALERT_KINDS = ["offline", "camera", "printer", "print-fail", "api-fail", "screen", "test"] as const;
export type DeviceAlertKind = (typeof DEVICE_ALERT_KINDS)[number];
const KIND_LABEL: Record<DeviceAlertKind, string> = {
  offline: "꺼짐",
  camera: "카메라",
  printer: "프린터",
  "print-fail": "인쇄 실패",
  "api-fail": "결과 만들기 실패",
  screen: "화면 · 송출",
  test: "시험",
};

interface TableRef {
  databaseId: string;
  dataSourceId: string;
  url?: string | null;
}
interface SettingsDoc {
  enabled?: boolean;
  tokenHash?: string;
  recipients?: string[];
  table?: TableRef;
  userIds?: string[];
  userKey?: string;
}
export interface DeviceAlertInput {
  device: string;
  deviceLabel: string;
  kind: DeviceAlertKind;
  state: "problem" | "resolved";
  title: string;
  message: string;
  link: string | null;
  at: number;
}
export interface DeviceAlertDoc extends DeviceAlertInput {
  createdAt: number;
  notify?: { state: "row" | "sent" | "logged" | "failed"; pageId?: string; mode?: string | null; at: number; tries: number; error?: string | null };
}

const text = (s: string) => [{ type: "text", text: { content: s.slice(0, 1900) } }];
const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
const settingsRef = (db: Firestore) => db.collection(NEANDER_COL.finSettings).doc(DOC);

const TABLE = {
  title: "기기알림",
  emoji: "🖥️",
  properties: {
    이름: { title: {} },
    시각: { date: {} },
    기기: { select: {} },
    종류: { select: {} },
    상태: { select: { options: [{ name: "문제", color: "red" }, { name: "해결", color: "green" }] } },
    내용: { rich_text: {} },
    "원격 관리": { url: {} },
    확인함: { checkbox: {} },
  },
};

/** 열쇠가 맞나 — tokenHash 가 없거나 꺼져 있으면 늘 아니다 */
export async function deviceAlertTokenOk(db: Firestore, token: string): Promise<boolean> {
  if (!token) return false;
  const snap = await settingsRef(db).get();
  const want = snap.exists ? String(snap.get("tokenHash") ?? "") : "";
  if (!/^[a-f0-9]{64}$/.test(want) || snap.get("enabled") === false) return false;
  const a = Buffer.from(sha(token), "hex");
  const b = Buffer.from(want, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** 들어온 본문을 다듬는다 — 모양이 틀리면 null */
export function parseDeviceAlert(raw: unknown): DeviceAlertInput | null {
  if (!raw || typeof raw !== "object") return null;
  const v = raw as Record<string, unknown>;
  const s = (x: unknown, max: number) => (typeof x === "string" ? x.trim().slice(0, max) : "");
  const device = s(v.device, 24);
  const kind = v.kind as DeviceAlertKind;
  if (!/^[a-z0-9-]{2,24}$/.test(device) || !DEVICE_ALERT_KINDS.includes(kind)) return null;
  const title = s(v.title, 120);
  if (!title) return null;
  const at = typeof v.at === "number" && Number.isFinite(v.at) && Math.abs(v.at - Date.now()) < 3 * 86400_000 ? v.at : Date.now();
  const link = s(v.link, 300);
  return {
    device,
    deviceLabel: s(v.deviceLabel, 60) || device,
    kind,
    state: v.state === "resolved" ? "resolved" : "problem",
    title,
    message: s(v.message, 1200),
    link: /^https:\/\//.test(link) ? link : null,
    at,
  };
}

export async function saveDeviceAlert(db: Firestore, input: DeviceAlertInput): Promise<string> {
  const id = `${input.at}-${randomUUID().slice(0, 8)}`;
  await db.collection(NEANDER_COL.deviceAlerts).doc(id).set({ ...input, createdAt: Date.now() } satisfies DeviceAlertDoc);
  return id;
}

interface Ctx {
  db: Firestore;
  parentPage?: string;
  table?: TableRef;
  userIds: string[];
  off?: string;
}

async function loadCtx(db: Firestore): Promise<Ctx> {
  const [s, feed, money] = await Promise.all([
    settingsRef(db).get(),
    db.collection(NEANDER_COL.finSettings).doc("sms-feed").get(),
    db.collection(NEANDER_COL.finSettings).doc("money-calendar").get(),
  ]);
  const d = (s.data() ?? {}) as SettingsDoc;
  const f = feed.data() ?? {};
  const m = money.data() ?? {};
  const off = !moneyToken() ? "노션 연결 토큰(NOTION_MONEY_TOKEN)이 없습니다." : undefined;
  const parentPage = String(f.notionPage ?? m.notionPage ?? "") || undefined;
  if (off) return { db, parentPage, table: d.table, userIds: [], off };
  const emails = (Array.isArray(d.recipients) && d.recipients.length ? d.recipients : Array.isArray(m.recipients) ? m.recipients : [])
    .map((e: unknown) => String(e).trim().toLowerCase())
    .filter((e: string) => e.includes("@"));
  const userKey = [...emails].sort().join(",");
  let userIds = Array.isArray(d.userIds) ? d.userIds.map(String) : [];
  if (d.userKey !== userKey || !Array.isArray(d.userIds)) {
    userIds = emails.length ? (await recipientIds(emails)).ids : [];
    await settingsRef(db).set({ userIds, userKey }, { merge: true });
  }
  return { db, parentPage, table: d.table, userIds };
}

/** 재무알림 페이지 아래 「기기알림」 표 — 처음 한 번 만든다 */
async function ensureTable(ctx: Ctx): Promise<TableRef> {
  if (ctx.table?.dataSourceId) return ctx.table;
  const parent = parseNotionPageId(ctx.parentPage ?? "");
  if (!parent) throw new NotionArchiveError(0, "알림 표를 둘 노션 페이지(sms-feed.notionPage)가 없습니다.");
  const created = await moneyCall<any>("POST", "/databases", {
    parent: { type: "page_id", page_id: parent },
    title: text(TABLE.title),
    icon: { type: "emoji", emoji: TABLE.emoji },
    initial_data_source: { properties: TABLE.properties },
  });
  const dataSourceId: string | undefined = created?.data_sources?.[0]?.id;
  if (!dataSourceId) throw new NotionArchiveError(0, "노션이 표를 만들었지만 데이터 소스 id 를 돌려주지 않았습니다.");
  const table: TableRef = { databaseId: created.id, dataSourceId, url: created.url ?? null };
  await settingsRef(ctx.db).set({ table }, { merge: true });
  ctx.table = table;
  return table;
}

const headline = (x: DeviceAlertInput) => (x.state === "resolved" ? "✅ 기기 문제 해결" : x.kind === "test" ? "🧪 기기 알림 시험" : "🚨 매장 기기 문제");

type NotifyState = "sent" | "logged";

async function sendOne(ctx: Ctx, ref: DocumentReference, x: DeviceAlertDoc): Promise<NotifyState> {
  const tries = (Number(x.notify?.tries) || 0) + 1;
  try {
    let pageId = x.notify?.pageId;
    if (!pageId) {
      const table = await ensureTable(ctx);
      const page = await moneyCall<any>("POST", "/pages", {
        parent: { type: "data_source_id", data_source_id: table.dataSourceId },
        properties: {
          이름: { title: text(x.title) },
          시각: { date: { start: new Date(x.at).toISOString() } },
          기기: { select: { name: x.deviceLabel.slice(0, 90).replace(/,/g, " ") } },
          종류: { select: { name: KIND_LABEL[x.kind] } },
          상태: { select: { name: x.state === "resolved" ? "해결" : "문제" } },
          내용: { rich_text: text(x.message) },
          "원격 관리": { url: x.link },
        },
      });
      pageId = String(page.id);
      await ref.set({ notify: { state: "row", pageId, at: Date.now(), tries } }, { merge: true });
    }
    const message = `${x.title} — ${x.message}`;
    const mode = ctx.userIds.length
      ? await notifyMention(pageId, ctx.userIds, message, x.link ? { label: "원격 관리 열기", url: x.link } : undefined, headline(x))
      : null;
    const state: NotifyState = mode ? "sent" : "logged";
    await ref.set({ notify: { state, pageId, mode, at: Date.now(), tries, error: null } }, { merge: true });
    return state;
  } catch (e) {
    const error = e instanceof Error ? e.message.slice(0, 300) : String(e);
    await ref.set({ notify: { state: "failed", error, at: Date.now(), tries } }, { merge: true });
    throw e;
  }
}

export interface DeviceAlertNotifyResult {
  skipped?: string;
  state?: NotifyState | "failed";
  retried?: number;
  error?: string;
}

/** 방금 남긴 알림을 노션으로 보내고, 지난 하루 안에 실패한 것도 다시 보낸다. 던지지 않는다 */
export async function notifyDeviceAlert(db: Firestore, id: string): Promise<DeviceAlertNotifyResult> {
  let ctx: Ctx;
  try {
    ctx = await loadCtx(db);
  } catch (e) {
    return { state: "failed", error: e instanceof Error ? e.message : String(e) };
  }
  if (ctx.off) return { skipped: ctx.off };
  const col = db.collection(NEANDER_COL.deviceAlerts);
  const out: DeviceAlertNotifyResult = {};
  try {
    const snap = await col.doc(id).get();
    if (snap.exists) out.state = await sendOne(ctx, snap.ref, snap.data() as DeviceAlertDoc);
  } catch (e) {
    out.state = "failed";
    out.error = e instanceof Error ? e.message : String(e);
  }
  try {
    const now = Date.now();
    const stuck = await col.where("notify.state", "in", ["failed", "row"]).limit(20).get();
    let retried = 0;
    for (const d of stuck.docs) {
      if (d.id === id) continue;
      const x = d.data() as DeviceAlertDoc;
      if (now - (x.at || 0) > RETRY_WINDOW_MS || (x.notify?.tries ?? 0) >= RETRY_MAX || now - (x.notify?.at ?? 0) < RETRY_QUIET_MS) continue;
      try {
        await sendOne(ctx, d.ref, x);
        retried += 1;
      } catch {
        /* 다음 알림 때 또 */
      }
    }
    if (retried) out.retried = retried;
  } catch (e) {
    console.error("[device/alert] 다시 보내기", e);
  }
  return out;
}
