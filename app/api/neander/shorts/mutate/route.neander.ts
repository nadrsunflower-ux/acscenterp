import { adminDb } from "@/lib/neander/server/admin";
import { requireShortsUser } from "@/lib/neander/shorts/server/access";
import { deleteCoupangKeys, saveCoupangKeys, saveProfileMeta, saveYoutubeKey, verifyCoupang } from "@/lib/neander/shorts/server/profiles";
import { fail, json } from "@/lib/neander/shorts/server/http";

// AI STUDIO 저장 — 한 문으로 받고 action 으로 나눈다 (재무 mutate 와 같은 모양).
// 2026-12-26 개편 뒤에는 「연결」 화면의 내 키 · 채널 아이디만 남았다 — 언제나 요청한 사람 자신의 것.
export const dynamic = "force-dynamic";

type Body = Record<string, unknown> & { action?: string };

export async function POST(req: Request) {
  try {
    const { email } = await requireShortsUser(req);
    const db = adminDb();
    const b = (await req.json()) as Body;
    switch (b.action) {
      case "profile.saveCoupangKeys":
        return json({ profile: await saveCoupangKeys(db, email, b as never) });
      case "profile.deleteCoupangKeys":
        return json({ profile: await deleteCoupangKeys(db, email) });
      case "profile.saveMeta":
        return json({ profile: await saveProfileMeta(db, email, b as never) });
      case "profile.saveYoutubeKey":
        return json({ profile: await saveYoutubeKey(db, email, b.key) });
      case "profile.verifyCoupang":
        return json({ profile: await verifyCoupang(db, email) });
      default:
        throw new Error("알 수 없는 동작입니다.");
    }
  } catch (e) {
    return fail(e);
  }
}
