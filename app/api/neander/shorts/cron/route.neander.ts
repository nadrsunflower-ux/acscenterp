import { NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { adminDb } from "@/lib/neander/server/admin";
import { managementKey, recordUsageNow } from "@/lib/neander/shorts/server/ai-usage";

// ============================================================
//  AI STUDIO 주기 실행 — 매일 06:30 KST (vercel.json · Authorization: Bearer <CRON_SECRET>)
// ------------------------------------------------------------
//  AI 사용료 — 오픈라우터 키 목록 · 충전 잔액을 찍어 둔다 (달별 금액의 바탕 · 화면을 안 열어도 하루 하나).
//
//  2026-12-26 — 영상 · 게시 · 소재 발굴 · 바이럴 형식 · 시장 트렌드 화면을 걷어 내면서 그 뒤에서 돌던 일
//  (예약 게시 실행기 · 업로드 조각 정리 · 밖에서 올린 게시물 · 성과 다시 읽기 · 쿠팡 리포트 · AI 레이더)과
//  cron-scout · cron-market 을 멈췄다. 쌓인 자료(Firestore)는 지우지 않았다.
// ============================================================

export const dynamic = "force-dynamic";

function safeEqual(a: string, b: string) {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

export async function GET(req: Request) {
  const expected = (process.env.CRON_SECRET ?? "").trim();
  if (!expected) return NextResponse.json({ error: "CRON_SECRET 이 설정되지 않았습니다." }, { status: 503 });
  const header = req.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token || !safeEqual(token, expected)) return NextResponse.json({ error: "주기 실행 토큰이 올바르지 않습니다." }, { status: 401 });
  const aiUsage = managementKey()
    ? await recordUsageNow(adminDb()).then((r) => `키 ${r.keys}개 · 잔액 $${r.balance}`, (e) => (e instanceof Error ? e.message.slice(0, 120) : "실패"))
    : "OPENROUTER_MANAGEMENT_KEY 가 없어 건너뜀";
  return NextResponse.json({ aiUsage });
}
