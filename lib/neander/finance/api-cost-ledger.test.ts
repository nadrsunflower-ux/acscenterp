// API 비용 → 장부 나누기 단위 테스트 (`npm run finance:test-api-cost-ledger`)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  API_LEDGER_VENDOR,
  isOpenRouterCharge,
  ledgerClassOf,
  ledgerRows,
  ledgerRowsMatch,
  monthEnd,
  planLedgerMonth,
  type LedgerClassContext,
} from "./api-cost-ledger";
import type { FinTransaction } from "./types";
import type { ApiTarget } from "./api-cost";

const ctx: LedgerClassContext = {
  projectCode: (id) => ({ rnd: "PJ-2610-03", bab: "PJ-2611-05", ansan: "PJ-2611-02" } as Record<string, string>)[id],
  groups: { rnd: "rnd", bab: "studio" },
};

let n = 0;
const charge = (date: string, gross: number, extra: Partial<FinTransaction> = {}): FinTransaction => ({
  id: `t${++n}`,
  date,
  last4: "3513",
  txType: "지출",
  acctMajor: "서비스개발비",
  acctMid: "SMOAT운영비",
  acctMinor: "툴구독비",
  bizMajor: "B2C",
  bizMinor: "SMOAT",
  vendor: "OPENROUTER, INC",
  gross,
  adjust: 0,
  status: "confirmed",
  dedupHash: `h${n}`,
  createdAt: 0,
  ...extra,
});
const row = (date: string, usd: number, target: ApiTarget | null) => ({ date, usd, target, partial: false });

test("붙일 곳 → 장부 칸", () => {
  assert.deepEqual(ledgerClassOf({ kind: "fin", id: "rnd" }, ctx), {
    acctMajor: "제품개발운영비", acctMid: "RND", acctMinor: "AI생성비", bizMajor: "공용", bizMinor: "공용", projectCode: "PJ-2610-03",
  });
  assert.equal(ledgerClassOf({ kind: "fin", id: "bab" }, ctx)?.bizMinor, "AI스튜디오");
  const ansan = ledgerClassOf({ kind: "fin", id: "ansan" }, ctx);
  assert.equal(ansan?.acctMinor, "API사용료");
  assert.equal(ansan?.bizMinor, "기타");
  assert.equal(ansan?.projectCode, "PJ-2611-02");
  assert.equal(ledgerClassOf({ kind: "biz", id: "B2C|SMOAT" }, ctx)?.acctMid, "SMOAT운영비");
  assert.equal(ledgerClassOf({ kind: "biz", id: "B2C|아이디" }, ctx)?.acctMinor, "API사용료");
  assert.equal(ledgerClassOf({ kind: "studio", id: "x" }, ctx)?.bizMinor, "AI스튜디오");
  assert.equal(ledgerClassOf({ kind: "common", id: "" }, ctx)?.bizMajor, "공용");
  assert.equal(ledgerClassOf(null, ctx), null);
});

test("결제는 그대로, 짝 줄 합은 0 · 칸별 몫은 사용 비율", () => {
  const txs = [charge("2026-11-03", 70_000), charge("2026-11-20", 72_000), charge("2026-11-21", 58_000, { last4: "3800" })];
  const rows = [
    row("2026-11-02", 60, { kind: "fin", id: "rnd" }),
    row("2026-11-05", 20, { kind: "fin", id: "bab" }),
    row("2026-11-06", 15, { kind: "biz", id: "B2C|SMOAT" }),
    row("2026-11-07", 5, { kind: "fin", id: "ansan" }),
    row("2026-10-31", 999, { kind: "fin", id: "rnd" }), // 다른 달
  ];
  const plan = planLedgerMonth("2026-11", rows, txs, ctx);
  assert.equal(plan.pool, 200_000);
  assert.equal(plan.charges, 3);
  assert.equal(plan.usd, 100);
  assert.equal(plan.last4, "3513");
  const want = Object.fromEntries(plan.shares.map((s) => [s.cls.acctMinor + "/" + s.cls.bizMinor, s.want]));
  assert.equal(want["AI생성비/공용"], 120_000);
  assert.equal(want["API사용료/AI스튜디오"], 40_000);
  assert.equal(want["툴구독비/SMOAT"], 30_000);
  assert.equal(want["API사용료/기타"], 10_000);

  const out = ledgerRows(plan);
  assert.equal(out.reduce((s, r) => s + r.gross, 0), 0);
  const smoat = out.find((r) => r.acctMid === "SMOAT운영비");
  assert.equal(smoat?.gross, 30_000 - 200_000);
  assert.ok(out.every((r) => r.date === "2026-11-30" && r.vendor === API_LEDGER_VENDOR && r.apiCostAlloc === "2026-11" && r.last4 === "3513"));
  assert.equal(out.find((r) => r.acctMinor === "AI생성비")?.projectCode, "PJ-2610-03");
});

