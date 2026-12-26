import { cookie, sameOrigin } from "@/lib/neander/shorts/hub/server/gl";

// AI STUDIO 홈 — 업체 관리 사이트 로그인 값(쿠키)만 지운다. ERP 로그인은 그대로.
export function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: "허용되지 않은 요청입니다." }, { status: 403 });
  return Response.json({ ok: true }, { headers: { "set-cookie": cookie(null, req) } });
}
