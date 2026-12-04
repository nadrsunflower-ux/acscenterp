// ============================================================
//  프로젝트 제목 규칙 (2026-12-04 정함)
// ------------------------------------------------------------
//    연도 행사 — 우리가 하는 일
//    예) 2027 가상전자 킥오프 — AI 레이싱 포토부스
//
//  · 연도: 행사가 열리는 해 네 자리(정기 · 개발 건은 시작한 해).
//  · 행사: 고객이 부르는 행사 이름. 대행사를 거치면 실제 주최 · 행사.
//    이름이 없으면 「회사 + 행사 종류」, 그래도 헷갈리면 장소 한 낱말.
//  · 하는 일: 우리 상품. 둘 이상이면 「+」 로 잇는다.
//  · 넣지 않는다: 날짜 · 인원 · 상태 · 담당자 연락처 · 괄호 설명 —
//    모두 다른 칸(날짜 · 상태 · 발주처 · 메모)에 있다.
//  · 목록 칸(약 23rem)에서 잘리지 않을 만큼 짧게.
//
//  여기서는 규칙을 「어긴 것」 만 찾는다. 「—」 가 없는 건(출장 · 내부 일)
//  처럼 틀에 안 맞아도 되는 경우가 있어 그 틀 자체는 묻지 않는다.
// ============================================================

export const PROJECT_TITLE_FORMAT = "연도 행사 — 우리가 하는 일";
export const PROJECT_TITLE_EXAMPLE = "2027 가상전자 킥오프 — AI 레이싱 포토부스";

/** 목록 제목 칸에 한 줄로 들어가는 폭(한글 한 글자 = 1). 2026-12-04 화면에서 33쯤부터 잘려 여유를 둔다 */
export const PROJECT_TITLE_MAX_WIDTH = 32;

/** 한글 · 한자 = 1, 그 밖(영문 · 숫자 · 빈칸 · 기호) = 0.55 — 대략의 글자 폭 */
export function projectTitleWidth(name: string): number {
  let w = 0;
  for (const ch of name) w += /[ᄀ-ᇿ㄰-㆏가-힣一-鿿]/.test(ch) ? 1 : 0.55;
  return w;
}

const STATUS_WORDS = /(유찰|연락\s?두절|취소|보류|심사\s?중|확정|수주)/;

/** 규칙에 어긋난 곳 — 사람에게 보여 줄 짧은 문장들. 비면 규칙대로다 */
export function projectTitleIssues(raw: string): string[] {
  const name = raw.normalize("NFC").trim();
  if (!name) return [];
  const out: string[] = [];
  if (!/^20\d{2}\s/.test(name)) out.push("맨 앞에 연도(예: 2027)");
  if (/\d{1,2}\s?\/\s?\d{1,2}|\d{1,2}월(\s?(초|중순|말))?/.test(name)) out.push("날짜는 날짜 칸에");
  if (/\d+\s?명/.test(name)) out.push("인원은 메모에");
  if (STATUS_WORDS.test(name)) out.push("상태는 상태 칸에");
  if (/@|\d{2,4}-\d{3,4}-\d{4}|[a-z0-9-]+\.(co\.kr|kr|com|net|io)\b/i.test(name)) out.push("연락처 · 사이트는 발주처 칸에");
  if (/[()（）]/.test(name)) out.push("괄호 설명은 메모에");
  if (projectTitleWidth(name) > PROJECT_TITLE_MAX_WIDTH) out.push("목록에서 잘릴 만큼 김");
  return out;
}

/** 입력칸 밑에 붙일 한 줄 — 규칙대로면 틀만 알려 준다 */
export function projectTitleHint(name: string): { text: string; bad: boolean } {
  const issues = projectTitleIssues(name);
  if (issues.length === 0) return { text: `${PROJECT_TITLE_FORMAT} — 예) ${PROJECT_TITLE_EXAMPLE}`, bad: false };
  return { text: `제목 규칙: ${issues.join(" · ")}`, bad: true };
}
