// ============================================================
//  내 PC 연결 — 이 PC 의 클로드 코드로 성과를 올리게 하고, 고르면 심사기도 저절로 돌게 한다
// ------------------------------------------------------------
//    node setup.mjs <열쇠>     화면의 「내 PC 연결」 이 준 열쇠로 연결한다. 열쇠를 빼면 있던 열쇠로 새 판만 다시 깐다
//    node setup.mjs status     연결돼 있는지, 심사기가 돌고 있는지, 무엇을 부를 수 있는지 본다
//    node setup.mjs remove     끊고, 멈추고, 모두 지운다
//
//  열쇠는 「PC 번호.심사기의 비밀.클로드 코드의 비밀」 이고, 쓰지 않는 쪽은 비어 있다.
//  이 PC 에 만드는 것은 넷이고, 관리자 권한은 쓰지 않는다. remove 가 모두 지운다.
//    · 클로드 코드의 MCP 서버 하나 (이름 neander · 이 PC 의 모든 폴더에서 쓴다) — 클로드 코드의 명령으로 더하고 뺀다
//    · 폴더 ~/.neander-judge — 프로그램 · 심사기의 열쇠 · 기록 · AI 마다의 심사 전용 설정
//    · 지시문을 두는 폴더 C:\ProgramData\neander-judge (맥은 /tmp/neander-judge) — AI 에게 보이는 자리라 이름이 들지 않은 곳에 둔다
//    · 윈도 작업 스케줄러의 작업 하나 (맥은 LaunchAgents 파일 하나)
//  뒤의 둘은 심사를 돕는 PC 에만 만든다.
// ============================================================
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const SOURCE = "https://raw.githubusercontent.com/nadrsunflower-ux/acscenterp/main/scripts/neander/performance-judge";
const FILES = ["tools.mjs", "worker.mjs", "trace.mjs", "setup.mjs"];
const HERE = path.dirname(fileURLToPath(import.meta.url));
const USUAL = path.join(os.homedir(), ".neander-judge");
const BASE = path.basename(HERE) === "app" ? path.dirname(HERE) : path.resolve(process.env.NEANDER_JUDGE_HOME ?? USUAL);
const APP = path.join(BASE, "app");
const WIN = process.platform === "win32";
const MAC = process.platform === "darwin";
/** 같은 폴더인가 — 대소문자나 바로 가기로 다르게 적혀도 */
const real = (/** @type {string} */ p) => { try { return realpathSync.native(p).toLowerCase(); } catch { return path.resolve(p).toLowerCase(); } };
const TASK = `Neander Judge${real(BASE) === real(USUAL) ? "" : ` (${path.basename(BASE)})`}`;
const PLIST = path.join(os.homedir(), "Library", "LaunchAgents", "com.neander.judge.plist");
/** 맥에서 저절로 켜지던 것을 내린다 — 돌고 있던 것도 함께 멈춘다 */
const unload = () => sh("launchctl", ["bootout", `gui/${os.userInfo().uid}/com.neander.judge`]);
/** @typedef {typeof import("./worker.mjs")} Worker */
/** @typedef {typeof import("./tools.mjs")} Tools */

const say = (/** @type {string} */ t = "") => console.log(t);
/** 까닭을 말하고 멈춘다 @returns {never} */
const stop = (/** @type {string} */ t) => { throw Object.assign(new Error(t), { told: true }); };
/** 한국어 윈도의 명령은 답을 옛 글자(CP949)로 적는다 */
const letters = new TextDecoder(WIN ? "euc-kr" : "utf-8");
const sh = (/** @type {string} */ exe, /** @type {string[]} */ args) => {
  const r = spawnSync(exe, args, { windowsHide: true });
  return { status: r.status, said: letters.decode(r.stderr).trim() || letters.decode(r.stdout).trim() };
};
const rest = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));
/** @returns {Promise<Worker>} */
const worker = () => import(pathToFileURL(path.join(APP, "worker.mjs")).href);
/** @returns {Promise<Tools>} */
const toolbox = () => import(pathToFileURL(path.join(APP, "tools.mjs")).href);

