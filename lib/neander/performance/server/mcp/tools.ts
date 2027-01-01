import "server-only";

// ============================================================
//  클로드 코드에 보이는 도구 — 이름 · 설명 · 보낼 칸 (하는 일은 run.ts · draft.ts)
// ------------------------------------------------------------
//  한 달 결과에 동의하기 · 확정 · 연습 달 · 조정안 · PC 연결과 빼기는 여기에 없다. 돈이 정해지는 일은 사람이 화면에서 한다.
//  올리기 · 고치기 · 답하기는 열쇠의 주인인 임원의 이름으로 기록에 남고, 클로드 코드로 한 것이라는 표시가 함께 붙는다.
// ============================================================
import { adminDb } from "@/lib/neander/server/admin";
import { AccessError } from "@/lib/neander/server/auth";
import { leakIn } from "../../leaks";
import { OBJECTION_LABEL } from "../../model";
import { BIZ, TYPES } from "../../rules";
import { EVIDENCE_MAX, QTY_MAX } from "../../tidy";
import { requireUploader } from "../store";
import { DRAFT_MAX } from "./draft";
import { INTRO, PROMPTS, promptText } from "./guide";
import type { McpServer, McpTool } from "./protocol";
import { RUN, type ToolName } from "./run";
import { worldOf, type World } from "./world";

type Row = Record<string, unknown>;
const str = (description: string, more: Row = {}) => ({ type: "string", description, ...more });
const int = (description: string) => ({ type: "integer", description });
const num = (description: string) => ({ type: "number", description });
const list = (description: string, items: Row, maxItems?: number) => ({ type: "array", description, items, ...(maxItems ? { maxItems } : {}) });
const obj = (properties: Row, required: string[] = [], description?: string) => ({ type: "object", ...(description ? { description } : {}), properties, ...(required.length ? { required } : {}), additionalProperties: false });

const MONTH = str("달 (2026-12 모양). 비우면 지금 보는 달");
const NO = int("성과 번호 — 「성과 12」이면 12");
const PRINT = int("performance_read 나 performance_list 에서 본 print. 사용자가 본 내용이 지금 내용과 같은지 견줍니다");
const EVIDENCE = list("근거. 남이 열어 볼 수 있는 것부터", obj({
  label: str("무엇인지 — 파일 · 저장소 · 메일 · 입금의 이름과 날짜"),
  url: str("https:// 로 시작하는 주소. 없으면 비웁니다"),
  note: str("무엇을 보여 주는 근거인지"),
}, ["label"]), EVIDENCE_MAX);
const FIELDS = {
  title: str("무엇을 해냈는지 한 줄"),
  summary: str("무엇을 왜 했고 지금 어디까지 갔는지. 끝난 일과 예정을 나눠 적습니다"),
  biz: str("사업", { enum: [...BIZ] }),
  type: str("유형. 뜻은 performance_start 에 나옵니다", { enum: [...TYPES] }),
  group: str("묶음 이름. 한 계약의 제안과 제작처럼 한 덩어리인 일끼리 같게 적습니다. 비우면 제목"),
  start: str("일한 첫날 (2026-12-31 모양)"),
  end: str("일한 마지막 날 (2026-12-31 모양). 아직 하는 중이면 오늘"),
  people: list("함께 한 임원마다 한 줄. 몫은 other 와 더해 100", obj({
    name: str("임원 이름. 사용자 본인은 「나」도 됩니다"),
    did: str("이 사람이 구체적으로 한 일"),
    share: num("몫 (0~100)"),
  }, ["name", "did", "share"])),
  other: obj({ share: num("네 사람 밖에서 한 몫 (0~100)"), who: str("누가 무엇을 했는지. 아직 모르면 「확인 중」") }, ["share"], "직원 · 외주 · 협력사가 한 몫"),
  qty: list("셀 수 있는 것. 한 일의 양을 가장 잘 나타내는 수를 맨 위에", obj({
    label: str("무엇을 셌는지"),
    before: num("이 달 전에 있던 수"),
    after: num("지금 전체 수. 더한 수가 아닙니다"),
    unit: str("단위"),
    source: str("어디서 센 수인지"),
  }, ["label", "after"]), QTY_MAX),
  money: obj({ amount: num("부가세를 뺀 공급가 (원)"), note: str("무슨 금액인지. 확정이 아니면 「견적」 「예상」이라고 적습니다") }, [], "ERP 장부에 없는 금액만"),
  contract: str("ERP 장부의 계약 코드 (PJ-2612-07 모양). performance_contracts 로 찾습니다"),
  baseline: str("전부터 있던 것과 새로 한 것을 가르는 글"),
  evidence: EVIDENCE,
};
/** 고칠 때 — 몫만 바꾸면 남이 적은 글을 옮겨 적다 달라지지 않게, 한 일은 비워 보내면 그대로 둔다 */
const PEOPLE = list("함께 한 임원 모두. 몫은 other 와 더해 100", obj({ name: str("임원 이름"), did: str("바꿀 때만. 비우면 적힌 그대로 둡니다"), share: num("몫 (0~100)") }, ["name", "share"]));
const HELPS = list("이 일 덕분에 된 다른 성과. to · to_new · to_text 가운데 하나를 적습니다", obj({
  to: int("도운 성과의 번호"),
  to_new: int("같은 원고에 있는 성과면 몇째 줄인지"),
  to_text: str("아직 성과로 올라오지 않은 결과면 그것이 무엇인지"),
  via: str("사이에 있는 사람이나 회사"),
  how: str("어떻게 도왔는지 한 문장"),
  proof: str("이어졌다는 근거"),
}, ["how"]), 10);

