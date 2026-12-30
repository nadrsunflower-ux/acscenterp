// 발주처 화면(목록 · 상세)을 실제 React 화면으로 검증한다.
// 데이터는 전부 가상 fixture 이고 모든 네트워크 요청은 가로채거나 막는다 — 운영 DB 에 닿지 않는다.
//
//   npx tsx e2e/clients-ui.mjs                 (Chromium)
//   BROWSER=webkit npx tsx e2e/clients-ui.mjs  (사파리 엔진 — 설치돼 있을 때)
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { build } from "esbuild";
import { chromium, webkit, expect } from "@playwright/test";

const engine = process.env.BROWSER === "webkit" ? webkit : chromium;
const cwd = process.cwd();
const out = path.join(cwd, "output", `clients-ui-${engine.name()}`);
const temp = await mkdtemp(path.join(os.tmpdir(), "erp-clients-"));
await mkdir(out, { recursive: true });

const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const day = (n) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 86400e3).toISOString().slice(0, 10);
const ms = (ymd, hh = 10) => Date.parse(`${ymd}T${String(hh).padStart(2, "0")}:00:00+09:00`);

// ---- 가상 데이터 --------------------------------------------------------
const list = (finance) => ({
  financeAccess: finance,
  indexing: { added: 0, more: false },
  clients: [
    { id: "c1", name: "가상 이벤트 주식회사", kind: "agency", aliases: ["VEC"], domains: ["vec.example"], contact: "홍길동", contacts: 2, projects: 3, won: 2, lost: 1, open: 0, rate: 2 / 3, active: ["가상 신년회"], lastContact: { date: day(-3), dir: "in", what: "견적 문의" }, due: { reason: "quote", date: day(-1), label: "견적 T-9 보낸 지 8일 · 가상 신년회", projectId: "p1" }, contractSum: finance ? 5_000_000 : undefined, quotedSum: finance ? 7_000_000 : undefined, lastEvent: day(-30), createdAt: 1 },
    { id: "c2", name: "개인 기획자 김가상", kind: "person", contacts: 1, contact: "김가상", projects: 1, won: 1, lost: 0, open: 0, rate: 1, active: [], contractSum: finance ? 1_000_000 : undefined, quotedSum: finance ? 0 : undefined, createdAt: 2 },
    { id: "c3", name: "가상 문화재단", kind: "public", contacts: 0, projects: 0, won: 0, lost: 0, open: 0, rate: null, active: [], createdAt: 3 },
  ],
  leads: [
    { id: "s1", name: "가상 기획사", grade: "A", month: "2027-01", order: 1, event: "가상 채용박람회", warn: "직접 입찰할지 먼저 정하기", phone: "02-000-0001", email: "a@s1.example" },
    { id: "s2", name: "가상 축제단", grade: "B", month: "2027-02", event: "가상 겨울축제", phone: "02-000-0002", lastContact: { date: day(-1), dir: "out", what: "담당자 메일 받음" } },
    { id: "s3", name: "가상 거래처", grade: "C", month: "2027-02", event: "가상 포럼", email: "c@s3.example", clientId: "c1" },
  ],
  due: [{ clientId: "c1", clientName: "가상 이벤트 주식회사", contact: "홍길동", item: { reason: "quote", date: day(-1), label: "견적 T-9 보낸 지 8일 · 가상 신년회", projectId: "p1" } }],
  unlinked: [
    { id: "p9", code: "T-9", name: "가상 문화재단 축제", client: "가상 문화재단", status: "planning", suggestion: { id: "c3", name: "가상 문화재단" } },
    { id: "p8", code: "T-8", name: "모르는 곳 행사", client: "알 수 없는 상사", status: "done" },
  ],
  candidates: [{ email: "new@lead.example", name: "새고객", company: "리드 상사", kinds: ["회사소개서 요청"], date: ms(day(-2)), subject: "[네안데르 회사소개서 요청] 새고객", count: 1, href: "/neander/mail?acct=a&box=inbox&id=m9" }],
});

