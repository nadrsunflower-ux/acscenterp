import { accessErrorResponse, requireMember } from "@/lib/neander/server/auth";
import { cookie, login, sameOrigin, tooMany } from "@/lib/neander/shorts/hub/server/gl";

// AI STUDIO 홈 — 업체 관리 사이트(gl-studio-admin) 계정으로 로그인. 비밀번호는 그쪽에 그대로 묻고 저장하지 않는다.
export const dynamic = "force-dynamic";

const fail = (error: string, status: number) => Response.json({ error }, { status });

export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("허용되지 않은 요청입니다.", 403);
  try {
    await requireMember(req);
  } catch (e) {
    const r = accessErrorResponse(e);
    if (r) return r;
    throw e;
  }
  if (tooMany(req)) return fail("시도가 너무 많습니다. 10분 뒤에 다시 해 주세요.", 429);
  const b = (await req.json().catch(() => null)) as { name?: unknown; password?: unknown } | null;
  if (typeof b?.name !== "string" || typeof b.password !== "string") return fail("이름과 비밀번호를 적어 주세요.", 400);
  try {
    const r = await login(b.name, b.password);
    if ("error" in r) return fail(r.error, r.status);
    return Response.json({ ok: true }, { headers: { "set-cookie": cookie(r.session, req) } });
  } catch (e) {
    console.error(e);
    return fail("업체 관리 사이트에 연결하지 못했습니다. 잠시 뒤 다시 해 주세요.", 502);
  }
}