/** 답이 길어도 파일로 돌리지 않고 읽을 글자 수 */
const LONG = 200_000;
const READ = { readOnlyHint: true, openWorldHint: false };
const ADD = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
const CHANGE = { readOnlyHint: false, destructiveHint: true, openWorldHint: false };
type Shown = Omit<McpTool, "name">;
const SHOWN: Record<ToolName, Shown> = {
  performance_start: {
    title: "시작하기", annotations: READ, longest: LONG, inputSchema: obj({}),
    description: "성과를 올리거나 볼 때 가장 먼저 부릅니다. 한 일을 찾는 법과 적는 법, 사업과 유형의 뜻, 이미 있는 성과 목록, 성과에 없는 계약, 사용자가 확인할 것이 나옵니다.",
  },
  performance_draft: {
    title: "올리기 전에 검사하기", annotations: ADD, longest: LONG,
    inputSchema: obj({
      items: list("새로 올릴 성과", obj({ ...FIELDS, helps: HELPS }, ["title", "summary", "biz", "type", "end", "people"]), DRAFT_MAX),
      adds: list("이미 있는 성과에 덧붙일 일", obj({
        no: NO,
        date: str("그 일을 한 날 (2026-12-31 모양)"),
        text: str("무엇을 더 했는지"),
        people: list("한 사람의 이름. 비우면 사용자 본인", { type: "string" }),
        qty_after: num("수가 늘었으면 지금 전체 수. 더한 수가 아닙니다"),
        evidence: obj({ label: str("근거 이름"), url: str("https:// 로 시작하는 주소") }, ["label"], "이 일의 근거"),
      }, ["no", "date", "text"]), DRAFT_MAX),
    }),
    description: `새 성과(items)와 덧붙일 일(adds)을 검사하고 원고로 보관합니다. 아직 올라가지 않습니다. 겹치는 성과, 이미 쓰인 계약, 맞지 않는 몫과 날짜를 알려 줍니다. 둘을 합쳐 한 번에 ${DRAFT_MAX}건까지입니다. 적는 법은 performance_start 에 나옵니다.`,
  },
  performance_upload: {
    title: "올리기", annotations: { ...ADD, idempotentHint: true },
    inputSchema: obj({ draft: str("performance_draft 가 알려 준 원고 번호"), only: list("일부만 올릴 때 그 줄 번호", { type: "integer" }) }, ["draft"]),
    description: "검사한 원고를 ERP에 올립니다. 사용자 이름으로 기록되고 지울 수 없습니다. 기록에서 찾아 적은 것이면 무엇을 올리는지 사용자가 보고 답한 뒤에 부릅니다. 같은 원고를 다시 불러도 이미 올린 것은 또 올라가지 않습니다.",
  },
  performance_list: {
    title: "성과 찾기", annotations: READ, longest: LONG,
    inputSchema: obj({ month: MONTH, person: str("이 임원의 이름이 든 것만"), biz: str("이 사업만", { enum: [...BIZ] }), query: str("제목 · 내용에 든 낱말"), todo: { type: "boolean", description: "true 면 사용자가 확인하거나 답할 것만" } }),
    description: "한 달의 성과 목록을 번호 · 점수와 함께 보여 줍니다. todo 를 true 로 부르면 사용자가 아직 확인하지 않은 성과와 답할 물음이 나옵니다.",
  },
  performance_read: {
    title: "성과 하나 보기", annotations: READ, longest: LONG,
    inputSchema: obj({ no: NO, month: str("보고 싶은 달 (2026-12 모양). 비우면 마지막으로 적은 달") }, ["no"]),
    description: "성과 하나의 내용, 이어진 일, 점수가 나온 계산, 심사 셋이 적은 까닭을 보여 줍니다. 고치거나 확인하기 전에 먼저 부릅니다.",
  },
  performance_edit: {
    title: "성과 고치기", annotations: CHANGE,
    inputSchema: obj({ no: NO, print: PRINT, set: obj({ ...FIELDS, people: PEOPLE }, [], "바꿀 칸만. 목록(people · qty · evidence)은 통째로 바뀌므로 그대로 둘 줄도 함께 적습니다. other · money 는 그 안에서도 보낸 칸만 바뀌고, 글을 지우려면 빈 글을 보냅니다"), add_evidence: EVIDENCE, month: str("print 와 함께 본 month. 비우면 print 가 맞는 달") }, ["no", "print"]),
    description: "이미 올린 성과의 내용을 고칩니다. 사용자가 함께 했거나 올린 성과만 고칠 수 있습니다. 근거만 더할 때는 add_evidence 를 쓰면 다른 사람의 확인이 그대로 남고, 다른 칸을 고치면 함께 한 사람이 다시 확인해야 합니다(고친 사용자 본인은 확인한 것으로 남습니다). 이미 있는 성과에 더한 일은 고치기가 아니라 performance_draft 의 adds 입니다.",
  },
  performance_link: {
    title: "성과 잇기", annotations: CHANGE,
    inputSchema: obj({ from: int("도운 성과의 번호"), to: int("도움을 받은 성과의 번호"), to_text: str("아직 성과로 올라오지 않은 결과면 그것이 무엇인지"), via: str("사이에 있는 사람이나 회사"), how: str("어떻게 도왔는지 한 문장"), proof: str("이어졌다는 근거"), remove: str("지울 때만. performance_read 에서 link 뒤에 적힌 번호") }),
    description: "한 성과가 다른 성과를 도왔다고 잇습니다. 결과가 난 성과의 점수 일부가 도운 쪽으로 갑니다. 실제로 이어진 근거가 있을 때만 잇습니다.",
  },
  performance_reply: {
    title: "확인 · 이의 남기기", annotations: ADD,
    inputSchema: obj({
      replies: list("성과마다 한 줄", obj({
        no: NO,
        kind: str("confirm 내용과 몫이 맞음 · unconfirm 확인을 거둠 · join 나도 함께 했음(text 에 한 일) · not_me 이름이 빠진 것이 맞음 · seen 남이 혼자 한 성과의 내용과 근거를 보았음 · answer 물음에 답할 것을 이미 성과에 적었거나 고칠 것이 없음(글은 저장되지 않음) · object 이의(objection 과 text)", { enum: ["confirm", "unconfirm", "join", "not_me", "seen", "answer", "object"] }),
        print: PRINT,
        text: str("join 은 함께 한 일, object 는 무엇이 어떻게 다른지 사실로 (10자 이상). 다른 답에는 쓰지 않습니다"),
        objection: str(Object.entries(OBJECTION_LABEL).map(([k, v]) => `${k} ${v}`).join(" · "), { enum: Object.keys(OBJECTION_LABEL) }),
        month: str("print 와 함께 본 month. 비우면 print 가 맞는 달"),
      }, ["no", "kind"]), 80),
    }, ["replies"]),
    description: "사용자가 이 대화에서 직접 말한 확인 · 이의 · 답만 남깁니다. 사용자가 내용을 보지 않았거나 답하지 않은 것은 보내지 않습니다. 확인은 그 사람이 내용과 몫에 동의했다는 기록이 됩니다.",
  },
  performance_remove: {
    title: "성과 빼기", annotations: CHANGE,
    inputSchema: obj({ no: NO, reason: str("빼는 까닭. 네 사람이 모두 봅니다") }, ["no", "reason"]),
    description: "잘못 올린 성과를 점수에서 뺍니다. 기록에는 까닭과 함께 남습니다. 사용자가 빼 달라고 했을 때만 씁니다. 함께 한 사람이 확인한 성과는 혼자 뺄 수 없습니다.",
  },
  performance_result: {
    title: "점수와 금액 보기", annotations: READ, longest: LONG, inputSchema: obj({ month: MONTH }),
    description: "한 달의 사업별 · 사람별 금액과 점수, 사용자가 받는 돈이 어느 성과에서 왔는지 보여 줍니다.",
  },
  performance_contracts: {
    title: "ERP 계약 찾기", annotations: READ, longest: LONG, inputSchema: obj({ query: str("고객 · 계약 이름 · 코드에 든 낱말. 비우면 새것부터 40건") }),
    description: "ERP 장부에 있는 계약의 코드와 금액, 이미 어느 성과에 있는지 찾습니다. 매출 성과를 올릴 때 contract 에 적을 코드를 여기서 찾습니다.",
  },
};
export const TOOLS: McpTool[] = Object.entries(SHOWN).map(([name, t]) => ({ name, ...t }));

