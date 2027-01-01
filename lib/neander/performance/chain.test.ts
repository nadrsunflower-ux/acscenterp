// 기록 사슬 · 심사 답 해석 시험 — npm run performance:test
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { makeMask } from "./blind";
import { GENESIS, canonical, chainInput, verifyChain } from "./chain";
import type { LogRow } from "./model";
import { toOpinion } from "./panel";
import { CRITERIA } from "./rules";

const sha = async (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
async function rows(n: number): Promise<LogRow[]> {
  const out: LogRow[] = [];
  let prev = GENESIS;
  for (let i = 1; i <= n; i++) {
    const body = { seq: i, at: 1000 + i, actor: "가나다", kind: "add", month: "2030-05", text: `성과 ${i} 등록`, data: { b: 1, a: [i, null] }, prev };
    const hash = await sha(chainInput(body));
    out.push({ ...body, hash });
    prev = hash;
  }
  return out;
}

test("그대로면 통과하고, 고치기 · 지우기 · 끼워 넣기 · 뒤를 자르기는 모두 드러난다", async () => {
  const log = await rows(5);
  const head = { seq: 5, hash: log[4].hash };
  assert.deepEqual(await verifyChain([...log].reverse(), sha, head), { ok: true, count: 5 });
  const edited = log.map((r) => (r.seq === 3 ? { ...r, text: "성과 3 등록 (몰래 고침)" } : r));
  const bad = await verifyChain(edited, sha, head);
  assert.ok(!bad.ok && bad.brokenAt === 3);
  assert.equal((await verifyChain(log.filter((r) => r.seq !== 2), sha, head)).ok, false);
  assert.equal((await verifyChain(log.slice(0, 4), sha, head)).ok, false);
  // 고친 줄의 지문까지 새로 떠도 다음 줄의 prev 와 어긋난다
  const again = { ...edited[2], hash: await sha(chainInput(edited[2])) };
  const forged = await verifyChain(edited.map((r) => (r.seq === 3 ? again : r)), sha, head);
  assert.ok(!forged.ok && forged.brokenAt === 4);
});
test("열쇠 순서와 빈 칸이 달라도 같은 글이 된다", () => {
  assert.equal(canonical({ b: 1, a: { d: undefined, c: [1, "가"] } }), canonical({ a: { c: [1, "가"] }, b: 1 }));
});

const PEOPLE = [{ id: "ga", name: "가나다" }, { id: "ra", name: "라마바" }, { id: "sa", name: "사아자" }, { id: "cha", name: "차카타" }];
const raw = (more: object = {}) => ({
  stage: "asset.used", deliver: 0, paid: 0, stage0: "asset.live", deliver0: 0, paid0: 0, already: 20, size: 4, keep: 50,
  ratings: Object.fromEntries(CRITERIA.map((c) => [c, 3])), grade: "B", shares: [], other: 10, links: [], biz: "smoat",
  why: {}, verdict: "", need: "", note: "", ...more,
});
test("심사 답 읽기 — 가린 번호를 되돌리고, 벗어난 값은 자르고, 모양이 어긋나면 버린다", () => {
  const mask = makeMask(PEOPLE, "seed");
  const code = mask.code("ga");
  const got = toOpinion(raw({ size: 99, already: -5, shares: [{ p: code, pct: 90 }, { p: "P9", pct: 50 }], links: [{ id: "L1", strength: 7, why: `${code} 가 도왔습니다` }], verdict: `${code} 가 만들었습니다` }), "claude", mask, ["ga", "ra"], new Map([["L1", "link-1"]]))!;
  assert.equal(got.opinion.size, 7);
  assert.equal(got.opinion.already, 0);
  assert.deepEqual(got.opinion.shares, { ga: 90, ra: 0 });
  assert.deepEqual(got.opinion.links, { "link-1": 3 });
  assert.ok(got.reasons.verdict.includes("가나다"));
  assert.equal(toOpinion(raw({ grade: "S" }), "claude", mask, ["ga"], new Map()), null);
  assert.equal(toOpinion(raw({ biz: "space" }), "claude", mask, ["ga"], new Map()), null);
  assert.equal(toOpinion("점수를 못 매기겠습니다", "claude", mask, ["ga"], new Map()), null);
  // 유형이 바뀌면 지난 단계는 없던 것으로 (다른 유형의 단계를 섞지 않는다)
  assert.equal(toOpinion(raw({ stage0: "sales.won" }), "claude", mask, ["ga"], new Map())!.opinion.stage0, "none");
});
