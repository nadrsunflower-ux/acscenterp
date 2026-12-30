// npm run clients:test
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addMonths,
  compareLeads,
  contactDue,
  fillTemplate,
  isClient,
  normDomain,
  normName,
  parseInquiry,
  peerKeysOf,
  peersOfAddresses,
  sanitizeClient,
  suggestClientFor,
  winRate,
} from "./model";

test("사명 정리 — 법인 표기 · 괄호 · 띄어쓰기를 뗀다", () => {
  assert.equal(normName("(주)에프엔씨엔터테인먼트"), "에프엔씨엔터테인먼트");
  assert.equal(normName("주식회사 벡터플랜 (VP · 홍길동)"), "벡터플랜");
  assert.equal(normName("사단법인 와우컬처랩 (WOW LAB)"), "와우컬처랩");
  assert.equal(normName("VP LIMITED"), "vp");
});

test("도메인 칸 — 주소 · @ · www 를 받는다", () => {
  assert.equal(normDomain("https://www.bluestage.example/about"), "bluestage.example");
  assert.equal(normDomain("@vectorplan.example"), "vectorplan.example");
  assert.equal(normDomain("아무거나"), "");
});

test("메일 상대 열쇠 — 우리 주소 · 우리 도메인은 빼고 개인 메일은 도메인을 안 단다", () => {
  const own = new Set(["nadr110619@gmail.com"]);
  const peers = peersOfAddresses(["nadr110619@gmail.com", "ok@neander.co.kr", "HJPark@BlueStage.example", "a@gmail.com"], own);
  assert.deepEqual(peers.sort(), ["@bluestage.example", "a@gmail.com", "hjpark@bluestage.example"].sort());
});

test("발주처 열쇠 — 담당자 주소 + 회사 도메인", () => {
  assert.deepEqual(peerKeysOf({ contacts: [{ id: "a", name: "김", email: "gdhong@vectorplan.example" }], domains: ["vectorplan.example", "gmail.com"] }), ["gdhong@vectorplan.example", "@vectorplan.example"]);
});

test("연결 추천 — 이름이 하나만 맞으면 · 둘 맞으면 고르지 않는다 · 메일 도메인으로도", () => {
  const clients = [
    { id: "fnc", name: "(주)에프엔씨엔터테인먼트", domains: [] },
    { id: "wow", name: "사단법인 와우컬처랩", aliases: ["WOW LAB"] },
    { id: "vp", name: "주식회사 벡터플랜", domains: ["vectorplan.example"] },
  ];
  assert.equal(suggestClientFor({ client: "(주)에프엔씨엔터테인먼트" }, clients), "fnc");
  assert.equal(suggestClientFor({ client: "WOW LAB" }, clients), "wow");
  assert.equal(suggestClientFor({ client: "홍길동", note: "- 홍길동 · gdhong@vectorplan.example" }, clients), "vp");
  assert.equal(suggestClientFor({ client: "모르는 곳" }, clients), undefined);
});

test("영업할 곳 — lead 가 있으면 발주처가 아니다 · 모르는 값은 버린다", () => {
  const r = sanitizeClient({ name: "가상 기획", lead: { grade: "Z", month: "2027-13", order: 0, event: " 가상 축제 ", warn: "", clientId: "" } });
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.deepEqual(r.value.lead, { grade: "B", event: "가상 축제" });
  assert.equal(isClient(r.value), false);
  const plain = sanitizeClient({ name: "가상 기획", lead: null });
  assert.ok(plain.ok && !("lead" in plain.value) && isClient(plain.value));
});

test("영업할 곳 순서 — 먼저 걸 순서 › 달 › 등급 › 이름", () => {
  const xs = [
    { name: "다", grade: "A" as const, month: "2027-03" },
    { name: "나", grade: "B" as const, month: "2027-02" },
    { name: "가", grade: "A" as const, month: "2027-02" },
    { name: "라", grade: "C" as const, month: "2027-01", order: 2 },
    { name: "마", grade: "C" as const, month: "2027-01", order: 1 },
    { name: "바", grade: "A" as const },
  ];
  assert.equal(xs.sort(compareLeads).map((x) => x.name).join(""), "마라가나다바");
});

test("발주처 정리 — 이름이 없으면 거절 · 개인 메일 도메인은 버린다", () => {
  assert.equal(sanitizeClient({ name: " " }).ok, false);
  const r = sanitizeClient({ name: "벡터플랜", kind: "agency", domains: ["vectorplan.example", "gmail.com", "neander.co.kr"], contacts: [{ name: "", email: "" }, { name: "홍길동", email: "GDHONG@vectorplan.example" }] });
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.deepEqual(r.value.domains, ["vectorplan.example"]);
  assert.equal(r.value.contacts?.length, 1);
  assert.equal(r.value.contacts?.[0].email, "gdhong@vectorplan.example");
});

