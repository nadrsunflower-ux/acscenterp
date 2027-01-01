import "server-only";

// ============================================================
//  MCP 규격 — 클로드 코드 같은 AI 도구가 이 서버의 도구를 부르는 약속
// ------------------------------------------------------------
//  HTTP 한 번에 JSON-RPC 하나를 받아 JSON 하나로 답한다. 이어지는 상태(세션)는 두지 않는다.
//  두 판을 함께 받는다. 새 판(2026-07-28)은 요청마다 판을 적어 보내고, 옛 판은 initialize 로 인사한 뒤에 부른다.
//  도구가 하지 못한 일은 규격의 오류가 아니라 「하지 못했다」 는 답(isError)으로 돌려준다 — AI 가 까닭을 읽고 고쳐 다시 부르게.
//  https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http
// ============================================================

export const MODERN = "2026-07-28";
export const LEGACY = ["2025-11-25", "2025-06-18", "2025-03-26"];

type Row = Record<string, unknown>;
export interface McpTool {
  name: string;
  title: string;
  description: string;
  inputSchema: Row;
  annotations: { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint?: boolean };
  /** 답이 길어도 파일로 돌리지 않고 바로 보여 줄 글자 수 — 클로드 코드만 읽는다 */
  longest?: number;
}
export interface McpPrompt {
  name: string;
  title: string;
  description: string;
  arguments?: { name: string; description: string; required?: boolean }[];
}
export interface McpServer {
  info: { name: string; title: string; version: string };
  instructions: string;
  tools: McpTool[];
  prompts: McpPrompt[];
  /** 도구 하나를 부른다 — 하지 못하면 사람이 읽을 까닭을 던진다 */
  call(name: string, args: Row): Promise<string>;
  prompt(name: string, args: Record<string, string>): string;
}

/** 규격을 어긴 요청 */
class Bad extends Error {
  constructor(readonly status: number, readonly code: number, message: string, readonly data?: unknown) {
    super(message);
  }
}
const isRow = (v: unknown): v is Row => !!v && typeof v === "object" && !Array.isArray(v);
const row = (v: unknown): Row => (isRow(v) ? v : {});
const json = (status: number, body: object) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const wrong = (id: unknown, { code, message, data }: Pick<Bad, "code" | "message" | "data">) => ({ jsonrpc: "2.0", ...(id === undefined ? {} : { id }), error: { code, message, ...(data === undefined ? {} : { data }) } });

const OWN = "io.modelcontextprotocol/";
/** 머리말에 그대로 실을 수 없는 이름은 =?base64?…?= 로 온다 */
const plain = (v: string | null) => {
  const m = /^=\?base64\?([A-Za-z0-9+/=]*)\?=$/.exec(v ?? "");
  return m ? Buffer.from(m[1], "base64").toString("utf8") : v;
};
/** 새 판은 본문의 판 · 메서드 · 이름을 머리말에도 똑같이 적어 보낸다. 다르면 받지 않는다 */
function mustAgree(req: Request, method: string, params: Row, meta: Row) {
  const asked = meta[`${OWN}protocolVersion`];
  if (typeof asked !== "string") throw new Bad(400, -32602, "Invalid params: _meta is missing io.modelcontextprotocol/protocolVersion");
  const same = (header: string, want: string) => {
    const got = plain(req.headers.get(header));
    if (got !== want) throw new Bad(400, -32020, `Header mismatch: ${header} is ${got === null ? "missing" : `'${got}'`}, body says '${want}'`);
  };
  same("MCP-Protocol-Version", asked);
  if (asked !== MODERN) throw new Bad(400, -32022, "Unsupported protocol version", { supported: [MODERN, ...LEGACY], requested: asked });
  if (!isRow(meta[`${OWN}clientCapabilities`])) throw new Bad(400, -32602, "Invalid params: _meta is missing io.modelcontextprotocol/clientCapabilities");
  same("Mcp-Method", method);
  if (method === "tools/call" || method === "prompts/get") same("Mcp-Name", String(params.name ?? ""));
}

