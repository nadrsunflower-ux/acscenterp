// ============================================================
//  MCP 규격의 시험 — 새 판과 옛 판의 클로드 코드가 모두 알아듣는가 · 잘못 부르면 고칠 수 있게 말하는가
//  npm run performance:test
// ============================================================
import test from "node:test";
import assert from "node:assert/strict";
import { LEGACY, MODERN, misfits, serve, type McpServer } from "./protocol";

const calls: [string, unknown][] = [];
const schema = {
  type: "object", additionalProperties: false, required: ["no", "rows"],
  properties: { no: { type: "integer", description: "성과 번호\n둘째 줄" }, note: { type: "string" }, on: { type: "boolean" }, kind: { type: "string", enum: ["가", "나"] }, rows: { type: "array", maxItems: 2, items: { type: "object", properties: { label: { type: "string" }, n: { type: "number" } }, required: ["label"], additionalProperties: false } } },
};
const server: McpServer = {
  info: { name: "neander", title: "시험", version: "1" }, instructions: "안내",
  tools: [{ name: "add", title: "더하기", description: "설명", inputSchema: schema, annotations: { readOnlyHint: false }, longest: 1000 }, { name: "plain", title: "그냥", description: "설명", inputSchema: { type: "object", properties: {} }, annotations: {} }],
  prompts: [{ name: "upload", title: "올리기", description: "설명", arguments: [{ name: "period", description: "기간" }] }],
  async call(name, args) {
    calls.push([name, args]);
    if (name === "plain") throw new Error("까닭은 이것입니다.");
    return "했습니다.";
  },
  prompt: (name, args) => `${name} ${args.period ?? ""}`,
};
const URL_ = "https://erp.example/api/mcp";
const post = async (body: unknown, headers: Record<string, string> = {}) => {
  const res = await serve(new Request(URL_, { method: "POST", headers: { host: "erp.example", "content-type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) }), server);
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : undefined };
};
const old = (method: string, params?: object, headers: Record<string, string> = { "mcp-protocol-version": LEGACY[0] }) => post({ jsonrpc: "2.0", id: 1, method, ...(params ? { params } : {}) }, headers);
const META = { "io.modelcontextprotocol/protocolVersion": MODERN, "io.modelcontextprotocol/clientInfo": { name: "c", version: "1" }, "io.modelcontextprotocol/clientCapabilities": {} };
const now = (method: string, params: Record<string, unknown> = {}, headers: Record<string, string> = {}) =>
  post({ jsonrpc: "2.0", id: "a", method, params: { ...params, _meta: META } }, { "mcp-protocol-version": MODERN, "mcp-method": method, ...(typeof params.name === "string" ? { "mcp-name": params.name } : {}), ...headers });

test("옛 판 — 인사하고, 목록을 받고, 부른다", async () => {
  const hi = await old("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "c", version: "1" } }, {});
  assert.equal(hi.status, 200);
  assert.deepEqual(hi.body.result, { protocolVersion: "2025-06-18", capabilities: { tools: {}, prompts: {} }, serverInfo: server.info, instructions: "안내" });
  assert.equal((await old("initialize", { protocolVersion: "1999-01-01" }, {})).body.result.protocolVersion, LEGACY[0], "모르는 판이면 이 서버의 가장 새 옛 판으로 답한다");
  assert.deepEqual(await post({ jsonrpc: "2.0", method: "notifications/initialized" }), { status: 202, body: undefined });
  const { tools } = (await old("tools/list")).body.result;
  assert.deepEqual([tools[0].name, tools[0]._meta, tools[0].longest, tools[1]._meta], ["add", { "anthropic/maxResultSizeChars": 1000 }, undefined, undefined]);
  assert.deepEqual((await old("ping")).body.result, {});
  calls.length = 0;
  const did = await old("tools/call", { name: "add", arguments: { no: 1, rows: [] } });
  assert.deepEqual([did.body.result, calls], [{ content: [{ type: "text", text: "했습니다." }], isError: false }, [["add", { no: 1, rows: [] }]]]);
  assert.equal((await old("tools/call", { name: "add", arguments: { no: 1, rows: [] } }, {})).body.result.isError, false, "인사 없이 바로 불러도 답한다 — 설치 명령이 열쇠를 확인할 때 쓴다");
  calls.length = 0;
  await old("tools/call", { name: "add", arguments: { no: 1, note: null, rows: [{ label: "가", n: null }] } });
  assert.deepEqual(calls, [["add", { no: 1, rows: [{ label: "가" }] }]], "비워 보낸 칸(null)은 보내지 않은 것으로 넘긴다 — 안쪽 칸까지");
});
test("새 판 — 요청마다 판을 적어 보내고, 답마다 서버가 누구인지 적는다", async () => {
  const found = await now("server/discover");
  assert.equal(found.status, 200);
  assert.deepEqual([found.body.result.resultType, found.body.result.supportedVersions[0], found.body.result.instructions, found.body.result._meta["io.modelcontextprotocol/serverInfo"]], ["complete", MODERN, "안내", server.info]);
  const list = await now("tools/list");
  assert.deepEqual([list.body.result.tools.length, list.body.result.cacheScope], [2, "public"]);
  const did = await now("tools/call", { name: "add", arguments: { no: 1, rows: [{ label: "가" }] } });
  assert.deepEqual([did.status, did.body.result.isError, did.body.result.resultType], [200, false, "complete"]);
  const got = await now("prompts/get", { name: "upload", arguments: { period: "오늘" } });
  assert.equal(got.body.result.messages[0].content.text, "upload 오늘");
});
test("새 판 — 머리말과 본문이 다르거나 판이 다르면 규격의 오류로 답한다", async () => {
  const code = async (x: Promise<{ status: number; body: { error: { code: number } } }>) => { const r = await x; return [r.status, r.body.error.code]; };
  assert.deepEqual(await code(now("tools/call", { name: "add" }, { "mcp-name": "plain" })), [400, -32020]);
  assert.deepEqual(await code(now("tools/list", {}, { "mcp-method": "tools/call" })), [400, -32020]);
  assert.deepEqual(await code(post({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: { ...META, "io.modelcontextprotocol/protocolVersion": "2030-01-01" } } }, { "mcp-protocol-version": "2030-01-01" })), [400, -32022]);
  assert.deepEqual(await code(now("없는 것", {}, { "mcp-method": `=?base64?${Buffer.from("없는 것").toString("base64")}?=` })), [404, -32601], "머리말에 못 싣는 글자는 풀어서 견준다");
  assert.deepEqual(await code(now("tools/call", { name: "모름" }, { "mcp-name": `=?base64?${Buffer.from("모름").toString("base64")}?=` })), [400, -32602]);
  assert.deepEqual(await code(now("initialize")), [404, -32601], "새 판에는 인사가 없다");
});
test("하지 못한 일은 오류가 아니라 까닭을 적은 답으로 돌려준다", async () => {
  const no = await old("tools/call", { name: "plain" });
  assert.deepEqual([no.status, no.body.result], [200, { content: [{ type: "text", text: "까닭은 이것입니다." }], isError: true }]);
  calls.length = 0;
  const odd = await old("tools/call", { name: "add", arguments: { rows: [{ n: "세 개" }], kind: "다", memo: "x" } });
  assert.equal(calls.length, 0, "칸이 맞지 않으면 부르지 않는다");
  assert.deepEqual(odd.body.result.content[0].text.split("\n").slice(1), ["- no: 빠졌습니다 — 성과 번호", "- rows[1].label: 빠졌습니다", "- rows[1].n: 숫자여야 합니다", "- kind: 가 · 나 가운데 하나여야 합니다 (보낸 것: 다)", "- memo: 없는 칸입니다 (쓸 수 있는 칸: no, note, on, kind, rows)"]);
  const big = { ...server, call: async () => { throw { odd: true }; } } as unknown as McpServer;
  const said = console.error;
  console.error = () => undefined;
  const broke = await serve(new Request(URL_, { method: "POST", headers: { host: "erp.example" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "plain" } }) }), big).finally(() => (console.error = said));
  assert.equal((await broke.json()).error.code, -32603, "까닭을 모르는 고장은 안쪽 내용을 보이지 않는다");
});
test("JSON 이 아니거나, 여럿을 한꺼번에 보내거나, 다른 사이트의 화면에서 부른 것은 받지 않는다", async () => {
  assert.deepEqual([(await post("{")).status, (await post([{ jsonrpc: "2.0", id: 1, method: "ping" }])).status, (await post({ id: 1, method: "ping" })).status, (await post({ jsonrpc: "2.0", id: null, method: "ping" })).status], [400, 400, 400, 400]);
  assert.equal((await old("ping", undefined, { origin: "https://evil.example" })).status, 403);
  assert.equal((await old("ping", undefined, { origin: "https://erp.example" })).status, 200);
  assert.equal((await old("ping", undefined, { "mcp-protocol-version": "2024-01-01" })).status, 400);
  assert.equal((await old("모르는 것")).body.error.code, -32601);
});
test("보낸 칸 검사 — 비운 칸은 보내지 않은 것과 같고, 정수와 숫자를 가린다", () => {
  assert.deepEqual(misfits(schema, { no: 3, note: null, rows: [] }), []);
  assert.deepEqual(misfits(schema, { no: 3.5, rows: [] }), ["no: 정수여야 합니다"]);
  assert.deepEqual(misfits(schema, { no: 3, rows: [{ label: "a" }, { label: "b" }, { label: "c" }] }), ["rows: 한 번에 2개까지입니다 (보낸 것: 3개)"]);
  assert.deepEqual(misfits(schema, { no: 3, rows: "한 줄", on: "true" }), ["rows: 목록([ ])이어야 합니다", "on: true 나 false여야 합니다"]);
});
