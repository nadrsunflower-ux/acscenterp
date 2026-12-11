// 프로젝트 「주」 보기(시간 칸 · 인력 배지 · 장비 시간 계산)를 실제 React 화면으로 검증한다.
// 데이터는 전부 가상 fixture — 팀 일정 저장(lib/neander/db/schedules)은 메모리로 바꾸고 네트워크는 모두 막는다.
//
//   npx tsx e2e/projects-week-ui.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { build } from "esbuild";
import { chromium, expect } from "@playwright/test";

const cwd = process.cwd();
const out = path.join(cwd, "output", "projects-week-ui");
const temp = await mkdtemp(path.join(os.tmpdir(), "erp-week-"));
await mkdir(out, { recursive: true });

const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const day = (n) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 86400e3).toISOString().slice(0, 10);
// 다음 주 일요일 기준 — 화(2) · 수(3) (지난 날 경고는 띠에 안 나와서 앞으로 올 주로)
const sun = day(-new Date(`${today}T00:00:00Z`).getUTCDay());
const at = (n) => new Date(Date.parse(`${sun}T00:00:00Z`) + (n + 7) * 86400e3).toISOString().slice(0, 10);
const TUE = at(2);
const WED = at(3);

const items = [
  { id: "pa", code: "T-1", name: "2026 가상 박람회 — AI 체험존", status: "active", startDate: WED, endDate: WED, deliveryDate: TUE, equipment: { photobooth: 2, kiosk: 2 }, todosLeft: 0 },
  { id: "pb", code: "T-2", name: "2026 가상 시상식 — AI 체험 부스", status: "active", startDate: TUE, endDate: TUE, deliveryDate: TUE, equipment: { photobooth: 2, kiosk: 2 }, todosLeft: 0 },
  { id: "pc", code: "T-3", name: "2026 가상 팝업 — AI 포토부스", status: "planning", startDate: TUE, endDate: TUE, equipment: { photobooth: 1 }, todosLeft: 0 },
];
const members = [
  { id: "m1", name: "이가상", color: "#2563eb", createdAt: 1 },
  { id: "m2", name: "김시험", color: "#16a34a", createdAt: 1 },
];
const schedules = [
  { id: "s1", date: TUE, startTime: "09:00", endTime: "11:30", title: "[T-1 가상 박람회] 1차 설치", projectId: "pa", targetIds: ["m1", "m2"], equipment: { photobooth: 1, kiosk: 2 } },
  { id: "s2", date: TUE, startTime: "12:00", endTime: "15:30", title: "[T-2 가상 시상식] 출발 · 세팅", projectId: "pb", targetIds: ["m1"], guests: ["헬라"], equipment: { photobooth: 2, kiosk: 2 } },
  { id: "s3", date: TUE, startTime: "20:00", endTime: "21:00", title: "[T-2 가상 시상식] 철수", projectId: "pb", targetIds: ["m1"], guests: ["헬라"] },
  { id: "s4", date: WED, startTime: "07:30", endTime: "09:00", title: "[T-1 가상 박람회] 2차 설치", projectId: "pa", targetIds: ["m2"], equipment: { photobooth: 1 } },
  { id: "s5", date: WED, startTime: "18:00", endTime: "20:00", title: "[T-1 가상 박람회] 철수", projectId: "pa", targetIds: ["m1", "m2"] },
  { id: "s6", date: WED, title: "하루 종일 일정", targetIds: [] },
];

const mocks = {
  auth: `export const getNeanderAuth=()=>({currentUser:null,onAuthStateChanged(){return()=>{}}});export const getNeanderDb=()=>({});export const NEANDER_COL={schedules:'s'};`,
  schedules: `let data=${JSON.stringify(schedules)};const subs=new Set();const emit=()=>subs.forEach(f=>f([...data]));
export function subscribeSchedules(cb){subs.add(cb);queueMicrotask(()=>cb([...data]));return()=>subs.delete(cb)}
export async function addSchedule(i){(window.__writes??=[]).push(['add',i]);data=[...data,{...i,id:'n'+data.length}];emit()}
export async function updateSchedule(id,p){(window.__writes??=[]).push(['update',id,p]);data=data.map(s=>s.id===id?{...s,...p}:s);emit()}
export async function deleteSchedule(id){(window.__writes??=[]).push(['delete',id]);data=data.filter(s=>s.id!==id);emit()}`,
  appdata: `export const useAppData=()=>({members:${JSON.stringify(members)}});`,
  shell: `export const ToolbarPortal=({children})=>children;export const useCrumbTail=()=>{};export const useShellContext=()=>({});export const useDockReservation=()=>{};`,
  navigation: `export const useParams=()=>({});export const usePathname=()=>'/neander/projects';export const useSearchParams=()=>new URLSearchParams();export const useRouter=()=>({push(){},replace(){},prefetch(){},back(){}});`,
  link: `import {forwardRef} from 'react';export default forwardRef(function Link({href,children,prefetch,replace,scroll,...props},ref){return <a ref={ref} href={typeof href==='string'?href:'#'} onClick={(e)=>e.preventDefault()} {...props}>{children}</a>});`,
};

