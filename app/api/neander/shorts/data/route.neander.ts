import { adminDb } from "@/lib/neander/server/admin";
import { isShortsAdmin, requireShortsUser } from "@/lib/neander/shorts/server/access";
import { listProfiles } from "@/lib/neander/shorts/server/profiles";
import { listAccounts } from "@/lib/neander/shorts/server/accounts";
import { fail, json } from "@/lib/neander/shorts/server/http";
import { integrationStatus } from "@/lib/neander/shorts/server/status";

// AI STUDIO 자료 한 벌 — 연결 · AI 사용료 화면이 쓰는 것만 (2026-12-26 개편).
//   profiles : 내 쿠팡 키 · 채널 아이디 · YouTube 검색 키 상태 (값은 끝 4자리만)
//   accounts : 내 게시 계정 — 쿠팡 채널 아이디가 어느 계정에 붙었는지 보여 주려고
//   status   : 서버 연결 상태 (환경변수가 있나 없나)
// 남은 자료는 모두 기본 프로젝트(원래 컬렉션)에 있다 — 프로젝트(space) 머리글은 보지 않는다.
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const { email } = await requireShortsUser(req);
    const db = adminDb();
    const [profiles, accounts, status] = await Promise.all([listProfiles(db, email, false), listAccounts(db, email, false), integrationStatus(db)]);
    return json({
      me: email,
      admin: isShortsAdmin(email),
      profiles,
      accounts,
      status,
    });
  } catch (e) {
    return fail(e);
  }
}