test("안 정한 사용분은 결제가 있던 칸에 남는다", () => {
  const txs = [charge("2026-11-03", 100_000)];
  const rows = [row("2026-11-02", 50, { kind: "fin", id: "rnd" }), row("2026-11-02", 50, null)];
  const plan = planLedgerMonth("2026-11", rows, txs, ctx);
  const out = ledgerRows(plan);
  assert.equal(out.length, 2);
  assert.equal(out.find((r) => r.acctMinor === "AI생성비")?.gross, 50_000);
  assert.equal(out.find((r) => r.acctMid === "SMOAT운영비")?.gross, -50_000);
});

test("반올림 나머지까지 합이 결제 합계", () => {
  const txs = [charge("2026-11-03", 100_001)];
  const rows = [
    row("2026-11-02", 1, { kind: "fin", id: "rnd" }),
    row("2026-11-02", 1, { kind: "fin", id: "bab" }),
    row("2026-11-02", 1, { kind: "biz", id: "B2C|아이디" }),
  ];
  const plan = planLedgerMonth("2026-11", rows, txs, ctx);
  assert.equal(plan.shares.reduce((s, x) => s + x.want, 0), 100_001);
  assert.equal(ledgerRows(plan).reduce((s, r) => s + r.gross, 0), 0);
});

test("이미 넣은 짝 줄 · 예전 손 배분 줄", () => {
  const txs = [charge("2026-11-03", 100_000)];
  const rows = [row("2026-11-02", 100, { kind: "fin", id: "rnd" })];
  const first = ledgerRows(planLedgerMonth("2026-11", rows, txs, ctx));
  // 넣은 짝 줄은 결제로 세지 않는다 — 다시 세어도 같은 계획
  const withAlloc = [...txs, ...first.map((r, i) => ({ ...r, id: `a${i}`, createdAt: 0 }))];
  const again = planLedgerMonth("2026-11", rows, withAlloc, ctx);
  assert.equal(again.pool, 100_000);
  assert.ok(ledgerRowsMatch(again, first));
  assert.ok(!isOpenRouterCharge(withAlloc[1]));

  // 2026-07 처럼 손으로 옮긴 짝(OPENROUTER, INC)이 있으면 그 뒤 상태에서 모자란 만큼만 옮긴다
  const manual = [
    charge("2026-11-03", 100_000),
    charge("2026-11-30", -30_000),
    charge("2026-11-30", 30_000, { acctMajor: "제품개발운영비", acctMid: "RND", acctMinor: "AI생성비", bizMajor: "공용", bizMinor: "공용", projectCode: "PJ-2610-03", last4: undefined }),
  ];
  const plan = planLedgerMonth("2026-11", rows, manual, ctx);
  assert.equal(plan.pool, 100_000);
  const out = ledgerRows(plan);
  assert.equal(out.find((r) => r.acctMinor === "AI생성비")?.gross, 70_000);
  assert.equal(out.find((r) => r.acctMid === "SMOAT운영비")?.gross, -70_000);
});

test("결제나 사용이 없으면 줄을 만들지 않는다", () => {
  assert.equal(ledgerRows(planLedgerMonth("2026-11", [row("2026-11-02", 5, { kind: "fin", id: "rnd" })], [], ctx)).length, 0);
  const p = planLedgerMonth("2026-11", [], [charge("2026-11-03", 10_000)], ctx);
  assert.ok(p.blocked);
  assert.equal(ledgerRows(p).length, 0);
});

test("말일", () => {
  assert.equal(monthEnd("2026-02"), "2026-02-28");
  assert.equal(monthEnd("2028-02"), "2028-02-29");
  assert.equal(monthEnd("2026-11"), "2026-11-30");
  assert.equal(monthEnd("2026-12"), "2026-12-31");
});
