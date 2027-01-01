// ============================================================
//  심사기 — 네 사람의 PC 에서 돌며 심사 AI 를 부르는 프로그램이 지금 무엇을 할 수 있나 (순수 함수)
// ------------------------------------------------------------
//  심사 AI 는 서버가 돈을 내고 부르지 않는다. 임원이 이미 내고 있는 구독으로, 그 사람의 PC 에서 부른다.
//  그래서 부를 수 있는 PC 가 하나도 켜져 있지 않으면 심사는 실패하지 않고 줄에서 기다린다.
//  점수와 금액은 저장된 판단으로 계산하므로 PC 가 꺼져 있어도 그대로 보인다.
//  심사기의 코드는 scripts/neander/performance-judge 에 있다.
// ============================================================

/** AI 를 부르는 프로그램 */
export type Tool = "claude" | "codex" | "agy";
export const TOOLS: Tool[] = ["claude", "codex", "agy"];
export const TOOL_LABEL: Record<Tool, string> = { claude: "클로드", codex: "코덱스", agy: "안티그래비티" };
export type Effort = "low" | "medium" | "high";
/** 부를 수 없는 까닭 — 한도가 거의 참 · 로그인이 없거나 오래됨 · 프로그램이 없음 · 한도를 넘기면 돈이 나가는 계정 · 답이나 남은 한도를 받지 못해 쉬는 중 */
export type Halt = "full" | "login" | "none" | "pay" | "sick";
export const HALTS: Halt[] = ["full", "login", "none", "pay", "sick"];

export interface ToolState {
  ok: boolean;
  why?: Halt;
  /** 한도가 풀리는 때 · 쉬었다 다시 부를 때 */
  until?: number;
}
export interface Pc {
  id: string;
  /** 이 PC 를 쓰는 임원 */
  who: string;
  label: string;
  /** 더한 때 */
  made: number;
  /** 이 PC 로 심사를 돕나 */
  judge: boolean;
  /** 이 PC 의 클로드 코드로 성과를 올릴 수 있나 · 마지막으로 쓴 때(0 이면 아직 없음) */
  linked: boolean;
  used: number;
  /** 마지막으로 소식을 보낸 때 — 0 이면 아직 켠 적이 없다 */
  at: number;
  /** 방금까지 소식이 있었나 — 서버가 읽을 때 잰다. 브라우저의 시계는 틀릴 수 있다 */
  on: boolean;
  tools: Partial<Record<Tool, ToolState>>;
  /** 그 PC 에 깔린 심사기의 판 */
  v: number;
}
/** 심사기와 서버가 주고받는 모양을 바꾸면 올린다 — 판이 다른 심사기에는 일을 주지 않는다 */
export const PC_VERSION = 1;
/** 소식이 이만큼 없으면 꺼진 것으로 본다 */
export const ON_MS = 90_000;
/** 판이 다른 심사기는 쉬느라 5분에 한 번만 들른다 — 켜져 있는데 꺼졌다고 적히지 않게 더 기다린다 */
export const OLD_ON_MS = 330_000;
/** 심사 셋 · 감사 셋 가운데 적어도 이만큼은 답해야 한다 — 한 사람의 PC 가 혼자 정하지 못하게 */
export const LEAST = 2;
/** 일을 맡을 수 있는 PC — 켜져 있고 판이 같은 것 */
export const isOn = (p: Pick<Pc, "on" | "v">) => p.on && p.v === PC_VERSION;
/** 지금 이 프로그램으로 답할 수 있는 PC. who 를 주면 그 사람의 것만 */
export const ableOf = (pcs: Pc[], tool: Tool, who?: string) => pcs.filter((p) => isOn(p) && !!p.tools[tool]?.ok && (!who || p.who === who));

