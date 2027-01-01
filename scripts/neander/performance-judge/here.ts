// 점검 스크립트가 심사기와 똑같은 방법으로 이 PC 에서 AI 를 부른다 — 프로그램마다 한꺼번에 셋까지
import type { Effort, Tool } from "@/lib/neander/performance/pcs";
import { callTool, markOf, readLimit, stopBy } from "./tools.mjs";

const STOP = { pay: "한도를 넘기면 돈이 나가는 계정이라 부르지 않습니다", full: "구독 한도의 97%를 넘겨 써서 부르지 않습니다" };
/** 읽은 한도는 이만큼만 믿는다 */
const FRESH = 180_000;
type Limit = Awaited<ReturnType<typeof readLimit>>;
/** 로그인마다 마지막으로 안 한도 */
const known = new Map<string, { at: number; limit: Promise<Limit> }>();
/** 심사기처럼 부르기 바로 앞에 남은 한도를 본다. 돌려주는 것은 그때의 로그인이다 */
async function ready(tool: Tool): Promise<string> {
  const login = `${tool} ${markOf(tool)}`;
  const had = known.get(login);
  if (!had || Date.now() - had.at > FRESH) known.set(login, { at: Date.now(), limit: readLimit(tool) });
  const limit = await known.get(login)!.limit;
  // 읽는 사이에 다른 계정으로 바뀌었으면 그 계정의 한도를 읽는다
  if (login !== `${tool} ${markOf(tool)}`) return ready(tool);
  const why = stopBy(limit);
  if (why) throw new Error(STOP[why]);
  return login;
}

const AT_ONCE = 3;
const busy = new Map<Tool, number>();
const line: { tool: Tool; go: () => void }[] = [];
async function seat(tool: Tool) {
  if ((busy.get(tool) ?? 0) >= AT_ONCE) await new Promise<void>((go) => line.push({ tool, go }));
  else busy.set(tool, (busy.get(tool) ?? 0) + 1);
  return () => {
    const next = line.findIndex((x) => x.tool === tool);
    if (next >= 0) line.splice(next, 1)[0].go();
    else busy.set(tool, busy.get(tool)! - 1);
  };
}
export async function callHere(a: { tool: Tool; model: string; effort: Effort; kind: string; system: string; schema: object; user: string }) {
  const leave = await seat(a.tool);
  let login = "";
  try {
    login = await ready(a.tool);
    const from = Date.now();
    const { json, limit } = await callTool({ ...a, ms: 240_000 });
    if (limit) known.set(login, { at: Date.now(), limit: Promise.resolve(limit) });
    return { json, ms: Date.now() - from };
  } catch (e) {
    // 부르다 거절당했으면 이 점검이 끝날 때까지 그 로그인으로는 다시 부르지 않는다
    const { why } = e as { why?: string };
    if (login && (why === "pay" || why === "full")) known.set(login, { at: Infinity, limit: Promise.resolve({ used: 1, pay: why === "pay" }) });
    throw e;
  } finally {
    leave();
  }
}
