// 이어진 일을 결과마다 묶는 시험 — npm run performance:test
import assert from "node:assert/strict";
import { test } from "node:test";
import { linkedGroups, sameVia } from "./linked";
import type { PerfLink } from "./model";
import { link, make, near, run } from "./testkit";

const L = (from: string, to: string, n: number, more: Partial<PerfLink> = {}): PerfLink => ({ ...link(from, to, n), ...more });
const wait = (from: string, toText: string, n: number, via?: string): PerfLink => ({ id: `${from}>>${toText}`, from, toText, via, how: "", createdAt: n, createdBy: "" });
const deal = make({ id: "deal", type: "sales", biz: "studio", say: { stage: "won", deliver: 100, paid: 100, links: { "a>deal": 1, "b>deal": 3, "c>deal": 0 } }, facts: { amount: 1e7, signed: true } });
const site = make({ id: "site", biz: "edu", say: { size: 7, links: { "c>site": 0 } } });
const items = [deal, site, ...["a", "b", "c"].map((id) => make({ id, biz: "smoat", who: { c: 100 } }))];
const links = [L("a", "deal", 1), L("c", "deal", 2), L("b", "deal", 3), L("c", "site", 4), wait("a", "내년 계약", 5), wait("b", "내년 계약", 6), wait("c", "봄 행사", 7)];

test("이어진 일: 연결은 한 번씩만 나오고, 크게 도운 일과 점수가 많이 옮겨 간 결과가 위에 선다", () => {
  const s = run(items, { links });
  const groups = linkedGroups(links, s, items);
  assert.deepEqual(groups.map((g) => g.to ?? g.text), ["deal", "site", "내년 계약", "봄 행사"], "결과를 기다리는 일은 뒤에 선다");
  assert.deepEqual(groups[0].helps.map((h) => h.link.from), ["b", "a", "c"]);
  assert.deepEqual(groups[0].helps.map((h) => h.k), [3, 1, 0]);
  assert.deepEqual(groups.flatMap((g) => g.helps.map((h) => h.link.id)).sort(), links.map((l) => l.id).sort());
  near(groups.reduce((n, g) => n + g.moved, 0), s.flows.reduce((n, f) => n + f.points, 0));
  assert.deepEqual(groups.map((g) => g.sure), [true, false, false, false]);
  assert.equal(groups[2].helps.length, 2, "기다리는 결과가 같으면 한 묶음이다");
  assert.equal(groups[2].helps[0].k, undefined);
});

test("이어진 일: 모두 같은 사람을 거쳤을 때만 그 이름을 하나로 세운다", () => {
  const s = run(items, { links });
  const via = (...names: (string | undefined)[]) => sameVia(linkedGroups(["a", "b", "c"].slice(0, names.length).map((from, n) => L(from, "deal", n, { via: names[n] })), s, items)[0]);
  assert.equal(via("협력사 대표", "협력사 대표", "협력사 대표"), "협력사 대표");
  assert.equal(via("협력사 대표", "협력사 대표", "다른 사람"), undefined);
  assert.equal(via("협력사 대표", undefined), undefined);
  assert.equal(via("협력사 대표"), undefined, "도운 일이 하나면 그 줄에 적는다");
});