/** 파일들을 그 폴더로 옮긴다 — 곁에 있으면 그것을, 없으면 공개 저장소에서 받는다 */
async function bring() {
  const near = path.resolve(HERE) !== path.resolve(APP) && FILES.every((f) => existsSync(path.join(HERE, f)));
  /** @type {[string, string | Buffer][]} */
  const got = await Promise.all(FILES.map(async (f) => {
    if (near) return /** @type {[string, Buffer]} */ ([f, readFileSync(path.join(HERE, f))]);
    const body = await fetch(`${SOURCE}/${f}`, { signal: AbortSignal.timeout(30_000) }).then((r) => (r.ok ? r.text() : undefined)).catch(() => undefined);
    if (body === undefined) stop(`파일을 받지 못했습니다 (${f}). 인터넷 연결을 확인하고 다시 돌려 주세요.`);
    return /** @type {[string, string]} */ ([f, body]);
  }));
  mkdirSync(APP, { recursive: true });
  got.forEach(([f, body]) => writeFileSync(path.join(APP, f), body));
}

// ---- 클로드 코드에 연결 ---------------------------------------------
const NAME = "neander";
const DOOR = "/api/neander/performance/mcp";
/** 클로드 코드의 설정 파일은 직접 고치지 않는다. 이 창이 클로드 코드 안에서 열린 것이어도 밖에서 부른 것처럼 부른다 */
const claude = (/** @type {string} */ exe, /** @type {string[]} */ args) => {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^CLAUDE(CODE$|_CODE_(?!OAUTH|USE_|GIT_BASH))/i.test(k)));
  const r = spawnSync(exe, args, { windowsHide: true, encoding: "utf8", env, cwd: os.homedir(), timeout: 90_000 });
  return { ok: r.status === 0, said: `${r.stdout ?? ""}\n${r.stderr ?? ""}`.trim() };
};
/** 이 PC 의 클로드 코드에 우리 것이 연결돼 있나. 답에 열쇠가 들어 있으므로 보이지 않는다 */
const linked = (/** @type {string} */ exe) => claude(exe, ["mcp", "get", NAME]).said.includes(DOOR);
async function link(/** @type {string} */ key, /** @type {string} */ at) {
  const exe = (await toolbox()).claudeExe();
  const add = ["mcp", "add", "--scope", "user", "--transport", "http", NAME, `${at}${DOOR}`, "--header", `Authorization: Bearer ${key}`];
  const byHand = `  claude ${add.map((x) => (/\s/.test(x) ? `"${x}"` : x)).join(" ")}`;
  // 연결하지 못할 PC 면 서버에도 묻지 않는다 — 화면에 연결된 것처럼 보이지 않게
  if (!exe) return say(`이 PC에서 클로드 코드를 찾지 못해 아직 연결하지 않았습니다.\n클로드 코드를 깔고 로그인한 뒤 방금 붙여 넣은 줄을 한 번 더 돌려 주세요. 이미 쓰고 있는데 찾지 못한 것이면 아래 한 줄을 대신 돌려 주세요.\n${byHand}\n`);
  say("ERP에 이 PC를 알리는 중…");
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "performance_start", arguments: {} } });
  /** check 는 열쇠만 확인하는 것 — 서버가 아직 「연결됨」으로 적지 않는다 */
  const ask = (/** @type {boolean} */ check) => fetch(`${at}${DOOR}`, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", Authorization: `Bearer ${key}`, ...(check ? { "x-neander-check": "1" } : {}) }, body, signal: AbortSignal.timeout(60_000) }).then((r) => r.json()).catch(() => undefined);
  const met = await ask(true);
  const text = String(met?.result?.content?.[0]?.text ?? "");
  if (!met?.result) stop("ERP 서버에 닿지 못했습니다. 인터넷 연결을 확인하고 같은 줄을 다시 붙여 넣어 주세요.");
  if (met.result.isError) stop(text);
  say("클로드 코드에 연결하는 중…");
  claude(exe, ["mcp", "remove", "--scope", "user", NAME]);
  const r = claude(exe, add);
  if (!r.ok) return say(`클로드 코드에 연결하지 못했습니다. ${r.said.replaceAll(key, "(열쇠)").slice(0, 300)}\n아래 한 줄을 직접 돌려 주세요.\n${byHand}\n`);
  await ask(false);
  const [, who] = /모두 (\S+) 님 이름으로/.exec(text) ?? [];
  say(`\n클로드 코드에 연결했습니다.${who ? ` 여기서 올리는 것은 ${who} 님 이름으로 기록됩니다.` : ""}`);
  say("클로드 코드를 새로 열고 (VS Code는 창을 닫았다가 다시 열고) 이렇게 말하면 됩니다.");
  say("  「이번 주 한 일 성과로 올려줘」   「내가 확인할 성과 보여줘」   「이번 달 내 점수 알려줘」\n");
}