/** 영업할 곳의 상세 — 프로젝트 · 견적 · 메일이 없다 */
const leadDetail = (finance) => ({
  ...detail(finance),
  client: {
    id: "s1", name: "가상 기획사", kind: "agency", contacts: [{ id: "main", name: "담당자", phone: "02-000-0001", email: "a@s1.example" }],
    note: "■ 전화 첫마디\n안녕하세요, 가상 채용박람회 때문에 전화드렸습니다.\n\n■ 메일\n제목: 가상 제안", createdAt: 1,
    ...(moved ? {} : { lead: { grade: "A", month: "2027-01", order: 1, event: "가상 채용박람회", warn: "직접 입찰할지 먼저 정하기" } }),
  },
  projects: [], quotes: [], timeline: [], due: [], files: [], keys: [],
  stats: { projects: 0, won: 0, lost: 0, open: 0, rate: null },
});
let moved = false;

const detail = (finance) => ({
  financeAccess: finance,
  client: {
    id: "c1", name: "가상 이벤트 주식회사", kind: "agency", aliases: ["VEC"], domains: ["vec.example"], website: "https://vec.example",
    contacts: [{ id: "k1", name: "홍길동", email: "hong@vec.example", phone: "010-0000-0000", role: "팀장" }, { id: "k2", name: "이가상", email: "lee@vec.example" }],
    note: "■ 지금 상태\n가상 메모", cadence: { everyMonths: 3, memo: "시즌 제안서" }, logs: [{ id: "l1", date: day(-5), kind: "call", dir: "out", text: "홍길동 팀장 통화 — 장소 확정", by: "fixture@example.com", at: 1 }], createdAt: 1,
  },
  projects: [
    { id: "p1", code: "T-1", name: "가상 신년회", status: "planning", deliveryDate: day(40), contract: finance ? 0 : undefined },
    { id: "p2", code: "T-2", name: "가상 송년회", status: "done", deliveryDate: day(-30), contract: finance ? 5_000_000 : undefined },
  ],
  quotes: [{ id: "q1", projectId: "p1", quoteNo: "T-9", title: "가상 신년회 견적", status: "sent", date: day(-8), sentDate: day(-8), supply: finance ? 7_000_000 : undefined }],
  timeline: [
    { key: "m:1", kind: "mail", at: ms(day(-3), 14), dir: "in", title: "Re: 가상 신년회 견적", detail: "홍길동 — 검토 중입니다", href: "/neander/mail?acct=a&box=inbox&id=m1" },
    { key: "q:q1", kind: "quote", at: ms(day(-8)), dateOnly: true, dir: "out", title: "견적 T-9 보냄", detail: "가상 신년회 견적 · 가상 신년회", href: "/neander/projects/p1", amount: finance ? 7_000_000 : undefined },
    { key: "m:2", kind: "mail", at: ms(day(-8), 11), dir: "out", title: "[네안데르] 가상 신년회 견적서", detail: "홍길동 — 견적서 보내드립니다", files: ["견적서_T-9.pdf"], href: "/neander/mail?acct=a&box=sent&id=m2" },
    { key: "l:l1", kind: "log", at: ms(day(-5)), dateOnly: true, dir: "out", title: "홍길동 팀장 통화 — 장소 확정", by: "fixture@example.com", logId: "l1", logKind: "call" },
    { key: "i:1", kind: "inquiry", at: ms(day(-12), 9), dir: "in", title: "홈페이지 문의", detail: "홍길동 · 가상 이벤트" },
  ],
  due: [{ reason: "quote", date: day(-1), label: "견적 T-9 보낸 지 8일 · 가상 신년회", projectId: "p1" }],
  files: [{ name: "견적서_T-9.pdf", date: ms(day(-8), 11), subject: "[네안데르] 가상 신년회 견적서", href: "/neander/mail?acct=a&box=sent&id=m2" }],
  stats: { projects: 2, won: 1, lost: 0, open: 1, rate: 1, contractSum: finance ? 5_000_000 : undefined, quotedSum: finance ? 7_000_000 : undefined, lastContact: day(-3) },
  keys: ["hong@vec.example", "@vec.example"],
  accounts: [{ key: "a", address: "ok@neander.co.kr", team: false }, { key: "b", address: "team@gmail.example", team: true }],
  templates: [{ id: "t1", name: "회사소개서 + 포트폴리오", subject: "[네안데르] {발주처} 소개", text: "{담당자} 님 안녕하세요", files: [{ id: "f1", name: "회사소개서.pdf", type: "application/pdf", size: 1000 }], createdAt: 1 }],
});

