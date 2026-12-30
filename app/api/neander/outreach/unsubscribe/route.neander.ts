import { NextResponse } from "next/server";
import { adminDb } from "@/lib/neander/server/admin";
import { accessErrorResponse } from "@/lib/neander/server/auth";
import { unsubscribe, unsubscribeInfo } from "@/lib/neander/outreach/server/mail";

// ============================================================
//  메일 수신거부 (로그인 없음) — /neander/unsubscribe/<토큰> 화면이 부른다
// ------------------------------------------------------------
//  GET 은 보기만 한다 — 메일 보안 프로그램이 링크를 미리 열어도 처리되지 않는다.
//  POST(버튼)만 처리한다. 받는 사람은 가린 주소로만 돌려준다.
// ============================================================
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };
const fail = (e: unknown) => {
  const known = accessErrorResponse(e);
  if (known) return known;
  console.error("[outreach/unsubscribe]", e instanceof Error ? e.message : e);
  return NextResponse.json({ error: "처리하지 못했습니다. 잠시 뒤 다시 눌러 주세요. / Something went wrong. Please try again." }, { status: 500 });
};

export async function GET(req: Request) {
  try {
    return NextResponse.json(await unsubscribeInfo(adminDb(), new URL(req.url).searchParams.get("token")), { headers: NO_STORE });
  } catch (e) {
    return fail(e);
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as { token?: unknown };
    return NextResponse.json(await unsubscribe(adminDb(), body.token), { headers: NO_STORE });
  } catch (e) {
    return fail(e);
  }
}
