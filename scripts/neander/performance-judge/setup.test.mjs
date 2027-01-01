// ============================================================
//  설치 도구의 시험 — 지우고 나면 남는 것이 없는가 · 자리를 다르게 적어도 같은 심사기인가 (AI 도 서버도 부르지 않는다)
//  npm run performance:test
// ============================================================
import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const WIN = process.platform === "win32";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const FILES = ["tools.mjs", "worker.mjs", "trace.mjs", "setup.mjs"];
/**
 * 빈 사용자 폴더에 심사기를 깔아 둔 PC 를 꾸민다. 폴더 이름이 여느 설치와 달라, 이 PC 에 진짜로 깔린 것의 예약 작업은 건드리지 않는다.
 * @typedef {{ status: number | null, stdout: string, stderr: string }} Done
 * @param {(o: { home: string, base: string, env: Record<string, string>, run: (args: string[], cwd?: string, env?: Record<string, string>) => Done }) => void | Promise<void>} f
 */
async function pc(f) {
  const home = mkdtempSync(path.join(os.tmpdir(), "judge-setup-"));
  try {
    const base = path.join(home, "judge-test");
    mkdirSync(path.join(base, "app"), { recursive: true });
    for (const name of FILES) cpSync(path.join(HERE, name), path.join(base, "app", name));
    const root = process.env.SystemRoot ?? "";
    const env = { SystemRoot: root, HOME: home, USERPROFILE: home, LOCALAPPDATA: home, APPDATA: home, ProgramData: home, PATH: WIN ? path.join(root, "System32") : "/usr/bin:/bin" };
    await f({ home, base, env, run: (args, cwd = home, more = {}) => spawnSync(process.execPath, args, { cwd, env: { ...env, ...more }, encoding: "utf8" }) });
  } finally {
    rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}
/** 심사기가 돌면서 남기는 것 — 앞의 셋에는 열쇠와 로그인이 들어 있다 */
const MADE = ["key.txt", "claude/limit/.credentials.json", "codex/auth.json", "here.txt", "log.txt"];
const fill = (/** @type {string} */ base) => MADE.forEach((f) => { mkdirSync(path.dirname(path.join(base, f)), { recursive: true }); writeFileSync(path.join(base, f), "글"); });

// 맥의 저절로 켜는 것은 이름이 하나뿐이라, 맥에서 돌리면 진짜로 깔린 것이 내려간다
test("심사기 폴더 안에서 지워도 남는 것이 없고, 다른 창이 폴더를 쥐고 있어도 열쇠와 로그인은 지운다", { skip: !WIN }, () => pc(async ({ home, base, run }) => {
  const app = path.join(base, "app"), desk = path.join(home, "neander-judge");
  fill(base);
  mkdirSync(desk);
  const inside = run([path.join(app, "setup.mjs"), "remove"], app);
  assert.deepEqual([inside.status, existsSync(base), existsSync(desk)], [0, false, false], inside.stdout + inside.stderr);
  assert.match(inside.stdout, /심사기를 멈추고 지웠습니다/);
  assert.doesNotMatch(inside.stdout, /클로드 코드의 연결/, "연결한 적이 없다");

  mkdirSync(app, { recursive: true });
  for (const name of FILES) cpSync(path.join(HERE, name), path.join(app, name));
  fill(base);
  const other = spawn(process.execPath, ["-e", "console.log(1); setInterval(() => undefined, 1000)"], { cwd: app, stdio: ["ignore", "pipe", "ignore"] });
  try {
    await new Promise((r) => other.stdout.once("data", r));
    const held = run([path.join(app, "setup.mjs"), "remove"]);
    assert.equal(held.status, 0, held.stderr);
    assert.deepEqual(MADE.filter((f) => existsSync(path.join(base, f))), []);
    assert.ok(held.stdout.includes("지우지 못한 것이 있습니다") && held.stdout.includes(app), held.stdout);
  } finally {
    const gone = new Promise((r) => other.once("close", r));
    other.kill();
    await gone;
  }
}));
test("깔다가 멈춘 PC 에서 상태를 보면, 저절로 켜진다고 하지 않고 다시 깔라고 한다", () => pc(({ base, run }) => {
  writeFileSync(path.join(base, "key.txt"), "글");
  const r = run([path.join(base, "app", "setup.mjs"), "status"]);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stderr, /다시 깔아 주세요/);
  assert.doesNotMatch(r.stdout + r.stderr, /저절로 켜집니다/);
}));
test("사용자 폴더를 다른 곳으로 옮기고 이어 둔 PC 에서도 심사기가 돈다", () => pc(({ home, base, run }) => {
  const link = path.join(home, "linked");
  symlinkSync(base, link, "junction");
  const r = run([path.join(link, "app", "worker.mjs"), "check"]);
  assert.equal(r.stdout.trim().split("\n").length, 3, `세 프로그램을 본 줄이 없다: ${r.stdout}${r.stderr}`);
}));
test("윈도에서는 폴더의 대소문자를 다르게 적어도 돌고 있는 심사기를 찾는다", { skip: !WIN }, () => pc(({ base, run }) => {
  const [a, b] = [base, base.toUpperCase()].map((at) => run(["--input-type=module", "-e", `console.log((await import(${JSON.stringify(pathToFileURL(path.join(at, "app", "worker.mjs")).href)})).DOOR)`]).stdout.trim());
  assert.match(a, /neander-judge-[0-9a-f]{12}$/);
  assert.equal(a, b);
}));

