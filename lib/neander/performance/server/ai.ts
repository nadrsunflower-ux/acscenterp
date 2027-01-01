import "server-only";

// ============================================================
//  AI 에게 묻기 — 물음을 창구에 적어 두고, 네 사람의 PC 에서 도는 심사기가 답을 적을 때까지 기다린다
// ------------------------------------------------------------
//  서버에는 AI 를 부르는 키가 없다. 임원이 이미 내고 있는 구독으로 그 PC 에서 부르므로 심사에 돈이 들지 않는다.
//  사람 이름은 blind.ts 가 이미 가린 뒤다. 맡은 PC 가 꺼지면 다른 PC 에 넘긴다.
//    · 답이 늦거나 읽을 수 없으면 AiError — 한 번만 다시 묻는다. 다른 사람의 PC 가 있으면 그쪽에 먼저 묻는다
//    · 답할 수 있는 PC 가 하나도 없거나 물음이 몰려 아무도 맡지 못했으면 AiOut — 실패가 아니다. 심사는 줄로 돌아가 기다린다
// ============================================================
import { gzipSync } from "node:zlib";
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import type { PanelMember } from "../panel";
import { fateOf, type AskDoc, type AskKind } from "./desk";
import { clean, pcsNow, refs } from "./store";

export interface AskArgs {
  kind: AskKind;
  /** 어느 AI 에게 — 화면에 적을 이름(label)도 여기에서 온다 */
  to: Pick<PanelMember, "label" | "tool" | "model" | "effort">;
  user: string;
  /** 이 시각까지는 답을 받아야 한다 — 서버 함수가 저장도 못 한 채 끊기지 않게 */
  until: number;
  room?: string;
  about?: string[];
  only?: string;
  /** 같은 심사에 이미 답한 사람 — 되도록 다른 사람의 PC 로 보낸다 */
  sat?: string[];
}
export interface Answer {
  json: unknown;
  ms: number;
  /** 어느 임원의 PC 가 답했나 */
  who: string;
  /** 답한 모델 */
  model: string;
}
/** by 는 맡았다가 답하지 못한 PC 를 쓰는 임원, sat 은 그 사람까지 넣어 이미 맡았던 사람들 */
export class AiError extends Error {
  constructor(text: string, readonly by?: string, readonly sat: string[] = by ? [by] : []) {
    super(text);
  }
}
export class AiOut extends Error {}

/** 답이 왔는지 보는 간격 */
const LOOK_MS = 1_200;
/** 답이 없으면 몇 번에 한 번씩 맡은 PC 가 살아 있는지 본다 */
const CHECK_EVERY = 5;
/** 다시 물으려면 적어도 이만큼은 남아 있어야 한다 */
const AGAIN_MS = 35_000;
const rest = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function askOnce(db: Firestore, { kind, to, user, until, room, about, only, sat }: AskArgs): Promise<Answer> {
  const r = refs(db);
  const ref = r.asks.doc();
  const doc: Omit<AskDoc, "user"> = clean({ kind, tool: to.tool, model: to.model, effort: to.effort, who: to.label, room, about, only, sat: sat?.length ? sat : undefined, at: Date.now(), until });
  const stop = fateOf({ ...doc, user: gzipSync("") }, await pcsNow(db));
  if (stop.then === "out") throw new AiOut(stop.text);
  const knock = () => r.live.set({ knock: FieldValue.increment(1) }, { merge: true });
  const ownerOf = async (cur: AskDoc) => (await pcsNow(db)).find((p) => p.id === cur.by)?.who;
  const failed = async (text: string, cur: AskDoc) => {
    const by = await ownerOf(cur);
    return new AiError(text, by, [...new Set([...(cur.sat ?? []), ...(by ? [by] : [])])]);
  };
  await ref.set({ ...doc, user: gzipSync(user) });
  await knock();
  try {
    for (let n = 1; ; n++) {
      await rest(LOOK_MS);
      const cur = (await ref.get()).data() as AskDoc | undefined;
      if (!cur) throw new AiError(`${to.label}: 물음이 도중에 사라졌습니다.`);
      if (cur.answer !== undefined) return { json: JSON.parse(cur.answer), ms: cur.ms ?? 0, who: (await ownerOf(cur)) ?? "", model: cur.said || to.model };
      if (Date.now() > until) throw cur.by ? await failed(`${to.label}: 정해진 시간 안에 답하지 못했습니다.`, cur) : new AiOut(`${to.label}: 물음이 몰려 아직 맡은 PC가 없음`);
      if (!cur.error && n % CHECK_EVERY) continue;
      const fate = fateOf(cur, await pcsNow(db));
      if (fate.then === "out") throw new AiOut(fate.text);
      if (fate.then === "bad") throw await failed(fate.text, cur);
      if (fate.then === "release") {
        await ref.update({ by: FieldValue.delete(), error: FieldValue.delete() });
        await knock();
      }
    }
  } finally {
    await ref.delete().catch(() => undefined);
  }
}

export async function ask(db: Firestore, a: AskArgs): Promise<Answer> {
  try {
    return await askOnce(db, a);
  } catch (e) {
    if (e instanceof AiOut || a.until - Date.now() < AGAIN_MS) throw e;
    console.error("[performance] AI", a.to.model, e);
    // 틀린 답을 받은 뒤에 부를 PC 가 없어진 것은 「틀린 답」 으로 남긴다. 「부를 PC 없음」 으로 바꾸면 세지 않으므로, 고장 난 프로그램을 끝없이 다시 부른다
    return askOnce(db, { ...a, sat: e instanceof AiError ? e.sat : a.sat }).catch((x) => { throw x instanceof AiOut ? e : x; });
  }
}
