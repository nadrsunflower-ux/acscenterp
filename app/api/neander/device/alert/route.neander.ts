import { NextResponse } from "next/server";
import { adminDb } from "@/lib/neander/server/admin";
import { deviceAlertTokenOk, notifyDeviceAlert, parseDeviceAlert, saveDeviceAlert } from "@/lib/neander/device/server/device-alert";

// ============================================================
//  매장 기기 문제 받기 — acscent 사이트(www.acscent.co.kr)가 부른다
// ------------------------------------------------------------
//  POST /api/neander/device/alert
//    Authorization: Bearer <열쇠>   ← neander_fin_settings/device-alert.tokenHash
//    { device, deviceLabel, kind(offline|camera|printer|print-fail|api-fail|screen|test), state(problem|resolved),
//      title, message, link(원격 관리 화면), at }
//  남기고(neander_device_alerts) 노션 「기기알림」 표에 한 줄 + @멘션 댓글 (device/server/device-alert.ts).
//  노션이 실패해도 응답은 200 — 저장은 끝났고, 다음 알림 때 다시 보낸다.
// ============================================================

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const bearer = (req: Request) => {
  const h = req.headers.get("authorization") ?? "";
  return h.startsWith("Bearer ") ? h.slice(7).trim() : "";
};

export async function POST(req: Request) {
  const db = adminDb();
  if (!(await deviceAlertTokenOk(db, bearer(req)))) {
    return NextResponse.json({ error: "열쇠가 올바르지 않습니다." }, { status: 401 });
  }
  let raw: unknown;
  try {
    raw = JSON.parse((await req.text()).slice(0, 8000));
  } catch {
    return NextResponse.json({ error: "본문을 읽지 못했습니다." }, { status: 400 });
  }
  const input = parseDeviceAlert(raw);
  if (!input) return NextResponse.json({ error: "알림 모양이 맞지 않습니다." }, { status: 400 });
  const id = await saveDeviceAlert(db, input);
  const notion = await notifyDeviceAlert(db, id);
  if (notion.error) console.error("[device/alert] 노션 알림", notion.error);
  return NextResponse.json({ ok: true, id, notion: notion.state ?? notion.skipped ?? null });
}
