import "server-only";

// ============================================================
//  AI STUDIO 홈 — GL AI STUDIO 업체 관리 사이트(gl-studio-admin) 로그인 · 읽기
// ------------------------------------------------------------
//  업체 관리 일정은 그 사이트에만 있다. ERP 로그인과 별개로 그 사이트의 이름 · 비밀번호를
//  한 번 묻고, 받은 로그인 값을 ERP 쿠키(nas_session · 홈 API 경로에만)에 담아 둔다.
//  그래서 계정이 하나이고, 그쪽에서 비밀번호를 바꾸거나 팀원을 빼면 여기서도 바로 풀린다.
//  (예전 독립 사이트 neander-ai-studio 의 src/server/gl.ts 를 옮긴 것)
// ============================================================

import type { State } from "../gl/types";
import { GL_SITE } from "../sites";

const ORIGIN = process.env.NEANDER_HUB_GL_ORIGIN ?? GL_SITE;
const THEIRS = "gls_session";
const OURS = "nas_session";
/** 쿠키는 홈 API 에만 붙는다 — ERP 의 다른 요청에 실려 다니지 않게 */
const PATH = "/api/neander/shorts/hub";
const LIFE = 60 * 86_400; // 60일

export class NeedLogin extends Error {}

const valueIn = (cookies: string, name: string) => new RegExp(`(?:^|[;,]\\s*)${name}=([\\w.-]+)`).exec(cookies)?.[1];

export function cookie(value: string | null, req: Request): string {
  const https = (req.headers.get("x-forwarded-proto") ?? new URL(req.url).protocol).startsWith("https");
  return `${OURS}=${value ?? ""}; Max-Age=${value ? LIFE : 0}; Path=${PATH}; HttpOnly; SameSite=Lax${https ? "; Secure" : ""}`;
}

export async function login(name: string, password: string): Promise<{ session: string } | { status: number; error: string }> {
  const res = await fetch(`${ORIGIN}/api/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name, password }),
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    return { status: res.status, error: body?.error ?? "로그인하지 못했습니다. 잠시 뒤 다시 해 주세요." };
  }
  const session = valueIn(res.headers.get("set-cookie") ?? "", THEIRS);
  if (!session) throw new Error("업체 관리 사이트가 로그인 값을 주지 않았습니다.");
  return { session };
}

/** 로그인이 없거나 풀렸으면 NeedLogin. renewed 는 그쪽에서 로그인 기간을 늘려 준 경우 */
export async function readGl(req: Request): Promise<{ state: State; renewed?: string }> {
  const session = valueIn(req.headers.get("cookie") ?? "", OURS);
  if (!session) throw new NeedLogin();
  const res = await fetch(`${ORIGIN}/api/state`, { headers: { cookie: `${THEIRS}=${session}` }, cache: "no-store", signal: AbortSignal.timeout(10_000) });
  if (res.status === 401) throw new NeedLogin();
  if (!res.ok) throw new Error(`gl state ${res.status}`);
  const { state } = (await res.json()) as { state: State };
  return { state, renewed: valueIn(res.headers.get("set-cookie") ?? "", THEIRS) };
}

/** 다른 사이트에서 몰래 보낸 요청을 막는다 */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  return !origin || new URL(origin).host === req.headers.get("host");
}

const tries = new Map<string, { n: number; until: number }>();
/** 한 주소에서 10분에 10번까지만 로그인해 볼 수 있다 */
export function tooMany(req: Request): boolean {
  const key = req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "local";
  const now = Date.now();
  if (tries.size > 5000) tries.clear();
  const last = tries.get(key);
  const cur = last && last.until > now ? last : { n: 0, until: now + 600_000 };
  cur.n++;
  tries.set(key, cur);
  return cur.n > 10;
}
