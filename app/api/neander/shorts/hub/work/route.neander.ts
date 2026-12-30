import { accessErrorResponse, requireMember } from "@/lib/neander/server/auth";
import { dateKST } from "@/lib/neander/shorts/hub/gl/dates";
import { birthdayWork, byDate, glWork, type Work } from "@/lib/neander/shorts/hub/work";
import { readBirthday } from "@/lib/neander/shorts/hub/server/birthday";
import { cookie, NeedLogin, readGl } from "@/lib/neander/shorts/hub/server/gl";

// AI STUDIO 홈 · 류다혜 업무 관리의 일정 — 생일이벤트 + GL AI STUDIO 업체 관리.
// ERP 팀원인지 먼저 보고, 업체 관리 사이트에 로그인돼 있을 때만 일정을 내보낸다.
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const headers = new Headers({ "cache-control": "no-store" });
  try {
    await requireMember(req);
  } catch (e) {
    const r = accessErrorResponse(e);
    if (r) return r;
    throw e;
  }
  const [gl, birthday] = await Promise.allSettled([readGl(req), readBirthday()]);
  if (gl.status === "rejected") {
    if (gl.reason instanceof NeedLogin) return Response.json({ error: "업체 관리 사이트 로그인이 필요합니다.", code: "gl-login" }, { status: 401, headers });
    // 누구인지 확인할 수 없으니 생일이벤트 일정도 보여 주지 않는다
    console.error(gl.reason);
    return Response.json({ error: "업체 관리 사이트에 연결하지 못했습니다. 잠시 뒤 다시 해 주세요." }, { status: 502, headers });
  }
  const today = dateKST();
  const { state, renewed } = gl.value;
  if (renewed) headers.set("set-cookie", cookie(renewed, req));

  const parts = [glWork(state, today)];
  const failed: Work["failed"] = {};
  if (birthday.status === "fulfilled") parts.push(birthdayWork(birthday.value, today));
  else {
    console.error(birthday.reason);
    failed.birthday = "생일이벤트 일정을 불러오지 못했습니다. 지금은 GL AI STUDIO 일정만 보입니다.";
  }
  const work: Work = {
    today,
    me: state.me.name,
    items: parts.flatMap((p) => p.items).sort(byDate),
    notices: parts.flatMap((p) => p.notices),
    failed,
  };
  return Response.json(work, { headers });
}
