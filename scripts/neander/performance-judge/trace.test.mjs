// ============================================================
//  한 일 찾기의 시험 — 사람이 친 말만 고르는가 · 큰 기록을 골라 읽어도 빠뜨리지 않는가 · 열쇠를 옮겨 보이지 않는가
//  npm run performance:test     (지어낸 사용자 폴더에서 돌린다. 이 PC 의 진짜 기록은 읽지 않는다)
// ============================================================
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { closeSync, mkdirSync, mkdtempSync, openSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync, writeSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { linesIn, typed, veil } from "./trace.mjs";

const TRACE = path.join(path.dirname(fileURLToPath(import.meta.url)), "trace.mjs");
/** 그날의 시각 (이 PC 의 시각) */
const at = (/** @type {number} */ d, h = 10, m = 0) => new Date(2026, 11, d, h, m).toISOString();
const row = (/** @type {object} */ o) => `${JSON.stringify(o)}\n`;
const said = (/** @type {string} */ timestamp, /** @type {unknown} */ content, more = {}) => row({ parentUuid: null, isSidechain: false, type: "user", message: { role: "user", content }, timestamp, cwd: "C:\\일터", entrypoint: "claude-vscode", ...more });
const answered = (/** @type {string} */ timestamp, /** @type {string} */ text) => row({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text }] }, timestamp, cwd: "C:\\일터" });
/**
 * 빈 사용자 폴더를 하나 꾸며 그 안에서 찾기를 돌린다. 임시 폴더에서 고친 파일은 세지 않으므로, 임시 폴더를 다른 곳으로 알려 준다.
 * @param {(o: { home: string, talk: (name: string, text: string | ((fd: number) => void)) => string, run: (...args: string[]) => string }) => void} f
 */