/** 도구 목록은 누구에게나 같다 — 클로드 코드가 잠깐 기억해 두고 다시 묻지 않게 */
const KEEP = { ttlMs: 300_000, cacheScope: "public" };
const said = (text: string, isError: boolean) => ({ content: [{ type: "text", text }], isError });
/** 비워 보낸(null) 칸은 보내지 않은 것과 같다 — 안쪽까지 걷어 내고 도구에 넘긴다 */
const solid = (v: unknown): unknown => (Array.isArray(v) ? v.map(solid) : isRow(v) ? Object.fromEntries(Object.entries(v).flatMap(([k, x]) => (x === null ? [] : [[k, solid(x)]]))) : v);

async function answer(server: McpServer, method: string, params: Row, modern: boolean): Promise<Row> {
  const capabilities = { tools: {}, prompts: {} };
  switch (method) {
    case "server/discover":
      if (modern) return { supportedVersions: [MODERN, ...LEGACY], capabilities, instructions: server.instructions, ...KEEP };
      break;
    case "initialize":
      if (!modern) return { protocolVersion: LEGACY.find((v) => v === params.protocolVersion) ?? LEGACY[0], capabilities, serverInfo: server.info, instructions: server.instructions };
      break;
    case "ping":
      if (!modern) return {};
      break;
    case "tools/list":
      return { tools: server.tools.map(({ longest, ...t }) => ({ ...t, ...(longest ? { _meta: { "anthropic/maxResultSizeChars": longest } } : {}) })), ...(modern ? KEEP : {}) };
    case "prompts/list":
      return { prompts: server.prompts, ...(modern ? KEEP : {}) };
    case "tools/call": {
      const tool = server.tools.find((t) => t.name === params.name);
      if (!tool) throw new Bad(modern ? 400 : 200, -32602, `Unknown tool: ${String(params.name)}`);
      if (params.arguments !== undefined && params.arguments !== null && !isRow(params.arguments)) throw new Bad(modern ? 400 : 200, -32602, "Invalid params: arguments must be an object");
      const args = row(params.arguments);
      const odd = misfits(tool.inputSchema, args);
      if (odd.length) return said(`보낸 칸이 맞지 않아 아무것도 하지 않았습니다. 고쳐서 다시 불러 주세요.\n${odd.slice(0, 12).map((x) => `- ${x}`).join("\n")}`, true);
      try {
        return said(await server.call(tool.name, solid(args) as Row), false);
      } catch (e) {
        if (!(e instanceof Error)) throw e;
        return said(e.message, true);
      }
    }
    case "prompts/get": {
      const p = server.prompts.find((x) => x.name === params.name);
      if (!p) throw new Bad(modern ? 400 : 200, -32602, `Unknown prompt: ${String(params.name)}`);
      const args = Object.fromEntries(Object.entries(row(params.arguments)).map(([k, v]) => [k, String(v)]));
      return { description: p.description, messages: [{ role: "user", content: { type: "text", text: server.prompt(p.name, args) } }] };
    }
  }
  // 새 판은 모르는 메서드에 404 로 답한다
  throw new Bad(modern ? 404 : 200, -32601, `Method not found: ${method}`);
}

