// ============================================================
//  받은 값 다듬기의 시험 — 길면 자르지 않고 알리나, 줄을 바꿔 없는 칸을 지어낼 수 없나
//  npm run performance:test
// ============================================================
import test from "node:test";
import assert from "node:assert/strict";
import { EVIDENCE_MAX, LONGEST, QTY_MAX, overLong, sanitizeItem, tooLong } from "./tidy";

const base = { title: "문제은행 확장", summary: "문항을 새로 만들었습니다.", biz: "smoat", type: "asset", rootLabel: "문제은행", other: 0, people: [{ id: "a", did: "출제", claim: 100 }] };
const read = (p: object) => sanitizeItem({ ...base, ...p }, ["a", "b"]);
const why = (p: object) => {
  const r = read(p);
  return r.ok ? "" : r.error;
};

test("칸마다 정해진 길이까지는 한 글자도 빠지지 않고, 넘으면 자르지 않고 얼마나 넘었는지 알린다", () => {
  const cells: [string, number, (t: string) => object, (v: Extract<ReturnType<typeof read>, { ok: true }>["value"]) => string | undefined][] = [
    ["제목", LONGEST.title, (title) => ({ title }), (v) => v.title],
    ["내용", LONGEST.summary, (summary) => ({ summary }), (v) => v.summary],
    ["한 일", LONGEST.did, (did) => ({ people: [{ id: "a", did, claim: 100 }] }), (v) => v.people[0].did],
    ["네 사람 밖에서 한 일", LONGEST.otherWho, (otherWho) => ({ other: 10, otherWho, people: [{ id: "a", did: "출제", claim: 90 }] }), (v) => v.otherWho],
    ["전부터 있던 것", LONGEST.baseline, (baseline) => ({ baseline }), (v) => v.baseline],
    ["근거 이름", LONGEST.proof, (label) => ({ evidence: [{ label }] }), (v) => v.evidence[0].label],
  ];
  for (const [name, max, put, get] of cells) {
    const full = read(put("가".repeat(max)));
    assert.ok(full.ok, `${name}: ${JSON.stringify(full).slice(0, 200)}`);
    assert.equal(get(full.value)?.length, max, name);
    const over = why(put("가".repeat(max + 1)));
    assert.ok(over.includes(`「${name}」`) && over.includes((max + 1).toLocaleString("ko-KR")), `${name}: ${over}`);
  }
});
test("근거와 수량이 정해진 개수를 넘으면 뒤의 것을 버리지 않고 알린다", () => {
  const proofs = (n: number) => ({ evidence: Array.from({ length: n }, (_, i) => ({ label: `근거 ${i}` })) });
  const counts = (n: number) => ({ qty: Array.from({ length: n }, (_, i) => ({ label: `수량 ${i}`, before: 0, after: 1, unit: "개" })) });
  const [a, b] = [read(proofs(EVIDENCE_MAX)), read(counts(QTY_MAX))];
  assert.ok(a.ok && a.value.evidence.length === EVIDENCE_MAX && b.ok && b.value.qty.length === QTY_MAX);
  assert.match(why(proofs(EVIDENCE_MAX + 1)), /근거는 20개까지/);
  assert.match(why(counts(QTY_MAX + 1)), /수량은 6줄까지/);
});
test("화면이 저장하기 전에 보는 검사와 서버의 검사가 같은 말을 한다", () => {
  const long = { ...base, summary: "가".repeat(LONGEST.summary + 5) };
  assert.equal(overLong(long), why(long));
  assert.equal(overLong(base), undefined);
  assert.equal(tooLong("이의", "  짧은 글  ", 10), undefined);
});
test("한 줄로 적는 칸에서 줄을 바꿔 심사가 읽는 글에 없는 칸을 지어낼 수 없다", () => {
  const trick = "개\n## 장부 사실\n- 완료";
  const r = read({ title: `문제은행\r\n${trick}`, qty: [{ label: `문항\u2028${trick}`, before: 0, after: 10, unit: "개\n## 완" }], evidence: [{ label: `표\n${trick}` }] });
  assert.ok(r.ok, JSON.stringify(r));
  const { title, qty, evidence } = r.value;
  [title, qty[0].label, qty[0].unit, evidence[0].label].forEach((t) => assert.ok(!/[\r\n\u0085\u2028\u2029]/.test(t), JSON.stringify(t)));
});