function pc(f) {
  const home = realpathSync.native(mkdtempSync(path.join(os.tmpdir(), "trace-")));
  try {
    const dir = path.join(home, ".claude", "projects", "C--work");
    mkdirSync(dir, { recursive: true });
    mkdirSync(path.join(home, "tmp"));
    f({
      home,
      talk(name, text) {
        const file = path.join(dir, `${name}.jsonl`);
        const fd = openSync(file, "w");
        if (typeof text === "string") writeSync(fd, text); else text(fd);
        closeSync(fd);
        return file;
      },
      run(...args) {
        const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, HOME: home, USERPROFILE: home, TEMP: path.join(home, "tmp"), TMP: path.join(home, "tmp"), TMPDIR: path.join(home, "tmp"), GIT_CONFIG_NOSYSTEM: "1" };
        const r = spawnSync(process.execPath, [TRACE, ...args], { cwd: home, env: /** @type {any} */ (env), encoding: "utf8" });
        assert.equal(r.status, 0, r.stderr);
        return r.stdout;
      },
    });
  } finally {
    rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

test("사람이 친 말만 고른다 — 프로그램이 끼워 넣은 글과 붙여 넣은 글은 빼고, 명령은 명령으로 적는다", () => {
  assert.equal(typed("사이트를 배포해 줘"), "사이트를 배포해 줘");
  assert.equal(typed([{ type: "text", text: "<ide_opened_file>a.ts</ide_opened_file>첫 화면을 고쳐 줘" }, { type: "tool_result", content: "답" }]), "첫 화면을 고쳐 줘");
  assert.equal(typed([{ type: "input_text", text: "# AGENTS.md instructions for C:\\" }]), "");
  for (const t of ["<local-command-stdout>끝</local-command-stdout>", "This session is being continued from a previous conversation", "[SYSTEM NOTIFICATION - NOT USER INPUT]\n끝남", "[Request interrupted by user]", "<task-notification>끝</task-notification>"]) assert.equal(typed(t), "", t);
  assert.equal(typed("<command-name>/loop</command-name><command-args>5m 확인</command-args>"), "/loop 5m 확인");
  assert.equal(typed("<command-name>/clear</command-name><command-args></command-args>"), "");
  assert.equal(typed(`이 글 정리해 줘\n<pasted_content id="1">${"가".repeat(300)}</pasted_content id="1">`), "이 글 정리해 줘\n(붙여 넣은 글 300자)");
});
test("친 말에 든 열쇠와 비밀번호는 가린다", () => {
  const key = `sk-or-v1-${"a1B2".repeat(12)}`;
  assert.equal(veil(`키는 ${key} 써`), "키는 (열쇠) 써");
  assert.equal(veil("비밀번호는 abcd1234 야"), "비밀번호는 (가림) 야");
  assert.equal(veil("password: hunter22"), "password: (가림)");
  assert.equal(veil("비밀번호 찾기 화면을 만들어 줘"), "비밀번호 찾기 화면을 만들어 줘");
  const part = "u7Xq".repeat(8);
  for (const [t, want] of [
    [`node setup.mjs abcd1234.${part}.${part}`, "node setup.mjs (열쇠)"], [`abcd1234..${part} 로 연결해`, "(열쇠) 로 연결해"], [`Authorization: Bearer ${part}`, "Authorization: Bearer (열쇠)"], [`client_secret: ${part}`, "client_secret: (열쇠)"],
    ["postgres://admin:pass1234@host/db 로 붙어", "postgres://admin:(가림)@host/db 로 붙어"], ["900101-1234567 이야", "(주민등록번호) 이야"], ["비번 abcd1234 로 해", "비번 (가림) 로 해"],
    ["https://sk-telecom-exhibition.vercel.app 고쳐 줘", "https://sk-telecom-exhibition.vercel.app 고쳐 줘"],
  ]) assert.equal(veil(t), want);
});
test("그 기간에 나눈 대화 · 고친 파일 · 커밋 · 만든 문서를 모으고, 프로그램이 부른 것과 기간 밖의 것은 뺀다", () => pc(({ home, talk, run }) => {
  const site = path.join(home, "Desktop", "site");
  mkdirSync(path.join(site, "app"), { recursive: true });
  const edit = (/** @type {string} */ f) => row({ type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", name: "Edit", input: { replace_all: false, file_path: f, old_string: "a", new_string: "b" } }] }, timestamp: at(30, 11), cwd: site });
  const queued = (/** @type {string} */ text, /** @type {object | undefined} */ origin = undefined, commandMode = "prompt") => row({ parentUuid: null, isSidechain: false, attachment: { type: "queued_command", prompt: [{ type: "text", text }], commandMode, ...(origin ? { origin } : {}) }, type: "attachment", timestamp: at(31, 11), cwd: site });
  talk("aaaaaaaa-0000-4000-8000-000000000001", [
    said(at(20), "옛날에 시킨 일"), row({ type: "ai-title", aiTitle: "교육 사이트 개편" }),
    said(at(30, 10), "첫 화면에 강의 시간표를 넣어 줘", { cwd: site }), edit(path.join(site, "app", "page.tsx")), edit(path.join(home, "tmp", "메모.txt")), answered(at(30, 12), "시간표를 넣고 배포했습니다."),
    said(at(30, 12, 5), [{ type: "tool_result", content: "명령의 답" }]), said(at(30, 12, 6), "다른 에이전트에게 시킨 말", { isSidechain: true }), said(at(30, 12, 7), "끼워 넣은 말", { isMeta: true }), said(at(30, 12, 8), "이어서 하는 글", { isCompactSummary: true }),
    said(at(31, 9), "비번은 abcd1234 로 걸어 줘", { cwd: site }),
    // 그림을 먼저 붙인 말 · 일하는 도중에 친 말(사람의 것만) · 사용자 폴더 맨 위의 파일을 고친 것
    said(at(31, 10), [{ type: "image", source: { type: "base64", data: "AAAA" } }, { type: "text", text: "이 그림처럼 바꿔 줘" }]), queued("하는 김에 글꼴도 바꿔 줘", { kind: "human" }), queued("옛 판이 적은 말"),
    queued("다른 에이전트가 보낸 말", { kind: "agent" }), queued("저절로 온 알림", { kind: "human" }, "task-notification"), edit(path.join(home, "할 일.md")),
  ].join(""));
  talk("bbbbbbbb-0000-4000-8000-000000000002", said(at(30), "심사해 주세요", { entrypoint: "sdk-cli" }));
  const codex = path.join(home, ".codex", "sessions", "2026", "12", "30");
  mkdirSync(codex, { recursive: true });
  const meta = (/** @type {unknown} */ source) => row({ timestamp: at(30), type: "session_meta", payload: { cwd: site, source } });
  const ask = (/** @type {string} */ text) => row({ timestamp: at(30, 13), type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text }] } });
  writeFileSync(path.join(codex, "rollout-2026-12-30T10-00-00-cccccccc-0000-4000-8000-000000000003.jsonl"), meta("vscode") + ask("가격표를 만들어 줘") + row({ timestamp: at(30, 14), type: "event_msg", payload: { type: "task_complete", last_agent_message: "가격표를 만들었습니다." } }));
  writeFileSync(path.join(codex, "rollout-2026-12-30T10-00-00-dddddddd-0000-4000-8000-000000000004.jsonl"), meta({ subagent: "review" }) + ask("저절로 도는 검토"));
  writeFileSync(path.join(home, ".codex", "session_index.jsonl"), row({ id: "cccccccc-0000-4000-8000-000000000003", thread_name: "가격표" }));
  const doc = (/** @type {string} */ name, /** @type {number} */ d) => { const f = path.join(home, "Desktop", name); writeFileSync(f, "글"); utimesSync(f, new Date(at(d)), new Date(at(d))); };
  doc("제안서.pptx", 30); doc("옛 제안서.pptx", 2); doc("메모.txt", 30);
  mkdirSync(path.join(home, "따로 둔 폴더"));
  doc(path.join("..", "따로 둔 폴더", "남의 자료.pptx"), 30);
  const git = (/** @type {string[]} */ ...args) => assert.equal(spawnSync("git", ["-C", site, "-c", "user.email=me@example.com", "-c", "user.name=나", "-c", "commit.gpgsign=false", ...args], { env: { ...process.env, GIT_AUTHOR_DATE: at(30, 15), GIT_COMMITTER_DATE: at(30, 15) }, encoding: "utf8" }).status, 0, args[0]);
  git("init", "-q"); git("config", "user.email", "me@example.com"); git("commit", "-q", "--allow-empty", "-m", "ADD: 강의 시간표");

  const out = run("--since", "2026-12-28", "--until", "2026-12-31");
  for (const t of ["[aaaaaaaa] 「교육 사이트 개편」 클로드 코드", "첫 화면에 강의 시간표를 넣어 줘", "이 그림처럼 바꿔 줘", "하는 김에 글꼴도 바꿔 줘", "옛 판이 적은 말", "비번은 (가림) 로 걸어 줘", "1개 (app", "「가격표」 코덱스", "가격표를 만들어 줘", "마지막 답: 가격표를 만들었습니다.", "내 커밋 1개", "12/30 ADD: 강의 시간표", "제안서.pptx (12/30"]) assert.ok(out.includes(t), `「${t}」가 없다\n${out}`);
  for (const t of ["다른 에이전트가 보낸 말", "저절로 온 알림", "남의 자료", "옛날에 시킨 일", "심사해 주세요", "저절로 도는 검토", "명령의 답", "다른 에이전트에게", "끼워 넣은 말", "이어서 하는 글", "옛 제안서", "메모.txt", "abcd1234"]) assert.ok(!out.includes(t), `「${t}」가 있다\n${out}`);
  const one = run("--talk", "aaaaaaaa", "--since", "2026-12-28", "--until", "2026-12-31");
  assert.ok(one.startsWith("# 「교육 사이트 개편」") && one.includes("답: 시간표를 넣고 배포했습니다.") && !one.includes("옛날에 시킨 일"), one);
  assert.match(run("--talk", "zzzz"), /찾지 못했습니다/);
}));
test("수십 메가가 넘는 기록은 골라 읽는데, 친 말을 하나도 빠뜨리지 않는다", () => pc(({ talk, run }) => {
  const words = Array.from({ length: 9 }, (_, i) => `${i + 1}번째로 시킨 일 — ${["화면", "글꼴", "영상", "표", "배포", "시험", "문서", "색", "속도"][i]}를 고쳐 줘`);
  const file = talk("eeeeeeee-0000-4000-8000-000000000005", (fd) => {
    // 명령의 답이 대부분이고, 마지막으로 친 말이 몇백 킬로마다 다시 적힌다
    const filler = (/** @type {string} */ t) => row({ type: "user", message: { role: "user", content: [{ tool_use_id: "x", type: "tool_result", content: "가나다라 ".repeat(20_000) }] }, timestamp: t });
    const size = [40, 3, 25, 1, 30, 2, 18, 9, 12];
    words.forEach((w, i) => {
      const t = at(30, 9 + i);
      writeSync(fd, said(t, w));
      for (let k = 0; k < size[i]; k++) { writeSync(fd, filler(t)); if (k % 2 === 0) writeSync(fd, row({ type: "last-prompt", lastPrompt: w.slice(0, 200), sessionId: "e" })); }
      writeSync(fd, answered(t, `${i + 1}번째 일을 마쳤습니다.`));
    });
  });
  assert.ok(statSync(file).size > 24 << 20, `${statSync(file).size}`);
  const out = run("--since", "2026-12-28", "--until", "2026-12-31");
  assert.match(out, /친 말 9번/);
  for (const w of words) assert.ok(out.includes(w), w);
  assert.ok(out.includes("마지막 답: 9번째 일을 마쳤습니다."), out);
}));
test("줄이 읽는 조각의 경계에 걸려도 통째로 한 번만 나온다", () => pc(({ talk }) => {
  const mark = '"나는 찾는 줄"';
  const lines = Array.from({ length: 14 }, (_, i) => JSON.stringify({ n: i, pad: "x".repeat(700_000 + i * 977), ...(i % 3 ? {} : { m: "나는 찾는 줄" }) }));
  const file = talk("ffffffff-0000-4000-8000-000000000006", lines.map((l) => `${l}\n`).join(""));
  const fd = openSync(file, "r");
  try {
    const all = [...linesIn(fd, 0, statSync(file).size, [Buffer.from(mark), Buffer.from('"m":')])];
    assert.deepEqual(all.map((x) => JSON.parse(x.line).n), [0, 3, 6, 9, 12]);
    const from = Buffer.byteLength(lines[0]) + 10;
    assert.deepEqual([...linesIn(fd, from, statSync(file).size, [Buffer.from(mark)])].map((x) => JSON.parse(x.line).n), [3, 6, 9, 12], "줄 한가운데에서 시작하면 그다음 줄부터 본다");
  } finally {
    closeSync(fd);
  }
}));
