// 프로젝트 워크스페이스 상세(재무 권한자)의 탭 여섯 — 「한눈에」 밖의 탭도 큰 글씨 · 큰 칸으로 나오는지 캡처한다.
// 재무 › 프로젝트 손익(glance 없음)은 예전 촘촘한 모양 그대로인지도 본다.
// 데이터는 전부 가상 fixture 이며 모든 네트워크 요청은 가로채거나 차단한다 — 운영 DB 에 닿지 않는다.
//
//   npx tsx e2e/project-detail-tabs-ui.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { build } from "esbuild";
import { chromium, expect } from "@playwright/test";

const cwd = process.cwd();
const out = path.join(cwd, "output", "project-detail-tabs-ui");
const temp = await mkdtemp(path.join(os.tmpdir(), "erp-project-tabs-"));
await mkdir(out, { recursive: true });

const project = {
  id: "fixture", code: "PJ-2612-99", name: "2026 가상 송년회 — 함성 인식 팀 대결 게임", status: "planning", entities: ["네안데르"],
  client: "가상마케팅", contractAmount: 5_000_000, vatMode: "excluded", createdAt: 0,
  startDate: "2026-12-18", endDate: "2026-12-18", deliveryDate: "2026-12-17", equipment: { photobooth: 1 },
  installments: [
    { id: "i1", kind: "선금", amount: 2_500_000, vat: 250_000, dueDate: "2026-12-10" },
    { id: "i2", kind: "잔금", amount: 2_500_000, vat: 250_000, dueDate: "2026-12-31" },
  ],
  revenues: [{ id: "r1", label: "현장 추가 운영", amount: 300_000 }],
  lines: [
    { id: "l1", category: "물품", item: "버저 세트", qty: 4, unitPrice: 50_000, actual: 210_000, done: true },
    { id: "l2", category: "인쇄물", item: "점수판", qty: 1, unitPrice: 120_000 },
    { id: "l3", category: "인건비", item: "진행요원 2명", qty: 2, unit: "인일", unitPrice: 150_000, vendor: "프리랜서" },
  ],
  labor: [{ id: "s1", name: "이동주", days: 1, dayRate: 200_000 }],
  todos: [{ id: "t1", text: "회신 받기" }, { id: "t2", text: "장비 점검", done: true }],
  lessons: "다음엔 버저를 한 세트 더 챙긴다",
  note: "■ 지금 상태\n견적 보냄 · 회신 기다림\n\n■ 행사\n- 가상 호텔 · 12/18",
};
const fixture = { projects: [project], docs: [], transactions: [], accounts: [], paymentMethods: [], vendorRules: [], loading: false };
const mocks = {
  finance: `export const useFinance=()=>({...window.__projectFixture,refresh:async()=>{}});export const useFinanceOptional=useFinance;`,
  auth: `const user={getIdToken:async()=>'fixture-only',email:'fixture@example.com'};export const getNeanderAuth=()=>({currentUser:user,onAuthStateChanged(callback){queueMicrotask(()=>callback(user));return()=>{}}});export const getNeanderDb=()=>({});export const getNeanderApp=()=>({});export const getNeanderStorage=()=>({});export const NEANDER_COL=new Proxy({},{get:(_,k)=>String(k)});`,
  shell: `export const ToolbarPortal=({children})=>children;export const useCrumbTail=()=>{};export const useShellContext=()=>({});export const useDockReservation=()=>{};`,
  navigation: `export const useParams=()=>({id:'fixture'});export const usePathname=()=>'/neander/projects/fixture';export const useSearchParams=()=>new URLSearchParams();export const useRouter=()=>({push(){},replace(){},prefetch(){},back(){}});`,
  link: `import {forwardRef} from 'react';export default forwardRef(function Link({href,children,prefetch,replace,scroll,...props},ref){return <a ref={ref} href={typeof href==='string'?href:'#'} {...props}>{children}</a>});`,
};

