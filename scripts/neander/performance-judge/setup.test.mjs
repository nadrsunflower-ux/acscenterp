// ============================================================
//  설치 도구의 시험 — 지우고 나면 남는 것이 없는가 · 자리를 다르게 적어도 같은 심사기인가 (AI 도 서버도 부르지 않는다)
//  npm run performance:test
// ============================================================
import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const WIN = process.platform === "win32";
const HERE = path.dirname(fileURLToPath(import.meta.url));
/**
 * 빈 사용자 폴더에 심사기를 깔아 둔 PC 를 꾸민다. 폴더 이름이 여느 설치와 달라, 이 PC 에 진짜로 깔린 것의 예약 작업은 건드리지 않는다.
 * @param {(o: { home: string, base: string, run: (args: string[], cwd?: string, env?: Record<string, string>) => { status: number | null, stdout: string, stderr: string } }) => void | Promise<void>} f
 */
async function pc(f) {
  const home = mkdtempSync(path.join(os.tmpdir(), "judge-setup-"));
  try {
    const base = path.join(home, "judge-test");
    mkdirSync(path.join(base, "app"), { recursive: true });
    for (const name of ["tools.mjs", "worker.mjs", "setup.mjs"]) cpSync(path.join(HERE, name), path.join(base, "app", name));
    const root = process.env.SystemRoot ?? "";
    const env = { SystemRoot: root, HOME: home, USERPROFILE: home, LOCALAPPDATA: home, APPDATA: home, ProgramData: home, PATH: WIN ? path.join(root, "System32") : "/usr/bin:/bin" };
    await f({ home, base, run: (args, cwd = home, more = {}) => spawnSync(process.execPath, args, { cwd, env: { ...env, ...more }, encoding: "utf8" }) });
  } finally {
    rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}
/** 심사기가 돌면서 남기는 것 — 앞의 셋에는 열쇠와 로그인이 들어 있다 */
const MADE = ["key.txt", "claude/limit/.credentials.json", "codex/auth.json", "here.txt", "log.txt"];
const fill = (/** @type {string} */ base) => MADE.forEach((f) => { mkdirSync(path.dirname(path.join(base, f)), { recursive: true }); writeFileSync(path.join(base, f), "글"); });

// 맥의 저절로 켜는 것은 이름이 하나뿐이라, 맥에서 돌리면 진짜로 깔린 것이 내려간다
test("심사기 폴더 안에서 지워도 남는 것이 없고, 다른 창이 폴더를 쥐고 있어도 열쇠와 로그인은 지운다", { skip: !WIN }, () => pc(async ({ base, run }) => {
  const app = path.join(base, "app");
  fill(base);
  const inside = run([path.join(app, "setup.mjs"), "remove"], app);
  assert.deepEqual([inside.status, existsSync(base)], [0, false], inside.stdout + inside.stderr);
  assert.match(inside.stdout, /멈추고 지웠습니다/);

  mkdirSync(app, { recursive: true });
  for (const name of ["tools.mjs", "worker.mjs", "setup.mjs"]) cpSync(path.join(HERE, name), path.join(app, name));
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
