import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { adminDb } from "@/lib/neander/server/admin";
import { NEANDER_COL } from "@/lib/neander/collections";
import { syncMailbox } from "@/lib/neander/mail/server/sync";
import { indexClientMail } from "@/lib/neander/clients/server/mail-index";

// ============================================================
//  발주처 주기 실행 — 매일 아침 (vercel.json)
// ------------------------------------------------------------
//  ERP 메일함은 누군가 메일 화면을 열어야 새 메일을 받아 온다(mail/server/sync.ts). 아무도 안 열면
//  발주처 소통 기록이 비어 보이므로, 팀 공용 계정만 여기서 한 번 받아 오고 메일 색인을 잇는다.
//  개인 계정은 비밀번호 주인이 화면을 열 때 받는다 — 남의 계정을 서버가 두드리지 않는다.
//  Authorization: Bearer <CRON_SECRET>
// ============================================================
export const dynamic = "force-dynamic";
export const maxDuration = 120;

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

export async function GET(req: Request) {
  const expected = (process.env.CRON_SECRET ?? "").trim();
  if (!expected) return NextResponse.json({ error: "CRON_SECRET 이 설정되지 않았습니다." }, { status: 503 });
  const header = req.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token || !safeEqual(token, expected)) return NextResponse.json({ error: "주기 실행 토큰이 올바르지 않습니다." }, { status: 401 });

  const db = adminDb();
  const synced: string[] = [];
  const errors: string[] = [];
  const team = await db.collection(NEANDER_COL.mailAccounts).where("team", "==", true).get();
  for (const d of team.docs) {
    try {
      await syncMailbox(db, d.id, { force: true });
      synced.push(String(d.data().address ?? d.id));
    } catch (e) {
      errors.push(`${d.data().address ?? d.id}: ${e instanceof Error ? e.message : "실패"}`);
    }
  }
  let total = 0;
  let more = true;
  const started = Date.now();
  while (more && Date.now() - started < 60_000) {
    const r = await indexClientMail(db, { budgetMs: 20_000 });
    total += r.added;
    more = r.more;
  }
  return NextResponse.json({ ok: true, synced, errors, indexed: total, more });
}