/** 화면 주소의 앞부분 — 요청이 온 그 주소 */
export const siteOf = (req: Pick<Request, "headers" | "url">) => `${req.headers.get("x-forwarded-proto")?.split(",")[0] ?? new URL(req.url).protocol.replace(":", "")}://${req.headers.get("host") ?? new URL(req.url).host}`;

/** 사람에게 보일 까닭인가 — 우리가 한국어로 적어 던진 것만. 장부를 읽다 난 오류(번호가 붙어 온다)와 코드가 넘어진 것은 사람이 고칠 수 없다 */
export const isTold = (e: unknown): e is Error => e instanceof Error && (e.constructor === Error || e instanceof AccessError) && (e as Error & { code?: unknown }).code === undefined && /[가-힣]/.test(e.message);

export const serverOf = (req: Request): McpServer => ({
  info: { name: "neander", title: "네안데르 성과 관리", version: "1.0.0" },
  instructions: INTRO, tools: TOOLS, prompts: PROMPTS, prompt: promptText,
  async call(name, args) {
    const start = Date.now();
    try {
      const db = adminDb();
      const gate = await requireUploader(req, db);
      const leak = leakIn(args);
      if (leak) throw new Error(leak);
      return await (RUN[name as ToolName] as (w: World, a: Row, start: number) => Promise<string>)(await worldOf(db, gate, siteOf(req)), args, start);
    } catch (e) {
      if (isTold(e)) throw e;
      console.error(`[performance/mcp] ${name}`, e);
      throw new Error("ERP 서버가 자료를 읽거나 쓰지 못했습니다. 잠시 뒤에 다시 불러 주세요. 올리던 중이었으면 같은 원고 번호로 다시 부르면 남은 것만 올라갑니다.");
    }
  },
});