// ---- 저절로 켜지게 -------------------------------------------------
const xml = (/** @type {string} */ s) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");
/** 5분마다 돌고 있는지 보고, 멈춰 있으면 켠다. 창이 뜨지 않게 conhost 로 감싼다 */
const taskXml = (/** @type {string} */ node, /** @type {string} */ file) => `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Description>네안데르 ERP 성과 관리의 심사기. 지우려면 node "${xml(path.join(APP, "setup.mjs"))}" remove</Description></RegistrationInfo>
  <Triggers><TimeTrigger><Enabled>true</Enabled><StartBoundary>2026-01-01T00:00:00</StartBoundary><Repetition><Interval>PT5M</Interval><StopAtDurationEnd>false</StopAtDurationEnd></Repetition></TimeTrigger></Triggers>
  <Principals><Principal id="Author"><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
  <Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries><StopIfGoingOnBatteries>false</StopIfGoingOnBatteries><StartWhenAvailable>true</StartWhenAvailable><ExecutionTimeLimit>PT0S</ExecutionTimeLimit><Enabled>true</Enabled></Settings>
  <Actions Context="Author"><Exec><Command>${xml(path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "conhost.exe"))}</Command><Arguments>--headless ${xml(`"${node}" "${file}"`)}</Arguments></Exec></Actions>
</Task>`;
const plist = (/** @type {string} */ node, /** @type {string} */ file) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.neander.judge</string>
  <key>ProgramArguments</key><array><string>${xml(node)}</string><string>${xml(file)}</string></array>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>${xml(process.env.PATH ?? "")}</string></dict>
  <key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>ProcessType</key><string>Background</string>