const mocks = {
  auth: `const user={getIdToken:async()=>'fixture-only',email:'fixture@example.com'};export const getNeanderAuth=()=>({currentUser:user,onAuthStateChanged(callback){queueMicrotask(()=>callback(user));return()=>{}}});export const getNeanderDb=()=>({});export const getNeanderApp=()=>({});export const getNeanderStorage=()=>({});`,
  shell: `export const ToolbarPortal=({children})=>children;export const useCrumbTail=()=>{};export const useShellContext=()=>({});export const useDockReservation=()=>{};`,
  navigation: `export const useParams=()=>({id:window.__id??'c1'});export const usePathname=()=>'/neander/clients';export const useSearchParams=()=>new URLSearchParams();export const useRouter=()=>({push(h){(window.__pushed??=[]).push(h)},replace(){},prefetch(){},back(){}});`,
  link: `import {forwardRef} from 'react';export default forwardRef(function Link({href,children,prefetch,replace,scroll,...props},ref){return <a ref={ref} href={typeof href==='string'?href:'#'} onClick={(e)=>{e.preventDefault();(window.__clicked??=[]).push(href)}} {...props}>{children}</a>});`,
};

async function bundle(entry) {
  const r = await build({
    absWorkingDir: cwd, bundle: true, write: false, outfile: path.join(temp, "fixture.js"),
    format: "iife", platform: "browser", jsx: "automatic", logLevel: "silent",
    define: { "process.env.NODE_ENV": '"test"' },
    stdin: { resolveDir: cwd, loader: "tsx", contents: `
import {createRoot} from 'react-dom/client';
import Page from '${entry}';
import {ConfirmProvider,ToastProvider} from './components/neander/ui';
createRoot(document.getElementById('root')).render(<div data-app="neander" id="fixture-app"><ConfirmProvider><ToastProvider><Page/></ToastProvider></ConfirmProvider></div>);` },
    plugins: [{ name: "clients-fixtures", setup(b) {
      b.onResolve({ filter: /^@\/lib\/neander\/firebase$/ }, () => ({ path: "auth", namespace: "fixture" }));
      b.onResolve({ filter: /^@\/components\/neander\/shell\/context$/ }, () => ({ path: "shell", namespace: "fixture" }));
      b.onResolve({ filter: /^next\/navigation$/ }, () => ({ path: "navigation", namespace: "fixture" }));
      b.onResolve({ filter: /^next\/link$/ }, () => ({ path: "link", namespace: "fixture" }));
      b.onLoad({ filter: /.*/, namespace: "fixture" }, ({ path: name }) => ({ contents: mocks[name], loader: "tsx", resolveDir: cwd }));
    } }],
  });
  return { js: r.outputFiles.find((f) => f.path.endsWith(".js")).text, css: r.outputFiles.filter((f) => f.path.endsWith(".css")).map((f) => f.text).join("\n") };
}

let browser;
let page;
const errors = [];
const posts = [];
const checks = [];