/** 설치 명령 — 이 저장소에 공개된 파일을 받아 돌린다. 열쇠를 빼면 있던 열쇠로 새 판만 다시 깐다 */
const SETUP = "https://raw.githubusercontent.com/nadrsunflower-ux/acscenterp/main/scripts/neander/performance-judge/setup.mjs";
export const setupOf = (key = "") => ({
  win: `$f="$env:TEMP\\neander-judge.mjs"; iwr -useb ${SETUP} -OutFile $f; node $f ${key}`.trim(),
  mac: `curl -fsSL ${SETUP} -o /tmp/neander-judge.mjs && node /tmp/neander-judge.mjs ${key}`.trim(),
});

const clock = (at: number, now: number) => {
  const d = new Date(at + 9 * 3600_000).toISOString();
  const day = d.slice(0, 10) === new Date(now + 9 * 3600_000).toISOString().slice(0, 10) ? "" : `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일 `;
  return `${day}${Number(d.slice(11, 13))}시${d.slice(14, 16) === "00" ? "" : ` ${Number(d.slice(14, 16))}분`}`;
};
const openAt = (until: number | undefined, now: number) => (until && Number.isFinite(until) && until > now ? `, ${clock(until, now)}에 풀림` : "");
const STATE: Record<Halt, string> = { full: "한도가 거의 참", login: "로그인이 없거나 오래됨", none: "없음", pay: "돈이 나갈 수 있어 부르지 않음", sick: "답이나 남은 한도를 받지 못해 잠시 쉼" };
/** 한 PC 에서 프로그램 하나의 상태 */
export function stateText(s: ToolState | undefined, now = Date.now()): string {
  if (s?.ok) return "부를 수 있음";
  return `${STATE[s?.why ?? "none"]}${s?.why === "full" ? openAt(s.until, now) : ""}`;
}
/** 이 프로그램을 지금 부를 수 없는 까닭 — 켜진 PC 들 가운데 가장 빨리 풀리는 것으로 */
export function haltText(pcs: Pc[], tool: Tool, now = Date.now()): string {
  const states = pcs.filter(isOn).map((p) => p.tools[tool]);
  const full = states.filter((s) => s?.why === "full").map((s) => s!.until ?? Infinity);
  if (full.length) return `${TOOL_LABEL[tool]} 구독의 한도가 거의 차서 쉬는 중${openAt(Math.min(...full), now)}`;
  if (states.some((s) => s?.why === "login")) return `${TOOL_LABEL[tool]} 로그인이 없거나 오래됨`;
  if (states.some((s) => s?.why === "pay")) return `${TOOL_LABEL[tool]} 계정에서 돈이 나갈 수 있어 부르지 않음`;
  if (states.some((s) => s?.why === "sick")) return `${TOOL_LABEL[tool]}의 답이나 남은 한도를 받지 못해 쉬는 중`;
  return states.length ? `켜진 PC에 ${TOOL_LABEL[tool]}가 없음` : "켜진 PC가 없음";
}
/** 심사 셋이나 감사 셋을 시작하지 못하는 까닭 — 시작할 수 있으면 비어 있다 */
export function stopOf(all: Pc[], seats: { label: string; tool: Tool }[], nameOf: (id: string) => string, now = Date.now()): string | undefined {
  const pcs = all.filter((p) => p.judge);
  if (seats.filter((s) => ableOf(pcs, s.tool).length).length >= LEAST) return undefined;
  if (!pcs.length) return "심사 AI를 부를 PC가 아직 없습니다. 심사도 돕게 내 PC를 연결하면 시작합니다.";
  const on = pcs.filter((p) => p.on);
  if (!on.length) return `심사 AI를 부르는 PC가 꺼져 있습니다. ${[...new Set(pcs.map((p) => nameOf(p.who)))].join(" · ")} 님의 PC가 켜지면 저절로 이어집니다.`;
  if (!on.some(isOn)) return "PC에 깔린 심사기가 옛것입니다. 「심사 기록」 탭의 그 PC 아래에 있는 명령을 그 PC에서 돌리면 이어집니다.";
  const whys = seats.filter((s) => !ableOf(pcs, s.tool).length).map((s) => `${s.label}: ${haltText(pcs, s.tool, now)}`);
  return `${whys.join(". ")}. 셋 가운데 둘을 부를 수 있게 되면 저절로 이어집니다.`;
}