/** 요청 하나에 답한다 */
export async function serve(req: Request, server: McpServer): Promise<Response> {
  // 다른 사이트의 화면이 사용자의 브라우저를 빌려 부르지 못하게
  const origin = req.headers.get("origin");
  if (origin && (URL.canParse(origin) ? new URL(origin).host : "") !== req.headers.get("host")) return json(403, wrong(undefined, { code: -32600, message: "Forbidden origin" }));
  let sent: unknown;
  try {
    sent = await req.json();
  } catch {
    return json(400, wrong(undefined, { code: -32700, message: "Parse error" }));
  }
  const m = row(sent);
  const { id, method } = m;
  if (m.jsonrpc !== "2.0") return json(400, wrong(undefined, { code: -32600, message: "Invalid Request" }));
  // 알림과 답에는 답하지 않는다
  if (id === undefined || typeof method !== "string") return typeof method === "string" || "result" in m || "error" in m ? new Response(null, { status: 202 }) : json(400, wrong(undefined, { code: -32600, message: "Invalid Request" }));
  if (typeof id !== "string" && typeof id !== "number") return json(400, wrong(undefined, { code: -32600, message: "Invalid Request: id must be a string or number" }));

  const params = row(m.params);
  const meta = row(params._meta);
  const told = req.headers.get("mcp-protocol-version");
  const modern = `${OWN}protocolVersion` in meta || method === "server/discover" || told === MODERN;
  try {
    if (modern) mustAgree(req, method, params, meta);
    else if (told && !LEGACY.includes(told) && method !== "initialize") throw new Bad(400, -32600, `Unsupported protocol version: ${told}`);
    const result = await answer(server, method, params, modern);
    return json(200, { jsonrpc: "2.0", id, result: modern ? { resultType: "complete", ...result, _meta: { [`${OWN}serverInfo`]: server.info } } : result });
  } catch (e) {
    if (e instanceof Bad) return json(e.status, wrong(id, e));
    console.error(`[performance/mcp] ${method}`, e);
    return json(modern ? 500 : 200, wrong(id, { code: -32603, message: "Internal error" }));
  }
}

/** 보낸 칸이 도구의 모양(inputSchema)과 다른 곳 — 이 서버가 쓰는 낱말만 안다. AI 가 무엇을 고칠지 바로 알게 칸 이름을 함께 적는다 */
export function misfits(schema: Row, value: unknown, at = ""): string[] {
  const here = at || "보낸 것";
  const { type } = schema;
  const fits = type === "object" ? isRow(value) : type === "array" ? Array.isArray(value) : type === "integer" ? Number.isInteger(value) : type === "number" ? typeof value === "number" && Number.isFinite(value) : type === undefined || typeof value === type;
  if (!fits) return [`${here}: ${WORD[String(type)] ?? `${String(type)}여야`} 합니다`];
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) return [`${here}: ${schema.enum.join(" · ")} 가운데 하나여야 합니다 (보낸 것: ${String(value).slice(0, 40)})`];
  if (Array.isArray(value)) {
    const max = Number(schema.maxItems ?? Infinity);
    if (value.length > max) return [`${here}: 한 번에 ${max}개까지입니다 (보낸 것: ${value.length}개)`];
    return value.flatMap((v, i) => misfits(row(schema.items), v, `${at}[${i + 1}]`));
  }
  if (!isRow(value)) return [];
  const known = row(schema.properties);
  const name = (k: string) => (at ? `${at}.${k}` : k);
  return [
    ...(Array.isArray(schema.required) ? schema.required : []).filter((k) => value[String(k)] === undefined || value[String(k)] === null).map((k) => `${name(String(k))}: 빠졌습니다${hint(row(known[String(k)]))}`),
    ...Object.entries(value).flatMap(([k, v]) => {
      if (!known[k]) return schema.additionalProperties === false ? [`${name(k)}: 없는 칸입니다 (쓸 수 있는 칸: ${Object.keys(known).join(", ")})`] : [];
      // 비워 보낸 칸은 보내지 않은 것과 같다
      return v === undefined || v === null ? [] : misfits(row(known[k]), v, name(k));
    }),
  ];
}
const WORD: Record<string, string> = { object: "칸을 묶은 것({ })이어야", array: "목록([ ])이어야", string: "글이어야", integer: "정수여야", number: "숫자여야", boolean: "true 나 false여야" };
const hint = ({ description }: Row) => (typeof description === "string" ? ` — ${description.split("\n")[0].slice(0, 120)}` : "");
