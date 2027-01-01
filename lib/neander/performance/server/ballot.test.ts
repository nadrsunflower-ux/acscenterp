// ============================================================
//  감사 셋의 답을 모으는 규칙의 시험
//  npm run performance:test
// ============================================================
import test from "node:test";
import assert from "node:assert/strict";
import { makeMask } from "../blind";
import { settle } from "../engine";
import type { Flag, PerfItem } from "../model";
import { AUDIT_MAX_CUT } from "../rules";
import { make } from "../testkit";
import { pointsOf, renew, tally, type Ballot, type Point } from "./ballot";

const DEC = "2026-12";
const mask = makeMask([{ id: "a", name: "가나다" }, { id: "b", name: "라마바" }], "시험");
const live = [...["i1", "i2", "i3", "i4"].map((id) => make({ id })), make({ id: "op1", type: "ops", who: { a: 100 }, say: { stage: "done", shares: { a: 100 } } }), make({ id: "op2", type: "ops", who: { b: 100 }, say: { stage: "done", shares: { b: 100 } } })];
const p = (kind: Point["kind"], itemIds: string[], cut = 0, reason = "까닭"): Point => ({ kind, itemIds, cut, reason });
const vote = (...lists: Point[][]) => tally(lists.map((points, i): Ballot => ({ key: "123"[i], points })), live, DEC);
const show = (list: Point[]) => list.map((x) => `${x.kind} ${[...x.itemIds].sort().join("+")} ${x.cut} (${x.by!.join("")})`);
const seen = (t: ReturnType<typeof tally>) => [show(t.flags), show(t.lone)];