async function open(entry, finance, id = "c1") {
  const { js, css: extra } = await bundle(entry);
  page = await browser.newPage({ viewport: { width: 1500, height: 1100 }, timezoneId: "Asia/Seoul" });
  page.setDefaultTimeout(7_000);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript((clientId) => {
    window.__id = clientId;
    window.process = { env: { NODE_ENV: "test" }, browser: true };
  }, id);
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.host === "localhost:43167" && url.pathname === "/fixture") {
      return route.fulfill({ contentType: "text/html; charset=utf-8", body: '<!doctype html><html lang="ko"><head><meta charset="utf-8"></head><body><div id="root"></div></body></html>' });
    }
    if (url.pathname === "/api/neander/clients" && req.method() === "GET") {
      const id = url.searchParams.get("id");
      const view = url.searchParams.get("view");
      if (view === "templates") return route.fulfill({ contentType: "application/json", body: JSON.stringify({ templates: detail(finance).templates }) });
      const body = id === "s1" ? leadDetail(finance) : id ? detail(finance) : view === "options" ? { clients: list(finance).clients.map(({ id, name, kind, aliases }) => ({ id, name, kind, aliases })) } : list(finance);
      return route.fulfill({ contentType: "application/json", body: JSON.stringify(body) });
    }
    if (url.pathname === "/api/neander/projects" && req.method() === "GET") {
      return route.fulfill({ contentType: "application/json", body: JSON.stringify({ financeAccess: finance, projects: [{ id: "p7", code: "T-7", name: "아직 발주처 없는 행사", status: "planning", client: "가상" }] }) });
    }
    if (url.pathname === "/api/neander/clients" && req.method() === "POST") {
      const body = req.postDataJSON();
      posts.push(body);
      if (body.action === "lead.promote") moved = true;
      if (body.action === "template.save") return route.fulfill({ contentType: "application/json", body: JSON.stringify({ template: { files: [], createdAt: 1, ...body.template, id: body.template.id ?? "t2" } }) });
      const reply = body.action === "draft" ? { acct: body.acct, id: "d1" } : body.action === "log.add" ? { ok: true, log: { ...body.log, id: "l2", at: 2 } } : body.action === "candidate.create" ? { id: "c9" } : { ok: true, updatedAt: 3 };
      return route.fulfill({ contentType: "application/json", body: JSON.stringify(reply) });
    }
    return route.abort("blockedbyclient");
  });
  await page.goto("http://localhost:43167/fixture");
  await page.addStyleTag({ content: css + extra });
  await page.addScriptTag({ content: js });
}