</dict></plist>`;
async function autostart() {
  // 버전 관리 프로그램이 준 임시 경로는 나중에 사라진다 — 진짜 자리를 적는다. 홈브루는 거꾸로 진짜 자리가 새 판을 깔 때 사라져, 늘 지금 판을 가리키는 자리를 적는다
  const real = realpathSync(process.execPath);
  const brew = real.replace(/\/Cellar\/([^/]+)\/[^/]+\//, "/opt/$1/");
  const node = existsSync(brew) ? brew : real;
  const file = path.join(APP, "worker.mjs");
  if (WIN) {
    const at = path.join(BASE, "task.xml");
    writeFileSync(at, `\uFEFF${taskXml(node, file)}`, "utf16le");
    const r = sh("schtasks", ["/Create", "/TN", TASK, "/XML", at, "/F"]);
    unlinkSync(at);
    if (r.status) stop(`작업 스케줄러에 넣지 못했습니다. ${r.said}\n${ADMIN}`);
    sh("schtasks", ["/Run", "/TN", TASK]);
  } else if (MAC) {
    mkdirSync(path.dirname(PLIST), { recursive: true });
    writeFileSync(PLIST, plist(node, file));
    const user = `gui/${os.userInfo().uid}`;
    unload();
    // 앞에 돌던 것이 다 내려가기 전에는 받아 주지 않는다
    let r = sh("launchctl", ["bootstrap", user, PLIST]);
    for (let i = 0; i < 20 && r.status; i++) { await rest(500); r = sh("launchctl", ["bootstrap", user, PLIST]); }
    if (r.status) stop(`저절로 켜지게 하지 못했습니다. ${r.said}`);
  } else stop(`이 PC 에서는 저절로 켜지게 할 줄 모릅니다. node "${file}" 을 직접 돌려 주세요.`);
}
const ADMIN = "전에 관리자 권한으로 연 창에서 깔았다면, PowerShell을 「관리자 권한으로 실행」으로 열어 같은 줄을 다시 돌려 주세요.";
/** 그 이름의 작업이 있나 — 권한이 없어 보여 주지 않는 것도 있는 것이다. 그때는 없는 이름을 물었을 때와 다른 말이 온다 */
const hasTask = () => {
  const [r, none] = [TASK, `${TASK} -`].map((name) => sh("schtasks", ["/Query", "/TN", name]));
  return !r.status || r.said !== none.said;
};
function noAutostart() {
  if (WIN && hasTask() && sh("schtasks", ["/Delete", "/TN", TASK, "/F"]).status) stop(`저절로 켜지는 작업을 지우지 못해 아무것도 지우지 않았습니다. ${ADMIN}`);
  if (MAC) { unload(); rmSync(PLIST, { force: true }); }
}

// ---- 명령 -------------------------------------------------------
const read = (/** @type {string} */ name) => { const f = path.join(BASE, name); return existsSync(f) ? readFileSync(f, "utf8").trim() : ""; };
/** 화면의 그 자리 */
const WHERE = "ERP 「성과 관리 → 심사 기록 → 내 PC 연결」";
async function install(/** @type {string | undefined} */ given, /** @type {string | undefined} */ site) {
  if (Number(process.versions.node.split(".")[0]) < 20) stop(`Node.js 20 이상이 필요합니다 (지금 ${process.versions.node}). nodejs.org 에서 새로 깔고 다시 돌려 주세요.`);
  const [whole, id, judge, up] = /^([a-z0-9]{4,16})\.([\w-]{20,})?(?:\.([\w-]{20,}))?$/i.exec(given ?? "") ?? [];
  const had = read("key.txt");
  if (given ? !whole || !(judge || up) : !had && !existsSync(path.join(APP, "trace.mjs"))) stop(`열쇠가 없거나 잘렸습니다. ${WHERE}에 나온 한 줄을 통째로 붙여 넣어 주세요.`);
  await bring();
  const at = site || read("site.txt") || (await worker()).SITE;
  if (up) await link(`${id}.${up}`, at);
  // 클로드 코드만 연결하는 열쇠여도, 심사를 돕던 PC 면 심사기도 새 판으로 바꿔 켠다
  const key = judge ? `${id}.${judge}` : had;
  if (key) await installJudge(key, at, !judge && !!up);
  else if (!up) say("새 판으로 바꿨습니다.");
}
/** spare 는 이번 줄에 심사기의 열쇠가 없어 앞에 깔아 둔 것을 쓰는 것 */
async function installJudge(/** @type {string} */ key, /** @type {string} */ at, spare = false) {
  const w = await worker();
  say("심사기를 깔기 전에 서버에 알리는 중…");
  const hello = () => w.poster(at, key)({ action: "pc.visit", v: w.VERSION, free: 0 }).catch((e) => (spare && e.status === 401 ? { gone: true } : stop(e.status ? `서버가 이 PC를 받지 않았습니다. ${e.message}` : "ERP 서버에 닿지 못했습니다. 인터넷 연결을 확인하고 같은 줄을 다시 붙여 넣어 주세요.")));
  let met = await hello();
  if (met.gone) {
    // 그 심사기의 PC 는 ERP 에서 뺀 것이다. 클로드 코드의 연결은 끝났으므로, 들러도 받아 주지 않는 심사기만 걷는다
    noAutostart();
    await w.knockOn("stop");
    rmSync(path.join(BASE, "key.txt"), { force: true });
    return say("앞에 깔아 둔 심사기는 ERP에서 뺀 PC의 것이라 멈췄습니다. 이 PC는 더 심사를 돕지 않습니다.\n심사도 도우려면 ERP 「성과 관리 → 심사 기록」에서 이 PC의 「다시 연결」을 누르고 「이 PC로 심사도 돕기」를 켜 주세요.");
  }
  if (met.twin) {
    // 심사기 폴더를 손으로 지우고 다시 까는 것이면 앞에 돌던 것이 아직 살아 있다. 열쇠가 남아 있으면 다른 PC 의 줄을 잘못 붙여 넣은 것일 수 있어, 잘 돌던 것을 세우지 않는다
    if (!read("key.txt")) {
      await w.knockOn("stop");
      if (MAC) unload();
    }
    // 방금 지우고 다시 까는 것이면 앞의 소식이 곧 낡는다. 정말 다른 PC 가 쓰고 있으면 기다려도 그대로다
    say("이 줄을 다른 PC가 쓰고 있는지 확인하는 중… (1분 반쯤 걸립니다)");
    await rest(95_000);
    met = await hello();
  }
  if (met.twin) stop(`이 줄은 지금 다른 PC가 쓰고 있습니다. 한 줄은 한 대에서만 쓸 수 있으니, ${WHERE}에서 이 PC를 따로 연결하고 새로 나온 줄을 붙여 넣어 주세요.`);
  // 받아 준 것을 본 뒤에 앞에 돌던 것을 멈춘다 — 열쇠를 잘못 붙여 넣었다고 잘 돌던 심사기까지 서지 않게
  if (await w.knockOn("stop")) await rest(1_000);
  writeFileSync(path.join(BASE, "key.txt"), key, { mode: 0o600 });
  if (!WIN) chmodSync(path.join(BASE, "key.txt"), 0o600);
  if (at !== w.SITE) writeFileSync(path.join(BASE, "site.txt"), at);
  else rmSync(path.join(BASE, "site.txt"), { force: true });
  say("세 프로그램을 확인하는 중…");
  const any = await w.check();
  await autostart();
  for (let i = 0; i < 40 && !(await w.knockOn("hello")); i++) await rest(500);
  if (!(await w.knockOn("hello"))) stop(`깔았지만 켜지지 않았습니다. node "${path.join(APP, "worker.mjs")}" 을 직접 돌려 까닭을 봐 주세요.`);
  say(`\n심사기가 돌고 있습니다. 이 PC를 켜면 저절로 켜집니다.${any ? "" : "\n아직 부를 수 있는 AI가 없습니다. 위에 적힌 까닭이 풀리면 바로 심사를 돕습니다."}`);
  say("심사는 네 사람의 켜진 PC를 모두 합쳐 클로드 · 코덱스 · 안티그래비티 가운데 둘을 부를 수 있을 때 시작합니다.");
  say("돈은 들지 않습니다. 부르기 전에 남은 한도를 읽어 97%를 넘겼으면 쉬고, 클로드의 「추가 사용」이 켜져 있으면 그 클로드는 부르지 않습니다 (끄는 곳: claude.ai → 설정 → 사용량).");
  say(`  상태 보기  node "${path.join(APP, "setup.mjs")}" status\n  지우기     node "${path.join(APP, "setup.mjs")}" remove`);
}
async function status() {
  if (!existsSync(path.join(APP, "worker.mjs"))) stop(`이 PC는 아직 연결돼 있지 않습니다. ${WHERE}에 나온 한 줄을 붙여 넣어 주세요.`);
  const exe = (await toolbox()).claudeExe?.();
  say(!exe ? "이 PC에서 클로드 코드를 찾지 못했습니다." : linked(exe) ? "클로드 코드가 연결돼 있습니다. 「이번 주 한 일 성과로 올려줘」라고 말하면 됩니다.\n" : `클로드 코드는 연결돼 있지 않습니다. ERP 「성과 관리 → 심사 기록」에서 이 PC의 「클로드 코드 연결」을 눌러 주세요.\n`);
  if (!read("key.txt")) return say("이 PC는 심사를 돕지 않습니다.");
  const w = await worker();
  const now = await w.knockOn("state");
  // 까는 도중에 창을 닫으면 열쇠만 있고 저절로 켜는 것은 없다
  if (!now && !(WIN ? hasTask() : existsSync(PLIST))) stop(`깔다가 멈춘 것 같습니다. 이대로는 켜지지 않으니 다시 깔아 주세요: node "${path.join(APP, "setup.mjs")}"`);
  say(now ? `심사기가 돌고 있습니다.\n${now}` : `심사기가 멈춰 있습니다. 5분 안에 저절로 켜집니다. 그래도 켜지지 않으면 다시 깔아 주세요: node "${path.join(APP, "setup.mjs")}"`);
  if (!now) await w.check();
  if (existsSync(w.LOG)) say(`\n최근 기록 (${w.LOG})\n${readFileSync(w.LOG, "utf8").trim().split("\n").slice(-12).map((l) => `  ${l}`).join("\n")}`);
}
async function remove() {
  const had = existsSync(APP) || existsSync(path.join(BASE, "key.txt"));
  // 클로드 코드만 연결한 PC 에는 심사기가 만든 것이 없다. 지시문을 두는 폴더는 모두가 쓰는 자리라, 여기 심사기가 있었을 때만 지운다
  const judged = ["key.txt", "claude", "codex", "log.txt"].some((f) => existsSync(path.join(BASE, f)));
  let cut = false;
  noAutostart();
  /** @type {Tools | undefined} */
  let tools;
  if (existsSync(path.join(APP, "worker.mjs"))) {
    await worker().then((w) => w.knockOn("stop")).catch(() => undefined);
    tools = await toolbox().catch(() => undefined);
    const exe = tools?.claudeExe?.();
    // 같은 이름으로 다른 것을 연결해 두었으면 건드리지 않는다
    if (exe && linked(exe)) cut = claude(exe, ["mcp", "remove", "--scope", "user", NAME]).ok;
    await rest(1_000);
    // 안티그래비티에 남은 심사 대화
    if (read("agy-talks.txt")) say("안티그래비티에 남은 심사 글을 지우는 중… (몇 분 걸릴 때가 있습니다)");
    await tools?.forget?.().catch(() => undefined);
  }
  // 이 폴더에 심사기가 만든 것만 지운다. 윈도는 누가 들어가 있는 폴더를 지우지 못하므로 이 명령부터 나와 있고, 하나가 막혀도 나머지는 지운다. 이 파일이 든 app 은 맨 나중이다
  const gone = { recursive: true, force: true, maxRetries: 5, retryDelay: 300 };
  process.chdir(os.homedir());
  /** @type {string[]} */
  const left = [];
  const tidy = (/** @type {string} */ at, /** @type {() => void} */ f) => { try { f(); } catch { left.push(at); } };
  for (const name of ["key.txt", "claude", "codex", "site.txt", "here.txt", "agy-talks.txt", "log.txt", "log.txt.old", "door.sock", "app"]) tidy(path.join(BASE, name), () => rmSync(path.join(BASE, name), gone));
  if (!left.length) tidy(BASE, () => { if (existsSync(BASE) && !readdirSync(BASE).length) rmdirSync(BASE); });
  if (tools && judged) {
    try {
      rmSync(tools.DESK, gone);
    } catch {
      say(`지시문을 두던 폴더는 권한이 없어 지우지 못했습니다. 공개된 지시문만 들어 있으니 두어도 됩니다: ${tools.DESK}`);
    }
  }
  const did = [cut && "클로드 코드의 연결을 끊었습니다.", judged && "심사기를 멈추고 지웠습니다."].filter(Boolean).join(" ");
  say(had ? `${did || "받아 둔 프로그램을 지웠습니다."} ERP 「성과 관리 → 심사 기록」에서도 이 PC를 빼 주세요.` : "이 PC에는 지울 것이 없습니다.");
  if (left.length) say(`다른 창이 쓰고 있어 지우지 못한 것이 있습니다. 그 폴더를 열어 둔 창을 닫고 직접 지워 주세요.\n  ${left.join("\n  ")}`);
}

const args = process.argv.slice(2);
const siteAt = args.indexOf("--site");
const [site] = siteAt >= 0 ? args.splice(siteAt, 2).slice(1) : [];
try {
  if (args[0] === "remove") await remove();
  else if (args[0] === "status") await status();
  else await install(args[0], site);
} catch (e) {
  const { told, message } = /** @type {any} */ (e);
  if (!told) throw e;
  console.error(`\n${message}`);
  process.exitCode = 1;
}
// 받아 둔 연결이 남아 있어도 명령은 여기서 끝낸다. 서버에 물은 직후 바로 끄면 윈도의 Node 가 뜻 모를 오류 글을 남겨, 잠깐 두었다 끈다
await rest(400);
process.exit();