test("깎는 지적은 성과마다 셋의 가운데 값이다 — 한 곳만 짚은 것은 점수에 넣지 않는다", () => {
  assert.deepEqual(seen(vote([p("exaggerated", ["i1"], 0.1)], [p("exaggerated", ["i1"], 0.3)], [p("exaggerated", ["i1"], 0.5)])), [["exaggerated i1 0.3 (123)"], []]);
  assert.deepEqual(seen(vote([p("exaggerated", ["i1"], 0.4)], [p("exaggerated", ["i1"], 0.2)], [])), [["exaggerated i1 0.2 (12)"], []], "짚지 않은 감사는 0으로 친다");
  assert.deepEqual(seen(vote([p("exaggerated", ["i1"], 0.5)], [], [])), [[], ["exaggerated i1 0.5 (1)"]]);
  assert.deepEqual(seen(vote([p("exaggerated", ["i1"], 0.4)], [p("exaggerated", ["i1"], 0.2)])), [["exaggerated i1 0.2 (12)"], []], "둘만 답했으면 둘 다 짚은 것을 작은 쪽으로");
  assert.deepEqual(seen(vote([p("exaggerated", ["i1"], 0.4)], [])), [[], ["exaggerated i1 0.4 (1)"]]);
});
test("까닭은 가운데 값을 낸 감사의 것을 쓰고, 종류가 달라도 깎자는 뜻이면 함께 센다", () => {
  const { flags } = vote([p("exaggerated", ["i1"], 0.1, "하나")], [p("baseline", ["i1"], 0.2, "둘")], [p("prompt", ["i1"], 0.5, "셋")]);
  assert.deepEqual([show(flags), flags[0].reason], [["baseline i1 0.2 (123)"], "둘"]);
  const zero = vote([p("exaggerated", ["i1"], 0, "묻기만")], [p("exaggerated", ["i1"], 0.3, "깎기")], []);
  assert.deepEqual([show(zero.flags), zero.flags[0].reason], [["exaggerated i1 0 (12)"], "묻기만"], "하나는 묻기만 했으면 깎지 않는다");
});
test("한 지적에 성과가 여럿이면 성과마다 따로 센다", () => {
  const t = vote([p("exaggerated", ["i1", "i2"], 0.1)], [p("exaggerated", ["i2"], 0.1)], [p("exaggerated", ["i2", "i3"], 0.1)]);
  assert.deepEqual(seen(t), [["exaggerated i2 0.1 (123)"], ["exaggerated i1 0.1 (1)", "exaggerated i3 0.1 (3)"]]);
  const same = vote([p("exaggerated", ["i1", "i2"], 0.1)], [p("exaggerated", ["i1", "i2"], 0.1)], []);
  assert.deepEqual(show(same.flags), ["exaggerated i1+i2 0.1 (12)"], "똑같이 짚은 것은 한 줄로 보인다");
  const twice = vote([p("exaggerated", ["i1"], 0.4), p("baseline", ["i1"], 0.4)], [p("exaggerated", ["i1"], 0.5)], []);
  assert.deepEqual(show(twice.flags), [`exaggerated i1 ${AUDIT_MAX_CUT} (12)`], "한 감사가 두 까닭으로 깎은 것은 더하되 한도를 넘지 않는다");
});
test("묶고 빼는 것은 둘 이상이 함께 짚은 짝만 잇는다", () => {
  assert.deepEqual(seen(vote([p("split", ["i1", "i2", "i3"])], [p("split", ["i1", "i2"])], [])), [["split i1+i2 0 (12)"], ["split i1+i2+i3 0 (1)"]]);
  assert.deepEqual(seen(vote([p("split", ["i1", "i2", "i3"])], [p("split", ["i1", "i2"])], [p("split", ["i2", "i3"])])), [["split i1+i2+i3 0 (123)"], []], "가와 나, 나와 다를 저마다 둘이 짚었으면 셋이 한 덩어리다");
  assert.deepEqual(seen(vote([p("split", ["i1", "i2"])], [p("split", ["i2", "i3"])], [p("split", ["i1", "i3"])])), [[], ["split i1+i2 0 (1)", "split i2+i3 0 (2)", "split i1+i3 0 (3)"]]);
  assert.deepEqual(seen(vote([p("duplicate", ["i1", "i2"])], [p("duplicate", ["i2", "i1"])], [])), [["duplicate i1+i2 0 (12)"], []], "적은 차례는 상관없다");
});
test("하나는 겹침, 하나는 쪼갬이라 했으면 가벼운 쪽인 쪼갬으로 — 함께 잴 수 없는 것이면 넣지 않는다", () => {
  assert.deepEqual(seen(vote([p("duplicate", ["i1", "i2"], 0, "겹침")], [p("split", ["i1", "i2"], 0, "쪼갬")], [])), [["split i1+i2 0 (12)"], []]);
  assert.equal(vote([p("duplicate", ["i1", "i2"], 0, "겹침")], [p("split", ["i1", "i2"], 0, "쪼갬")], []).flags[0].reason, "쪼갬");
  assert.deepEqual(seen(vote([p("duplicate", ["i1", "i2"])], [p("duplicate", ["i1", "i2"])], [p("split", ["i1", "i2"])])), [["duplicate i1+i2 0 (123)"], []]);
  // 두 사람의 운영은 묶이지 않으므로, 겹침과 쪼갬으로 갈리면 점수를 움직일 수 없다
  assert.deepEqual(seen(vote([p("duplicate", ["op1", "op2"])], [p("split", ["op1", "op2"])], [])), [[], ["duplicate op1+op2 0 (1)", "split op1+op2 0 (2)"]]);
});
test("묻기만 하는 것은 종류와 성과가 같아야 함께 짚은 것이다", () => {
  assert.deepEqual(seen(vote([p("person", ["i1", "i2"])], [p("person", ["i1"])], [p("biz", ["i1"])])), [["person i1 0 (12)"], ["person i2 0 (1)", "biz i1 0 (3)"]]);
  assert.deepEqual(seen(vote([p("link", ["i1", "i2"])], [p("link", ["i2", "i1"])], [p("link", ["i1", "i3"])])), [["link i1+i2 0 (12)"], ["link i1+i3 0 (3)"]], "이어진 일은 앞뒤 한 벌로 본다");
});
test("감사의 답에서 아는 것만 옮긴다 — 모양이 어긋나면 답하지 못한 것으로 본다", () => {
  const byNo = new Map([...live.map((i, n) => [String(n + 1), i] as const), ["9", make({ id: "old" })] as [string, PerfItem]]);
  const read = (flags: unknown) => pointsOf({ flags }, { live, byNo, month: DEC, mask });
  assert.deepEqual([read(undefined), read("x"), pointsOf(null, { live, byNo, month: DEC, mask })], [null, null, null]);
  assert.deepEqual(read([null, 3, { kind: "없는 종류", items: ["1"] }, { kind: "exaggerated" }, { kind: "exaggerated", items: ["77"] }, { kind: "exaggerated", items: ["9"], cut: 0.2 }, { kind: "duplicate", items: ["9"] }]), [], "이번 달 것이 없는 지적은 버린다");
  const [f] = read([{ kind: "exaggerated", items: ["성과 1", "1", "9"], cut: 7, reason: `${mask.code("a")}가 부풀림`, ask: "" }])!;
  assert.deepEqual([f.itemIds, f.cut, f.reason, f.ask], [["i1"], AUDIT_MAX_CUT, "가나다가 부풀림", undefined], "비율은 한도에서 자르고 이름을 되돌린다");
  assert.deepEqual(read([{ kind: "split", items: ["1", "2", "5"], cut: 0.3 }])!.map((x) => [x.itemIds, x.cut]), [[["i1", "i2"], 0]], "묶이는 것끼리만, 묶기에는 깎는 비율이 없다");
  assert.deepEqual(read([{ kind: "baseline", items: ["5"], cut: 0.3 }]), [], "달마다 새로 세는 운영에 「전부터 있던 것」 은 규칙에 없다");
  assert.deepEqual(read([{ kind: "baseline", items: ["1", "5"], cut: 0.3 }])!.map((x) => x.itemIds), [["i1"]], "다른 성과와 한 지적에 적혀 있어도 운영만 뺀다");
  assert.deepEqual(read([{ kind: "duplicate", items: ["1", "9"] }])!.map((x) => x.itemIds), [["i1", "old"]], "지난달 것과 겹친 것은 받는다");
});