let css;
try {
  await writeFile(path.join(temp, "tw.css"), "@tailwind base;\n@tailwind components;\n@tailwind utilities;\n");
  execFileSync(process.execPath, [path.join(cwd, "node_modules/tailwindcss/lib/cli.js"), "-c", path.join(cwd, "tailwind.config.ts"), "-i", path.join(temp, "tw.css"), "-o", path.join(temp, "out.css"), "--minify"], { cwd, stdio: "pipe" });
  css = (await readFile(path.join(temp, "out.css"), "utf8")) + (await readFile(path.join(cwd, "app/neander/neander.css"), "utf8")) + "\nbody{margin:0;font-family:system-ui,sans-serif}#fixture-app{min-height:100vh;padding:24px;background:rgb(var(--nd-bg-page))}\n";
  browser = await engine.launch({ headless: true });

  // ================= 목록 (재무 권한) =================
  await open("./app/neander/clients/page.neander.tsx", true);
  await expect(page.getByRole("heading", { name: "발주처", level: 1 })).toBeVisible();
  const table = page.getByRole("table", { name: "발주처 목록" });
  await expect(table.locator("tbody tr")).toHaveCount(3);
  await expect(table).toContainText("가상 이벤트 주식회사");
  await expect(table).toContainText("67%");
  await expect(table).toContainText("5,000,000");
  await expect(table).toContainText("견적 답 기다림");
  await page.screenshot({ path: path.join(out, "1-list.png"), fullPage: true });
  checks.push("목록 · 수주율 · 계약 합계 · 다음 연락");

  await page.getByLabel("발주처 검색").fill("기획자");
  await expect(table.locator("tbody tr")).toHaveCount(1);
  await page.getByLabel("발주처 검색").fill("");
  await page.getByRole("radio", { name: "기관 · 학교" }).click().catch(async () => page.getByRole("button", { name: "기관 · 학교" }).click());
  await expect(table.locator("tbody tr")).toHaveCount(1);
  checks.push("검색 · 구분 거르기");

  // ---- 영업할 곳 — 발주처 목록과 섞이지 않는다
  await page.getByLabel("구분", { exact: true }).getByText("전체", { exact: true }).click();
  await expect(table.locator("tbody tr")).toHaveCount(3);
  await expect(table).not.toContainText("가상 기획사");
  await page.getByRole("tab", { name: /영업할 곳/ }).click();
  assert.equal(new URL(page.url()).hash, "#leads");
  const leads = page.getByRole("table", { name: "영업할 곳 목록" });
  await expect(leads.locator("tbody tr")).toHaveCount(3);
  await expect(leads.locator("tbody tr").first()).toContainText("02-000-0001");
  await expect(leads).toContainText("직접 입찰할지 먼저 정하기");
  await expect(leads).toContainText("이미 거래한 발주처");
  await expect(leads).toContainText("메일만 있음");
  await page.screenshot({ path: path.join(out, "1b-leads.png"), fullPage: true });
  await page.getByLabel("전화할 때").selectOption("2027-02");
  await expect(leads.locator("tbody tr")).toHaveCount(2);
  await page.getByLabel("연락했는지").getByText("연락함").click();
  await expect(leads.locator("tbody tr")).toHaveCount(1);
  await expect(leads).toContainText("담당자 메일 받음");
  await page.getByLabel("연락했는지").getByText("전체").click();
  await page.getByLabel("전화할 때").selectOption("first");
  await expect(leads.locator("tbody tr")).toHaveCount(1);
  await page.getByLabel("전화할 때").selectOption("all");
  await page.getByLabel("영업할 곳 검색").fill("겨울축제");
  await expect(leads.locator("tbody tr")).toHaveCount(1);
  await page.getByLabel("영업할 곳 검색").fill("");
  await leads.locator("tbody tr").first().click();
  await expect.poll(() => page.evaluate(() => window.__pushed?.at(-1))).toBe("/neander/clients/s1#info");
  await page.getByRole("button", { name: "영업할 곳 추가" }).click();
  const add = page.getByRole("dialog", { name: "영업할 곳 추가" });
  await add.getByLabel("사명 (개인이면 이름)").fill("새 기획사");
  await add.getByRole("button", { name: "만들기" }).click();
  await expect.poll(() => posts.find((p) => p.action === "save" && !p.id)?.patch?.lead?.grade).toBe("B");
  posts.splice(posts.findIndex((p) => p.action === "save" && !p.id), 1);
  checks.push("영업할 곳 탭 — 발주처와 따로 · 달 · 연락 · 먼저 걸 곳 거르기 · 추가");

  await page.getByRole("tab", { name: /연락할 곳/ }).click();
  assert.equal(new URL(page.url()).hash, "#due");
  await expect(page.getByRole("list", { name: "연락할 곳" })).toContainText("견적 T-9 보낸 지 8일");
  checks.push("연락할 곳 탭 · 주소 해시");

  await page.getByRole("tab", { name: /연결 대기/ }).click();
  await page.getByRole("button", { name: "가상 문화재단에 연결" }).click();
  await expect.poll(() => posts.find((p) => p.action === "link")).toBeTruthy();
  assert.deepEqual(posts.find((p) => p.action === "link"), { action: "link", projectIds: ["p9"], clientId: "c3" });
  await page.getByRole("button", { name: "고르기" }).nth(1).click();
  const picker = page.getByRole("dialog", { name: "발주처 고르기" });
  await expect(picker).toBeVisible();
  await picker.getByRole("button", { name: /발주처 없음/ }).click();
  await expect.poll(() => posts.filter((p) => p.action === "link").length).toBe(2);
  assert.equal(posts.filter((p) => p.action === "link")[1].clientId, "-");
  checks.push("연결 대기 — 추천 연결 · 고르기 창 · 발주처 없음");

  await page.getByRole("tab", { name: /새 후보/ }).click();
  await page.getByRole("button", { name: "넘기기" }).click();
  await expect.poll(() => posts.find((p) => p.action === "candidate.dismiss")?.email).toBe("new@lead.example");
  checks.push("새 후보 넘기기");

  await page.getByRole("tab", { name: "보고" }).click();
  const report = page.getByRole("table", { name: "발주처별 보고" });
  await expect(report).toContainText("6,000,000");
  await page.screenshot({ path: path.join(out, "2-report.png"), fullPage: true });
  checks.push("보고 합계");
  await page.close();

  // ================= 목록 (재무 권한 없음) =================
  await open("./app/neander/clients/page.neander.tsx", false);
  await expect(page.getByRole("table", { name: "발주처 목록" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "계약 합계" })).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText("5,000,000");
  checks.push("재무 권한 없으면 금액 칸 없음");
  await page.close();

  // ================= 상세 =================
  await open("./app/neander/clients/[id]/page.neander.tsx", true);
  await expect(page.getByRole("heading", { name: "가상 이벤트 주식회사", level: 1 })).toBeVisible();
  await expect(page.getByLabel("연락할 때")).toContainText("견적 T-9 보낸 지 8일");
  await expect(page.locator("ol li")).toHaveCount(5);
  await expect(page.getByText("견적서_T-9.pdf").first()).toBeVisible();
  await page.screenshot({ path: path.join(out, "3-detail.png"), fullPage: true });
  await page.getByRole("radio", { name: "손 기록" }).click().catch(async () => page.getByRole("button", { name: "손 기록" }).click());
  await expect(page.locator("ol li")).toHaveCount(1);
  checks.push("소통 기록 · 거르기");

  await page.getByLabel("내용").fill("이가상 님 카톡 — 다음 주 회신");
  await page.getByRole("button", { name: "기록 더하기" }).click();
  await expect.poll(() => posts.find((p) => p.action === "log.add")?.log?.text).toBe("이가상 님 카톡 — 다음 주 회신");
  checks.push("손 기록 더하기");

  await page.getByRole("tab", { name: /프로젝트/ }).click();
  await expect(page.getByRole("table", { name: "이 발주처의 프로젝트" })).toContainText("가상 송년회");
  await page.getByRole("button", { name: "프로젝트 연결" }).click();
  const pp = page.getByRole("dialog", { name: "프로젝트 연결" });
  await pp.getByRole("button", { name: "연결" }).click();
  await expect.poll(() => posts.filter((p) => p.action === "link").length).toBe(3);
  assert.deepEqual(posts.filter((p) => p.action === "link")[2], { action: "link", projectIds: ["p7"], clientId: "c1" });
  await page.keyboard.press("Escape");
  checks.push("프로젝트 연결");

  await page.getByRole("tab", { name: /정보/ }).click();
  assert.equal(new URL(page.url()).hash, "#info");
  const name = page.getByLabel("사명 (개인이면 이름)");
  await name.fill("가상 이벤트 (주)");
  await expect.poll(() => posts.find((p) => p.action === "save")?.patch?.name, { timeout: 6_000 }).toBe("가상 이벤트 (주)");
  assert.deepEqual(Object.keys(posts.find((p) => p.action === "save").patch), ["name"], "바뀐 칸만 보낸다");
  await page.getByRole("button", { name: "담당자 추가" }).click();
  await page.getByLabel("이름").last().fill("박새담당");
  await expect.poll(() => posts.filter((p) => p.action === "save").at(-1)?.patch?.contacts?.length, { timeout: 6_000 }).toBe(3);
  await page.screenshot({ path: path.join(out, "4-info.png"), fullPage: true });
  checks.push("정보 바로 저장 — 바뀐 칸만 · 담당자 추가");

  await page.getByRole("button", { name: "연락하기" }).click();
  const cd = page.getByRole("dialog", { name: /연락하기/ });
  await cd.getByLabel("서식").selectOption("t1");
  await expect(cd).toContainText("첨부: 회사소개서.pdf");
  await cd.getByRole("button", { name: "메일 초안 열기" }).click();
  await expect.poll(() => posts.find((p) => p.action === "draft")).toBeTruthy();
  assert.deepEqual(posts.find((p) => p.action === "draft"), { action: "draft", clientId: "c1", contactIds: ["k1"], templateId: "t1", acct: "a" });
  await expect.poll(() => page.evaluate(() => window.__pushed?.at(-1))).toBe("/neander/mail?acct=a&box=drafts&id=d1");
  checks.push("연락하기 — 서식 · 첫 담당자 · 회사 계정 → 메일 초안으로");
  await page.close();

  // ================= 영업할 곳 상세 =================
  await open("./app/neander/clients/[id]/page.neander.tsx", true, "s1");
  const lead = page.getByRole("region", { name: "영업", exact: true });
  await expect(lead).toContainText("02-000-0001");
  await expect(lead).toContainText("가상 채용박람회");
  await expect(page.getByText("수주율")).toHaveCount(0);
  await page.getByRole("tab", { name: /제안 자료/ }).click();
  await expect(page.getByText("안녕하세요, 가상 채용박람회 때문에 전화드렸습니다.")).toBeVisible();
  await page.screenshot({ path: path.join(out, "4b-lead.png"), fullPage: true });
  const saves = posts.filter((p) => p.action === "save").length;
  await page.getByLabel("등급").selectOption("C");
  await expect.poll(() => posts.filter((p) => p.action === "save").length, { timeout: 6_000 }).toBe(saves + 1);
  assert.deepEqual(posts.filter((p) => p.action === "save").at(-1).patch, { lead: { grade: "C", month: "2027-01", order: 1, event: "가상 채용박람회", warn: "직접 입찰할지 먼저 정하기" } });
  await page.getByRole("button", { name: "발주처로 옮기기" }).click();
  await page.getByRole("button", { name: "옮기기", exact: true }).click();
  await expect.poll(() => posts.find((p) => p.action === "lead.promote")?.id).toBe("s1");
  await expect(page.getByText("수주율")).toBeVisible();
  await expect(page.getByRole("button", { name: "발주처로 옮기기" })).toHaveCount(0);
  checks.push("영업할 곳 상세 — 전화번호 · 제안 자료 · 등급 저장 · 발주처로 옮기기");
  await page.close();

  // ================= 상세 (재무 권한 없음) =================
  await open("./app/neander/clients/[id]/page.neander.tsx", false);
  await expect(page.getByRole("heading", { name: "가상 이벤트 주식회사", level: 1 })).toBeVisible();
  await expect(page.locator("body")).not.toContainText("7,000,000");
  await expect(page.getByText("계약 합계 (공급가액)")).toHaveCount(0);
  checks.push("상세 — 재무 권한 없으면 금액 없음");

  await page.close();

  // ================= 연락 서식 =================
  await open("./app/neander/client-templates/page.neander.tsx", true);
  await expect(page.getByRole("heading", { name: "연락 서식", level: 1 })).toBeVisible();
  await expect(page.getByText("회사소개서.pdf")).toBeVisible();
  await page.getByLabel("메일 제목").fill("[네안데르] {발주처} 연말 제안");
  await expect.poll(() => posts.find((p) => p.action === "template.save")?.template?.subject, { timeout: 6_000 }).toBe("[네안데르] {발주처} 연말 제안");
  assert.equal(posts.find((p) => p.action === "template.save").template.files.length, 1, "첨부는 그대로 실린다");
  await page.getByRole("button", { name: "서식 추가" }).click();
  await expect.poll(() => posts.filter((p) => p.action === "template.save" && !p.template.id).length).toBe(1);
  await page.screenshot({ path: path.join(out, "5-templates.png"), fullPage: true });
  checks.push("연락 서식 — 바로 저장 · 첨부 유지 · 새 서식");

  assert.deepEqual(errors, [], "브라우저 런타임 오류 없음");
  await writeFile(path.join(out, "report.json"), JSON.stringify({ passed: true, engine: engine.name(), checks, posts: posts.length }, null, 2));
  console.log(`PASS 발주처 화면 (${engine.name()}): ${checks.join(" / ")} · 쓰기 요청 ${posts.length}번 전부 가로챔 · 캡처 ${out}`);
} catch (error) {
  await page?.screenshot({ path: path.join(out, "failure.png"), fullPage: true }).catch(() => {});
  console.error("errors:", errors, "\nposts:", JSON.stringify(posts.slice(-3)));
  throw error;
} finally {
  await browser?.close();
  await rm(temp, { recursive: true, force: true });
}