const r = await build({
  absWorkingDir: cwd, bundle: true, write: false, outfile: path.join(temp, "fixture.js"),
  format: "iife", platform: "browser", jsx: "automatic", logLevel: "silent",
  define: { "process.env.NODE_ENV": '"test"' },
  stdin: { resolveDir: cwd, loader: "tsx", contents: `
import {createRoot} from 'react-dom/client';
import {ProjectBoard} from './components/neander/projects/ProjectBoard';
import {ConfirmProvider,ToastProvider} from './components/neander/ui';
localStorage.setItem('nd.projects.view', JSON.stringify('week'));
createRoot(document.getElementById('root')).render(<div data-app="neander" id="fixture-app"><ConfirmProvider><ToastProvider>
<ProjectBoard items={${JSON.stringify(items)}} money={false} detailHref={(id)=>'/p/'+id} renderTable={()=>null} description="가상"/>
</ToastProvider></ConfirmProvider></div>);` },
  plugins: [{ name: "week-fixtures", setup(b) {
    b.onResolve({ filter: /^@\/lib\/neander\/firebase$/ }, () => ({ path: "auth", namespace: "fixture" }));
    b.onResolve({ filter: /^@\/lib\/neander\/db\/schedules$/ }, () => ({ path: "schedules", namespace: "fixture" }));
    b.onResolve({ filter: /^@\/components\/neander\/app-data$/ }, () => ({ path: "appdata", namespace: "fixture" }));
    b.onResolve({ filter: /^@\/components\/neander\/shell\/context$/ }, () => ({ path: "shell", namespace: "fixture" }));
    b.onResolve({ filter: /^next\/navigation$/ }, () => ({ path: "navigation", namespace: "fixture" }));
    b.onResolve({ filter: /^next\/link$/ }, () => ({ path: "link", namespace: "fixture" }));
    b.onLoad({ filter: /.*/, namespace: "fixture" }, ({ path: name }) => ({ contents: mocks[name], loader: "tsx", resolveDir: cwd }));
  } }],
});
const js = r.outputFiles.find((f) => f.path.endsWith(".js")).text;
await writeFile(path.join(temp, "tw.css"), "@tailwind base;\n@tailwind components;\n@tailwind utilities;\n");
execFileSync(process.execPath, [path.join(cwd, "node_modules/tailwindcss/lib/cli.js"), "-c", path.join(cwd, "tailwind.config.ts"), "-i", path.join(temp, "tw.css"), "-o", path.join(temp, "out.css"), "--minify"], { cwd, stdio: "pipe" });
const css = (await readFile(path.join(temp, "out.css"), "utf8")) + (await readFile(path.join(cwd, "app/neander/neander.css"), "utf8")) + "\nbody{margin:0;font-family:system-ui,sans-serif}#fixture-app{min-height:100vh;padding:24px;background:rgb(var(--nd-bg-page))}\n";