test("달 더하기 — 말일을 넘지 않는다", () => {
  assert.equal(addMonths("2026-01-31", 1), "2026-02-28");
  assert.equal(addMonths("2026-11-15", 3), "2027-02-15");
  assert.equal(addMonths("2025-12-16", 12), "2026-12-16");
});

test("정기 연락 — 마지막으로 보낸 날 + 주기, 7일 앞부터 목록에", () => {
  const due = contactDue({ cadence: { everyMonths: 3 }, projects: [], quotes: [], lastOut: "2026-09-05", today: "2026-12-01" });
  assert.equal(due.length, 1);
  assert.equal(due[0].date, "2026-12-05");
  assert.equal(contactDue({ cadence: { everyMonths: 3 }, projects: [], quotes: [], lastOut: "2026-10-01", today: "2026-12-01" }).length, 0);
  // 날짜만 — 그 앞뒤로 연락했으면 끝
  assert.equal(contactDue({ cadence: { nextDate: "2026-12-03" }, projects: [], quotes: [], today: "2026-12-01" }).length, 1);
  assert.equal(contactDue({ cadence: { nextDate: "2026-12-03" }, projects: [], quotes: [], lastOut: "2026-12-01", today: "2026-12-01" }).length, 0);
});

test("작년 이맘때 행사 — 60일 앞부터 · 올해 건이 있거나 연락했으면 뺀다", () => {
  const past = { id: "p1", name: "2025 축제", status: "done", deliveryDate: "2025-12-20" };
  const base = { projects: [past], quotes: [], today: "2026-11-01" };
  const due = contactDue(base);
  assert.equal(due.length, 1);
  assert.equal(due[0].reason, "annual");
  assert.equal(due[0].date, "2026-10-21");
  assert.equal(contactDue({ ...base, today: "2026-10-01" }).length, 0, "아직 이르다");
  assert.equal(contactDue({ ...base, lastIn: "2026-10-25" }).length, 0, "그 사이 연락함");
  assert.equal(contactDue({ ...base, projects: [past, { id: "p2", name: "2026 축제", status: "planning", deliveryDate: "2026-12-18" }] }).length, 0, "올해 건 있음");
});

test("견적 답 기다림 — 보낸 지 7일 · 심사 중 · 그 뒤 받은 연락 없음", () => {
  const projects = [{ id: "p", name: "킥오프", status: "planning" }];
  const quotes = [{ projectId: "p", quoteNo: "26-264", status: "sent", sentDate: "2026-12-02" }];
  assert.equal(contactDue({ projects, quotes, today: "2026-12-05" }).length, 0);
  const due = contactDue({ projects, quotes, today: "2026-12-10" });
  assert.equal(due.length, 1);
  assert.match(due[0].label, /26-264 보낸 지 8일/);
  assert.equal(contactDue({ projects, quotes, today: "2026-12-10", lastIn: "2026-12-04" }).length, 0);
  assert.equal(contactDue({ projects: [{ ...projects[0], status: "active" }], quotes, today: "2026-12-10" }).length, 0);
});

test("수주율 — 심사 중 · 보류는 빼고 센다", () => {
  assert.deepEqual(winRate(["done", "done", "cancelled", "planning", "hold"]), { won: 2, lost: 1, open: 2, rate: 2 / 3 });
  assert.equal(winRate(["planning"]).rate, null);
});

test("홈페이지 알림 메일 읽기", () => {
  const info = parseInquiry(
    "[네안데르 견적 요청] 김가상 — AI 향수 체험",
    "구분: 견적 요청\n이름: 김가상\n이메일: SY@Example.com\n연락처: 010-0000-0000\n회사: -\n행사명: 회사 연말 파티\n견적번호: NQ-1\n",
  );
  assert.equal(info?.kind, "견적 요청");
  assert.equal(info?.name, "김가상");
  assert.equal(info?.email, "sy@example.com");
  assert.equal(info?.company, undefined);
  assert.equal(info?.event, "회사 연말 파티");
  assert.equal(parseInquiry("Re: 견적", ""), undefined);
});

test("서식 채우기", () => {
  assert.equal(fillTemplate("{담당자} 님, {발주처} 건 — {보내는 사람}", { contact: "김용성", client: "더레드플러스", sender: "이동주" }), "김용성 님, 더레드플러스 건 — 이동주");
});