// ---- 다시 하는 감사 ----
const lists = (sets: Point[][]) => sets.map((points, i): Ballot => ({ key: "123"[i], points }));
type Kept = { flags: Flag[]; lone: Flag[] };
const again = (old: { flags: Flag[]; lone?: Flag[] }, fresh: string[], sets: Point[][], gone: string[] = []) => renew(old, lists(sets), { live: live.filter((i) => !gone.includes(i.id)), month: DEC, fresh: new Set(fresh), gone: new Set(gone), at: 2 });
const first = (...sets: Point[][]): Kept => again({ flags: [] }, live.map((i) => i.id), sets);
const both = (k: Kept) => [show(k.flags), show(k.lone)];

test("첫 감사는 모은 그대로다", () => {
  const sets = [[p("exaggerated", ["i1", "i2"], 0.3), p("split", ["i3", "i4"])], [p("exaggerated", ["i1", "i2"], 0.3), p("biz", ["i3"])], [p("split", ["i4", "i3"]), p("prompt", ["op1"], 0.1)]];
  assert.deepEqual(both(first(...sets)), seen(vote(...sets)));
});
test("다시 하는 감사는 새로 심사한 성과에 대한 말만 듣는다 — 한 줄에 여럿이 들어 있어도", () => {
  const cut = (ids: string[], n = 0.3) => p("exaggerated", ids, n);
  const old = first([cut(["i1", "i2"])], [cut(["i1", "i2"])], []);
  assert.deepEqual(both(old), [["exaggerated i1+i2 0.3 (12)"], []]);
  // 첫째만 새로 심사했다. 둘째는 누가 무엇이라 하든 지난 말 그대로다
  for (const sets of [[[], [], []], [[cut(["i2"])], [cut(["i2"])], [cut(["i2"])]], [[], [], [cut(["i2"], 0.5)]]]) assert.deepEqual(both(again(old, ["i1"], sets)), [["exaggerated i2 0.3 (12)"], []]);
  assert.deepEqual(both(again(old, ["i1"], [[cut(["i1", "i2"], 0.2)], [cut(["i1", "i2"], 0.2)], []])), [["exaggerated i2 0.3 (12)", "exaggerated i1 0.2 (12)"], []], "그대로인 성과가 두 번 깎이지 않는다");
  assert.deepEqual(both(again(old, ["i3"], [[cut(["i3", "i4"])], [cut(["i3", "i4"])], [cut(["i3"])]])), [["exaggerated i1+i2 0.3 (12)", "exaggerated i3 0.3 (123)"], []], "지적이 없던 성과도 새로 심사한 것에 얹어서 깎지 못한다");
  assert.deepEqual(both(again(old, ["i1"], [[cut(["i1"])], [], []])), [["exaggerated i2 0.3 (12)"], ["exaggerated i1 0.3 (1)"]]);
  assert.deepEqual(both(again(old, ["i3"], [[], [], []], ["i1"])), [["exaggerated i2 0.3 (12)"], []], "뺀 성과는 지난 지적에서도 빠진다");
});
test("묶은 것은 짝마다 본다 — 그대로인 둘은 지난 말 그대로, 새로 심사한 성과가 든 짝만 이번 말로", () => {
  const tie = (...ids: string[]) => p("split", ids);
  const three = first([tie("i1", "i2", "i3")], [tie("i1", "i2", "i3")], []);
  assert.deepEqual(three.flags[0].ties, undefined);
  assert.deepEqual(both(again(three, ["i1"], [[], [], []])), [["split i2+i3 0 (12)"], []], "하나가 풀려도 그대로인 둘은 남는다");
  // 가와 나, 나와 다는 함께 짚었지만 가와 다를 함께 짚은 감사는 하나뿐이다
  const chain = first([tie("i1", "i2")], [tie("i1", "i2", "i3")], [tie("i2", "i3")]);
  assert.deepEqual([show(chain.flags), chain.flags[0].ties], [["split i1+i2+i3 0 (123)"], ["i1|i2", "i2|i3"]]);
  assert.deepEqual(both(again(chain, ["i2"], [[], [], []])), [[], []], "사이를 잇던 성과가 빠지면 나머지는 함께 짚인 적이 없다");
  assert.deepEqual(both(again(chain, ["i1"], [[], [], []])), [["split i2+i3 0 (123)"], []]);
  // 셋째 조각이 나중에 올라왔다 — 한 줄로 합치되, 지난번에 함께 짚은 짝을 잊지 않는다
  const two = first([tie("i1", "i2")], [tie("i1", "i2")], []);
  const more = again(two, ["i3"], [[tie("i1", "i3")], [tie("i1", "i3"), tie("i2", "i3")], [tie("i2", "i3")]]);
  assert.deepEqual([show(more.flags), [...more.flags[0].ties!].sort()], [["split i1+i2+i3 0 (123)"], ["i1|i2", "i1|i3", "i2|i3"]]);
  assert.deepEqual(both(again(more, ["i3"], [[], [], []])), [["split i1+i2 0 (123)"], []]);
  // 그대로인 둘을 이번에 새로 묶거나 풀지 못한다
  assert.deepEqual(both(again(first([], [], []), ["i4"], [[tie("i1", "i2")], [tie("i1", "i2")], [tie("i1", "i2")]])), [[], []]);
  assert.deepEqual(both(again(two, ["i4"], [[p("duplicate", ["i1", "i2"])], [p("duplicate", ["i1", "i2"])], []])), [["split i1+i2 0 (12)"], []]);
});
test("이어진 일에 대한 말은 앞뒤가 모두 그대로일 때만 남는다", () => {
  const old = first([p("link", ["i1", "i2"]), p("person", ["i1", "i3"])], [p("link", ["i1", "i2"]), p("person", ["i1", "i3"])], [p("link", ["i3", "i4"])]);
  assert.deepEqual(both(old), [["person i1+i3 0 (12)", "link i1+i2 0 (12)"], ["link i3+i4 0 (3)"]]);
  assert.deepEqual(both(again(old, ["i1"], [[], [], []])), [["person i3 0 (12)"], ["link i3+i4 0 (3)"]]);
  assert.deepEqual(both(again(old, ["i4"], [[], [p("link", ["i4", "i3"])], [p("link", ["i3", "i4"])]])), [["person i1+i3 0 (12)", "link i1+i2 0 (12)", "link i3+i4 0 (23)"], []]);
});
test("아무렇게나 답해도 — 그대로인 성과의 점수와 지적은 움직이지 않고, 한 성과에 깎는 줄은 하나다", () => {
  let seed = 7;
  const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const ids = ["i1", "i2", "i3", "i4"];
  const some = () => { const s = ids.filter(() => rnd(2)); return s.length ? s : [ids[rnd(4)]]; };
  const kinds: Point["kind"][] = ["exaggerated", "baseline", "prompt", "split", "duplicate", "person", "biz", "link"];
  const say = () => Array.from({ length: rnd(4) }, (): Point => {
    const kind = kinds[rnd(8)], set = some();
    return kind === "split" || kind === "duplicate" ? p(kind, set.length > 1 ? set : ["i1", "i2"]) : p(kind, set, ["exaggerated", "baseline", "prompt"].includes(kind) ? rnd(6) / 10 : 0, `까닭 ${rnd(2)}`);
  });
  const items = live.filter((i) => ids.includes(i.id));
  const cutsOn = (k: Kept, id: string) => k.flags.filter((f) => ["exaggerated", "baseline", "prompt"].includes(f.kind) && f.itemIds.includes(id));
  const pairs = (k: Kept, kind: string) => k.flags.filter((f) => f.kind === kind).flatMap((f) => f.ties ?? f.itemIds.flatMap((a) => f.itemIds.filter((b) => a < b).map((b) => `${a}|${b}`)));
  for (let n = 0; n < 3000; n++) {
    let now = first(say(), say(), say());
    for (let turn = 0; turn < 3; turn++) {
      const fresh = some();
      const same = ids.filter((id) => !fresh.includes(id));
      const next = again(now, fresh, [say(), say(), say()].slice(rnd(3) ? 0 : 1));
      for (const id of ids) assert.ok(cutsOn(next, id).length <= 1, `${id} 에 깎는 줄이 둘`);
      for (const id of same) assert.deepEqual(cutsOn(next, id).map((f) => [f.cut, f.reason]), cutsOn(now, id).map((f) => [f.cut, f.reason]));
      const calm = (k: Kept, kind: string) => [...new Set(pairs(k, kind))].filter((x) => x.split("|").every((id) => same.includes(id))).sort();
      for (const kind of ["split", "duplicate"]) assert.deepEqual(calm(next, kind), calm(now, kind), `${kind} 의 그대로인 짝`);
      assert.equal(new Set(next.flags.map((f) => f.id)).size, next.flags.length);
      // 깎기와 묶기가 섞여도 점수가 늘지는 않는다
      const score = (flags: Flag[]) => Object.values(settle({ month: DEC, execs: ["a", "b", "c", "d"], items, links: [], doc: { month: DEC, status: "open", flags } as never }).items).reduce((t, s) => t + s.points, 0);
      assert.ok(score(next.flags) <= score([]) + 1e-9);
      now = next;
    }
  }
});