const browser = await chromium.launch({ headless: true });
const errors = [];
const checks = [];
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1300 }, timezoneId: "Asia/Seoul" });
  page.setDefaultTimeout(7_000);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => { window.process = { env: { NODE_ENV: "test" }, browser: true }; });
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.host === "localhost:43168") return route.fulfill({ contentType: "text/html; charset=utf-8", body: '<!doctype html><html lang="ko"><head><meta charset="utf-8"></head><body><div id="root"></div></body></html>' });
    return route.abort("blockedbyclient");
  });
  await page.goto("http://localhost:43168/fixture");
  await page.addStyleTag({ content: css });
  await page.addScriptTag({ content: js });

  // 「주」 탭이 없으면 눌러서
  const weekTab = page.getByRole("tab", { name: "주" });
  await weekTab.click();
  await expect(page.getByRole("region", { name: "주 보기" })).toBeVisible();
  await page.getByRole("button", { name: "다음 주" }).click();
  checks.push("「주」 보기 탭 · 주 넘기기");

  // 장비 — 화요일: 오전 설치 1 + 오후 시상식 2 = 포토부스 3/3 (시간으로 세서 모자라지 않음) · 심사 중 팝업 1 은 일정이 없어 하루 전체 → 4/3
  await expect(page.locator('[data-week-block="s1"]')).toContainText("09:00~11:30");
  await expect(page.locator('[data-week-block="s3"]')).toContainText("20:00~21:00철수");
  await expect(page.locator('[data-week-block="s1"]')).toContainText("가상");
  await expect(page.locator('[data-week-block="s2"]')).toContainText("헬라");
  checks.push("시간 칸 일정 · 인력 배지(팀원 · 외부)");
  const alert = page.getByRole("region", { name: "주 보기" }).getByRole("alert");
  await expect(alert).toContainText("포토부스");
  await expect(alert).toContainText("4대");
  await page.screenshot({ path: path.join(out, "1-week-shortage.png"), fullPage: true });
  checks.push("하루 단위 프로젝트와 겹친 시간대만 모자람 경고");

  // 칸 크기 — 기본 「화면에 맞춤」 이면 스크롤 없이 한 화면, + 를 누르면 칸이 커진다
  const fitPx = Number(await page.locator("[data-hour-px]").first().getAttribute("data-hour-px"));
  const dims = await page.evaluate(() => ({ sh: document.scrollingElement.scrollHeight, ih: window.innerHeight, gridTop: document.querySelector("[data-hour-px]").getBoundingClientRect().top, gridH: document.querySelector("[data-hour-px]").getBoundingClientRect().height }));
  const fits = dims.sh <= dims.ih + 2;
  assert.ok(fits, `화면에 맞춤이면 세로 스크롤이 없어야 함 (칸 ${fitPx}px)`);
  await page.getByRole("button", { name: "칸 크게" }).click();
  await expect.poll(async () => Number(await page.locator("[data-hour-px]").first().getAttribute("data-hour-px"))).toBeGreaterThan(fitPx);
  await page.screenshot({ path: path.join(out, "0-zoomed.png") });
  await page.getByRole("button", { name: "화면에 맞춤" }).click();
  await expect.poll(async () => Number(await page.locator("[data-hour-px]").first().getAttribute("data-hour-px"))).toBe(fitPx);
  checks.push(`칸 크기 — 화면에 맞춤(한 시간 ${fitPx}px · 스크롤 없음) · + · 다시 맞춤`);

  // 사람 배지로 거르기
  await page.getByRole("group", { name: "사람으로 보기" }).getByRole("button", { name: "시험" }).click();
  // 김시험이 없는 일정은 흐리게 (투명도는 천천히 바뀐다)
  await expect.poll(() => page.locator('[data-week-block="s2"]').evaluate((el) => Number(getComputedStyle(el).opacity))).toBeLessThan(0.5);
  await expect.poll(() => page.locator('[data-week-block="s1"]').evaluate((el) => Number(getComputedStyle(el).opacity))).toBe(1);
  await page.screenshot({ path: path.join(out, "2-person-focus.png"), fullPage: true });
  await page.getByRole("button", { name: "모두 보기" }).click();
  checks.push("사람 배지 누르면 그 사람 일정만 진하게");

  // 일정 고치기 — 바로 저장
  await page.locator('[data-week-block="s3"]').click();
  const dlg = page.getByRole("dialog");
  await expect(dlg).toContainText("고치면 바로 저장");
  await dlg.getByLabel("끝").fill("21:30");
  await expect(dlg).toContainText("저장됨", { timeout: 4000 });
  const writes = await page.evaluate(() => window.__writes);
  assert.equal(writes.at(-1)[0], "update");
  assert.equal(writes.at(-1)[2].endTime, "21:30");
  await page.screenshot({ path: path.join(out, "3-edit-dialog.png") });
  await dlg.getByText("닫기", { exact: true }).click();
  checks.push("일정 창에서 고치면 0.8초 뒤 저장");

  // 빈 칸 눌러 새 일정
  const col = page.locator(`[data-week-day="${at(4)}"]`);
  const box = await col.boundingBox();
  const hourPx = Number(await col.getAttribute("data-hour-px"));
  await page.mouse.click(box.x + 20, box.y + 2 * hourPx + 5); // 칸 맨 위(가장 이른 일정 07:30 → 7시) + 2시간 = 9시
  await expect(page.getByRole("dialog")).toContainText("새 일정");
  await page.getByRole("dialog").getByLabel("제목").fill("가상 미팅");
  await page.getByRole("dialog").getByRole("button", { name: "만들기" }).click();
  await expect(page.locator("[data-week-block]").filter({ hasText: "가상 미팅" })).toBeVisible();
  const added = (await page.evaluate(() => window.__writes)).at(-1);
  assert.equal(added[0], "add");
  assert.equal(added[1].startTime, "09:00");
  assert.equal(added[1].date, at(4));
  await page.screenshot({ path: path.join(out, "4-after-add.png"), fullPage: true });
  checks.push("빈 칸 누르면 그 시각에 새 일정");

  // 행사별 장비 — 주 보기 날짜 줄 · 달력 날짜 칸
  const weekEvents = page.getByRole("region", { name: "주 보기" }).getByRole("list", { name: "행사별 장비" });
  await expect(weekEvents.first()).toContainText("가상 시상식");
  await expect(weekEvents.first()).toContainText("가상 박람회");
  await expect(weekEvents.first()).toContainText("가상 팝업");
  checks.push("주 보기 날짜 줄에 행사별 장비");
  await page.getByRole("tab", { name: "달력" }).click();
  if (TUE.slice(0, 7) !== today.slice(0, 7)) await page.getByRole("button", { name: "다음 달" }).click();
  const monthEvents = page.getByRole("region", { name: "프로젝트 달력" }).getByRole("list", { name: "행사별 장비" });
  await expect(monthEvents.first()).toContainText("가상");
  await page.screenshot({ path: path.join(out, "5-month-by-event.png"), fullPage: true });
  checks.push("달력 날짜 칸에 행사별 장비");

  assert.deepEqual(errors, []);
  console.log("통과:\n- " + checks.join("\n- "));
  console.log("화면:", out);
} finally {
  await browser.close();
}