// ---- 클로드 코드에 연결 ---------------------------------------------
/** 가짜 클로드 코드 — 이름만 바꾼 node 다. 받은 말을 적어 두고, 연결한 것을 기억한다 */
const FAKE = `const fs = require("node:fs"), path = require("node:path");
if (/^claude/i.test(path.basename(process.execPath))) {
  const home = process.env.HOME, file = path.join(home, "mcp.json");
  const args = process.argv.slice(2), had = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  fs.appendFileSync(path.join(home, "claude.log"), JSON.stringify({ args, cwd: process.cwd(), inside: Object.keys(process.env).filter((k) => /^CLAUDE/.test(k)) }) + "\\n");
  const name = "neander", keep = () => fs.writeFileSync(file, JSON.stringify(had));
  if (args[0] === "add") { had[name] = { url: args[args.indexOf(name) + 1], header: args[args.indexOf("--header") + 1] }; keep(); }
  if (args[0] === "remove") { const on = had[name]; delete had[name]; keep(); process.exit(on ? 0 : 1); }
  if (args[0] === "get") { console.log(had[name] ? "neander:\\n  URL: " + had[name].url + "\\n  Headers:\\n    " + had[name].header : "No MCP server found"); process.exit(had[name] ? 0 : 1); }
  process.exit(0);
}`;
const UP = "u".repeat(43);
/** @param {(o: { home: string, base: string, at: string, asked: string[], fake: () => void, calls: () => string[][], go: (args: string[], env?: Record<string, string>) => Promise<Done> }) => Promise<void>} f */
const linking = (f) => pc(async ({ home, base, env }) => {
  /** @type {string[]} */
  const asked = [];
  const erp = createServer((q, r) => {
    // 심사기가 들르는 자리 — ERP 에서 뺀 PC 라고 답한다
    if (q.headers["x-neander-judge"]) return void q.resume().on("end", () => { r.statusCode = 401; r.end(JSON.stringify({ error: "연결해 둔 PC가 아닙니다." })); });
    asked.push(`${q.headers["x-neander-check"] ? "확인" : "부름"} ${q.url} ${q.headers.authorization}`);
    q.resume().on("end", () => r.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: q.headers.authorization === `Bearer abcd1234.${UP}` ? { content: [{ type: "text", text: "# 지금\n오늘은 2027-01-01이고, 여기서 올리는 것은 모두 가나다 님 이름으로 기록됩니다." }] } : { isError: true, content: [{ type: "text", text: "이 PC의 연결이 끊겨 있습니다." }] } })));
  });
  await new Promise((r) => erp.listen(0, "127.0.0.1", () => r(0)));
  const at = `http://127.0.0.1:${/** @type {import("node:net").AddressInfo} */ (erp.address()).port}`;
  const log = path.join(home, "claude.log");
  writeFileSync(path.join(home, "fake.cjs"), FAKE);
  try {
    await f({
      home, base, at, asked,
      fake() { const bin = path.join(home, ".local", "bin"); mkdirSync(bin, { recursive: true }); copyFileSync(process.execPath, path.join(bin, WIN ? "claude.exe" : "claude")); },
      calls: () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l)).map((o) => { assert.deepEqual(o.inside, ["CLAUDE_CONFIG_DIR"], "클로드 코드 안에서 연 창의 흔적이 남았다"); return o.args; }) : []),
      go: (args, more = {}) => new Promise((done) => {
        const p = spawn(process.execPath, args, { cwd: home, env: { ...env, NEANDER_JUDGE_HOME: base, NODE_OPTIONS: `--require "${path.join(home, "fake.cjs").replaceAll("\\", "/")}"`, CLAUDECODE: "1", CLAUDE_CODE_ENTRYPOINT: "cli", CLAUDE_CONFIG_DIR: home, ...more } });
        let stdout = "", stderr = "";
        p.stdout.on("data", (d) => (stdout += d)); p.stderr.on("data", (d) => (stderr += d));
        p.on("close", (status) => done({ status, stdout, stderr }));
      }),
    });
  } finally { erp.close(); }
});
const SETUP = path.join(HERE, "setup.mjs");
test("클로드 코드만 연결하는 열쇠는 클로드 코드에만 연결한다 — 심사기를 깔지 않고, 다시 돌려도 하나뿐이며, 끊으면 남지 않는다", () => linking(async ({ home, base, at, asked, fake, calls, go }) => {
  fake();
  rmSync(path.join(base, "app"), { recursive: true });
  const door = `${at}/api/neander/performance/mcp`;
  const first = await go([SETUP, `abcd1234..${UP}`, "--site", at]);
  assert.equal(first.status, 0, first.stdout + first.stderr);
  assert.match(first.stdout, /가나다 님 이름으로 기록됩니다/);
  assert.ok(!(first.stdout + first.stderr).includes(UP), "열쇠를 화면에 찍었다");
  assert.deepEqual(asked, ["확인", "부름"].map((how) => `${how} /api/neander/performance/mcp Bearer abcd1234.${UP}`), "연결하고 나서 부른 것만 「썼다」고 적힌다");
  assert.deepEqual(calls(), [["remove", "--scope", "user", "neander"], ["add", "--scope", "user", "--transport", "http", "neander", door, "--header", `Authorization: Bearer abcd1234.${UP}`]]);
  assert.deepEqual(FILES.map((f) => existsSync(path.join(base, "app", f))), [true, true, true, true]);
  assert.equal(existsSync(path.join(base, "key.txt")), false);
  assert.equal((await go([SETUP, `abcd1234..${UP}`, "--site", at])).status, 0);
  assert.deepEqual(calls().slice(2).map((a) => a[0]), ["remove", "add"]);

  const state = await go([path.join(base, "app", "setup.mjs"), "status"]);
  assert.ok(state.status === 0 && state.stdout.includes("클로드 코드가 연결돼 있습니다") && state.stdout.includes("심사를 돕지 않습니다") && !state.stdout.includes(UP), state.stdout + state.stderr);
  // 지시문을 두는 폴더는 이 PC 의 모두가 쓰는 자리다 — 깐 적 없는 심사기의 것까지 지우지 않는다
  const desk = path.join(home, "neander-judge");
  mkdirSync(desk);
  const bye = await go([path.join(base, "app", "setup.mjs"), "remove"]);
  assert.equal(bye.status, 0, bye.stderr);
  assert.deepEqual([calls().at(-1), existsSync(base), existsSync(desk)], [["remove", "--scope", "user", "neander"], false, true]);
  assert.ok(bye.stdout.includes("클로드 코드의 연결을 끊었습니다") && !bye.stdout.includes("심사기를"), bye.stdout);
}));
test("서버가 받지 않는 열쇠나 잘린 열쇠면 까닭을 말하고, 있던 연결을 건드리지 않는다", () => linking(async ({ at, fake, calls, go }) => {
  fake();
  const bad = await go([SETUP, `abcd1234..${"x".repeat(43)}`, "--site", at]);
  assert.deepEqual([bad.status, calls()], [1, []]);
  assert.match(bad.stderr, /연결이 끊겨 있습니다/);
  for (const cut of ["abcd1234", "abcd1234.", "abcd1234..", "abcd1234..uuuu"]) {
    const r = await go([SETUP, cut, "--site", at]);
    assert.equal(r.status, 1, cut);
    assert.match(r.stderr, /열쇠가 없거나 잘렸습니다/, cut);
  }
}));
// 맥에서는 진짜로 깔린 것이 내려간다
test("심사기를 깔아 둔 PC 를 ERP 에서 뺐으면, 클로드 코드만 다시 연결할 때 그 심사기를 걷고 정상으로 끝낸다", { skip: process.platform === "darwin" }, () => linking(async ({ base, at, asked, fake, go }) => {
  fake();
  writeFileSync(path.join(base, "key.txt"), `old12345.${"j".repeat(32)}`);
  const r = await go([SETUP, `abcd1234..${UP}`, "--site", at]);
  assert.deepEqual([r.status, existsSync(path.join(base, "key.txt")), asked.length], [0, false, 2], r.stdout + r.stderr);
  assert.ok(r.stdout.includes("클로드 코드에 연결했습니다") && r.stdout.includes("더 심사를 돕지 않습니다"), r.stdout);
  writeFileSync(path.join(base, "key.txt"), `old12345.${"j".repeat(32)}`);
  const again = await go([SETUP, "--site", at]);
  assert.deepEqual([again.status, existsSync(path.join(base, "key.txt"))], [1, true], "새 판만 다시 까는 것이면 까닭을 말하고 멈춘다");
  assert.match(again.stderr, /서버가 이 PC를 받지 않았습니다/);
}));
test("클로드 코드가 없으면 서버에 묻지 않고 나중에 돌릴 줄을 주며, 같은 이름으로 다른 것을 연결해 두었으면 지울 때 건드리지 않는다", () => linking(async ({ home, base, at, asked, fake, calls, go }) => {
  const none = await go([SETUP, `abcd1234..${UP}`, "--site", at]);
  assert.deepEqual([none.status, asked], [0, []], none.stderr);
  assert.ok(none.stdout.includes("찾지 못해 아직 연결하지 않았습니다") && none.stdout.includes(`--header "Authorization: Bearer abcd1234.${UP}"`), none.stdout);
  fake();
  writeFileSync(path.join(home, "mcp.json"), JSON.stringify({ neander: { url: "https://example.com/other", header: "" } }));
  assert.equal((await go([path.join(base, "app", "setup.mjs"), "remove"])).status, 0);
  assert.deepEqual(calls(), [["get", "neander"]]);
}));