let browser;
const errors = [];
const requests = [];
try {
  const bundle = await build({
    absWorkingDir: cwd, bundle: true, write: false, outfile: path.join(temp, "fixture.js"),
    format: "iife", platform: "browser", jsx: "automatic", logLevel: "silent",
    define: { "process.env.NODE_ENV": '"test"' },
    stdin: { resolveDir: cwd, loader: "tsx", contents: `
import {createRoot} from 'react-dom/client';
import {ProjectDetailEditor} from './components/neander/finance/ProjectDetailEditor.tsx';
import {ConfirmProvider,ToastProvider} from './components/neander/ui';
const glance = new URLSearchParams(location.search).get('glance') !== '0';
createRoot(document.getElementById('root')).render(<div data-app="neander" id="fixture-app"><ConfirmProvider><ToastProvider><ProjectDetailEditor id="fixture" listHref="/neander/projects" glance={glance}/></ToastProvider></ConfirmProvider></div>);` },
    plugins: [{ name: "project-tabs-fixtures", setup(builder) {
      builder.onResolve({ filter: /(?:^|\/)FinanceProvider$/ }, () => ({ path: "finance", namespace: "fixture" }));
      builder.onResolve({ filter: /^@\/lib\/neander\/firebase$/ }, () => ({ path: "auth", namespace: "fixture" }));
      builder.onResolve({ filter: /^@\/components\/neander\/shell\/context$/ }, () => ({ path: "shell", namespace: "fixture" }));
      builder.onResolve({ filter: /^next\/navigation$/ }, () => ({ path: "navigation", namespace: "fixture" }));
      builder.onResolve({ filter: /^next\/link$/ }, () => ({ path: "link", namespace: "fixture" }));
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, ({ path: name }) => ({ contents: mocks[name], loader: "tsx", resolveDir: cwd }));
    } }],
  });
  await writeFile(path.join(temp, "tailwind-input.css"), "@tailwind base;\n@tailwind components;\n@tailwind utilities;\n");
  execFileSync(process.execPath, [path.join(cwd, "node_modules/tailwindcss/lib/cli.js"), "-c", path.join(cwd, "tailwind.config.ts"), "-i", path.join(temp, "tailwind-input.css"), "-o", path.join(temp, "tailwind.css"), "--minify"], { cwd, stdio: "pipe" });
  const css = await readFile(path.join(temp, "tailwind.css"), "utf8")
    + await readFile(path.join(cwd, "app/neander/neander.css"), "utf8")
    + "\nbody{margin:0;font-family:system-ui,sans-serif}#fixture-app{min-height:100vh;padding:24px;background:rgb(var(--nd-bg-page))}\n"
    + bundle.outputFiles.filter((file) => file.path.endsWith(".css")).map((file) => file.text).join("\n");
  const js = bundle.outputFiles.find((file) => file.path.endsWith(".js")).text;

  browser = await chromium.launch({ headless: true });
  async function open(glance) {
    const page = await browser.newPage({ viewport: { width: 1600, height: 1100 }, timezoneId: "Asia/Seoul" });
    page.setDefaultTimeout(7_000);
    page.on("pageerror", (error) => errors.push(error.message));
    await page.addInitScript((data) => {
      window.__projectFixture = data;
      window.process = { env: { NODE_ENV: "test" }, browser: true };
    }, fixture);
    await page.route("**/*", async (route) => {
      const request = route.request(), url = new URL(request.url());
      requests.push({ method: request.method(), host: url.host, path: url.pathname });
      if (url.host === "localhost:43167" && url.pathname === "/fixture" && request.method() === "GET") {
        return route.fulfill({ contentType: "text/html; charset=utf-8", body: '<!doctype html><html lang="ko"><head><meta charset="utf-8"></head><body><div id="root"></div></body></html>' });
      }
      return route.abort("blockedbyclient");
    });
    await page.goto(`http://localhost:43167/fixture?glance=${glance ? 1 : 0}`);
    await page.addStyleTag({ content: css });
    await page.addScriptTag({ content: js });
    return page;
  }

  // 워크스페이스 — 탭마다 캡처
  const page = await open(true);
  const tabs = [["glance", "한눈에"], ["overview", "개요 · 고치기"], ["docs", /견적 · 계약/], ["revenue", /수입 · 입금/], ["expense", /지출 · 인건비/], ["ledger", /원장대조/]];
  for (const [key, name] of tabs) {
    await page.getByRole("tab", { name }).click();
    await page.waitForTimeout(250);
    await page.locator("#fixture-app").screenshot({ path: path.join(out, `ws-${key}.png`), animations: "disabled" });
  }
  // 큰 글씨 범위 — 개요의 입력칸 라벨이 15px 로 커졌는가
  await page.getByRole("tab", { name: "개요 · 고치기" }).click();
  const labelPx = await page.locator(".nd-field-label").first().evaluate((el) => getComputedStyle(el).fontSize);
  assert.equal(labelPx, "15px", "워크스페이스 라벨 15px");

  // 재무 › 프로젝트 손익 — 예전 그대로(라벨 12px)
  const fin = await open(false);
  await fin.getByRole("tab", { name: "개요" }).click();
  const finPx = await fin.locator(".nd-field-label").first().evaluate((el) => getComputedStyle(el).fontSize);
  assert.equal(finPx, "12px", "재무 화면 라벨은 그대로 12px");
  await fin.locator("#fixture-app").screenshot({ path: path.join(out, "fin-overview.png"), animations: "disabled" });

  assert.deepEqual(errors, [], "브라우저 런타임 오류 없음");
  const stray = requests.filter((r) => r.method !== "GET");
  assert.deepEqual(stray, [], "쓰기 요청 없음");
  console.log(`PASS 프로젝트 상세 탭 큰 글씨 · 재무 화면 그대로 · 캡처 ${out}`);
} finally {
  await browser?.close();
  await rm(temp, { recursive: true, force: true });
}
