import assert from "node:assert/strict";
import { test } from "node:test";
import { projectTitleHint, projectTitleIssues } from "./project-title";

test("titles that follow the rule have no issues", () => {
  for (const t of [
    "2027 가상전자 킥오프 — AI 레이싱 포토부스",
    "2027 가상호텔 의학 학술대회 — AI 사주 키오스크 + 향수 기프트",
    "2026 가상엔터 — 룸스프레이 1·2차",
    "2026 상하이 출장",
  ]) assert.deepEqual(projectTitleIssues(t), [], t);
});

test("old-style titles are flagged for each broken part", () => {
  assert.deepEqual(projectTitleIssues("vector.kr 홍길동 팝업 AI 손금 키오스크 (4/5~7 강원 영동 · 600명)"), [
    "맨 앞에 연도(예: 2027)", "날짜는 날짜 칸에", "인원은 메모에", "연락처 · 사이트는 발주처 칸에", "괄호 설명은 메모에", "목록에서 잘릴 만큼 김",
  ]);
  assert.ok(projectTitleIssues("2026 (연락두절) 교육AX 대전환 AI 체험부스").includes("상태는 상태 칸에"));
  assert.ok(projectTitleIssues("2026 가상그룹 송년회 — 게임 12월 초").includes("날짜는 날짜 칸에"));
  assert.ok(projectTitleIssues("2027 VECTOR KOREA 브랜드사 인터널 행사 AI 관상 · 사주 키오스크 부산 가상 호텔").includes("목록에서 잘릴 만큼 김"));
});

test("hint shows the format when fine, the issues when not", () => {
  assert.equal(projectTitleHint("").bad, false);
  assert.equal(projectTitleHint("2026 가상증권 시상식 — AI 체험 부스").bad, false);
  assert.match(projectTitleHint("가상증권 시상식 (12/15)").text, /^제목 규칙: /);
});
