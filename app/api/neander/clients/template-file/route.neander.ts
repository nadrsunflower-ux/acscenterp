import { NextResponse } from "next/server";
import { adminDb } from "@/lib/neander/server/admin";
import { accessErrorResponse, requireMember } from "@/lib/neander/server/auth";
import { blobComplete, createBlob, putPart } from "@/lib/neander/mail/server/blobs";
import { BLOB_PART_BYTES } from "@/lib/neander/mail/types";
import { TEMPLATE_BLOB_OWNER } from "@/lib/neander/clients/model";

// 연락 서식 첨부 올리기 — 메일 첨부 조각 저장소를 「client-templates」 주인으로 쓴다 (팀원 모두의 서식).
// 올린 뒤 서식을 저장하면 pinned 가 돼 지워지지 않는다(outreach.ts saveTemplate). 저장하지 않으면 하루 뒤 청소된다.
export const dynamic = "force-dynamic";

const MAX_TEMPLATE_FILE = 24 * 1024 * 1024;

export async function POST(req: Request) {
  try {
    await requireMember(req);
    const db = adminDb();
    const body = (await req.json()) as { action?: string; id?: string; n?: number; base64?: string; name?: string; type?: string; size?: number };
    switch (body.action) {
      case "create": {
        const size = Number(body.size) || 0;
        if (size <= 0) throw new Error("빈 파일은 넣을 수 없습니다.");
        if (size > MAX_TEMPLATE_FILE) throw new Error("24MB 가 넘는 파일은 메일로 보내기 어렵습니다. 「메일용」 작은 파일을 넣어 주세요.");
        return NextResponse.json(await createBlob(db, TEMPLATE_BLOB_OWNER, { name: String(body.name ?? ""), type: String(body.type ?? ""), size }));
      }
      case "part": {
        const data = Buffer.from(String(body.base64 ?? ""), "base64");
        if (data.length > BLOB_PART_BYTES) throw new Error("조각이 너무 큽니다.");
        await putPart(db, TEMPLATE_BLOB_OWNER, String(body.id ?? ""), Number(body.n), data);
        return NextResponse.json({ ok: true });
      }
      case "done":
        if (!(await blobComplete(db, TEMPLATE_BLOB_OWNER, String(body.id ?? "")))) throw new Error("파일이 다 올라가지 않았습니다. 다시 넣어 주세요.");
        return NextResponse.json({ ok: true });
      default:
        throw new Error("알 수 없는 동작입니다.");
    }
  } catch (e) {
    const denied = accessErrorResponse(e);
    if (denied) return denied;
    return NextResponse.json({ error: e instanceof Error ? e.message : "알 수 없는 오류" }, { status: 400 });
  }
}
