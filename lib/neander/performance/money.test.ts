// 정산표를 펼쳤을 때 나오는 줄의 시험 — npm run performance:test
import assert from "node:assert/strict";
import { test } from "node:test";
import { moneyRows, sumRows } from "./money";
import { BIZ, PAY_UNIT } from "./rules";
import { EXECS, dice, link, make, run } from "./testkit";

const deal = make({ id: "deal", type: "sales", biz: "studio", who: { a: 60, b: 40 }, say: { stage: "won", deliver: 100, paid: 100, links: { "help>deal": 3 } }, facts: { amount: 1e7, signed: true } });
const help = make({ id: "help", biz: "smoat", who: { c: 100 } });
const own = make({ id: "own", biz: "smoat", who: { a: 50, d: 50 } });

test("정산표: 한 사람의 칸을 아래로 더하면 그 사업에서 받은 금액과 1원도 다르지 않다", () => {
  const roll = dice(11);
  const share = () => {
    const [x, y] = [1 + Math.floor(roll() * 60), 1 + Math.floor(roll() * 30)];
    return { a: x, [EXECS[1 + Math.floor(roll() * 3)]]: y, d: 100 - x - y };
  };
  const many = Array.from({ length: 40 }, (_, n) => make({ id: `m${n}`, biz: BIZ[n % 3], who: share(), say: { size: 1 + (n % 7) } }));
  for (const s of [run([deal, help, own], { links: [link("help", "deal")] }), run(many), run([])]) {
    for (const b of BIZ) {
      const rows = moneyRows(s, b);
      const sum = sumRows(rows);
      for (const e of EXECS) assert.equal(sum.won[e] ?? 0, s.biz[b].won[e], `${b} ${e}`);
      assert.equal(sum.total, Object.values(s.biz[b].won).reduce((x, y) => x + y, 0));
      for (const r of rows) Object.values(r.won).forEach((n) => assert.ok(n >= 0 && n % PAY_UNIT === 0));
      rows.slice(1).forEach((r, i) => assert.ok(r.total <= rows[i].total, "큰 것부터 선다"));
    }
  }
});

test("정산표: 다른 사업에 올린 성과가 도와서 받은 돈은 도움을 받은 사업에 적히고, 그렇다고 표시한다", () => {
  const s = run([deal, help, own], { links: [link("help", "deal")] });
  const studio = new Map(moneyRows(s, "studio").map((r) => [r.id, r]));
  assert.deepEqual([...studio.keys()], ["deal", "help"]);
  assert.equal(studio.get("deal")!.helped, false);
  assert.equal(studio.get("help")!.helped, true);
  assert.deepEqual(Object.keys(studio.get("help")!.won), ["c"]);
  assert.ok(studio.get("help")!.won.c > 0);
  assert.ok(moneyRows(s, "smoat").every((r) => !r.helped));
  assert.deepEqual(moneyRows(s, "etc"), []);
});
