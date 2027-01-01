import { serve } from "@/lib/neander/performance/server/mcp/protocol";
import { serverOf } from "@/lib/neander/performance/server/mcp/tools";

// ============================================================
//  성과 관리 MCP (/api/neander/performance/mcp) — 임원의 클로드 코드가 성과를 올리고 보는 자리
// ------------------------------------------------------------
//  머리말 Authorization: Bearer <PC 번호.비밀> — 화면의 「내 PC 연결」 이 PC 마다 하나씩 준다.
//  도구 목록과 안내는 공개된 코드와 같은 글이라 열쇠 없이도 답한다. 자료를 읽고 쓰는 것은 열쇠가 맞아야 한다.
//  열쇠가 틀려도 401 로 답하지 않는다 — 클로드 코드가 로그인 화면으로 넘어가 버려, 무엇을 해야 하는지 말해 줄 수 없다.
//  붙이는 법과 도구의 설명은 docs/performance-mcp.md.
// ============================================================
export const dynamic = "force-dynamic";
/** 클로드 코드는 60초까지 기다린다 — 오래 걸리는 올리기는 그 전에 끊고 이어서 부르게 한다 */
export const maxDuration = 60;

export const POST = (req: Request) => serve(req, serverOf(req));
