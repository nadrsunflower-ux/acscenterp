import { NextResponse } from "next/server";
import { accessErrorResponse } from "@/lib/neander/server/auth";
import { adminDb } from "@/lib/neander/server/admin";
import { leakIn } from "@/lib/neander/performance/leaks";
import type { LogRow } from "@/lib/neander/performance/model";
import { actionsOf, type ActionName } from "@/lib/neander/performance/server/actions";
import { runAudit } from "@/lib/neander/performance/server/audit";
import { answer, visit } from "@/lib/neander/performance/server/desk";
import { idOf, monthOf, text as textOf } from "@/lib/neander/performance/server/input";
import { runJudge } from "@/lib/neander/performance/server/judge";
import { draftFrom } from "@/lib/neander/performance/server/record";
import { buildView, candidatesOf, carryOf, homeOf } from "@/lib/neander/performance/server/service";
import { AGAIN, AUDIT_SYSTEM, JUDGE_SYSTEM, RECORD_SYSTEM, RETHINK, TWIN } from "@/lib/neander/performance/server/prompts";
import { PC_HEADER, pcsNow, refs, requireExec, requirePc } from "@/lib/neander/performance/server/store";
import { LONGEST } from "@/lib/neander/performance/tidy";

// ============================================================
//  성과 관리 API (/neander/performance) — 임원 네 사람만
// ------------------------------------------------------------
//  GET  ?month=           화면 전체
//       ?view=rev         바뀌었는지와 심사 진행 · 켜진 PC 만 (몇 초마다 묻는다)
//       ?view=judgement&id=   심사 셋이 적은 이유 원문
//       ?view=log&after=  공개 기록 — 이 번호 다음부터 끊어 받아, 브라우저가 사슬을 처음부터 다시 계산한다
//       ?view=prompts     AI 에게 준 지시문 전문 — 네 사람이 모두 읽을 수 있다
//       ?view=candidates&month=   ERP 에 있는데 아직 성과로 올라오지 않은 계약
//  POST { action, … }     draft(글 정리) · 나머지는 server/actions.ts
//       x-neander-judge   네 사람의 PC 에서 도는 심사기 — 들르기 · 답하기 · 심사 시작 · 감사 시작만 할 수 있다 (server/desk.ts)
//  점수를 직접 고치는 동작은 없다.
// ============================================================
export const dynamic = "force-dynamic";
/** 심사 셋 + 다시 보기 한 번까지 한 요청 안에서 끝낸다 */
export const maxDuration = 300;
/** 기록은 끊어 보낸다 — 줄마다 고치기 전 · 후가 들어 있어, 통째로 보내면 언젠가 응답 크기 한도에 걸린다 */
const LOG_ROWS = 500;
const LOG_BYTES = 3_000_000;

const fail = (e: unknown, where: string) => {
  const denied = accessErrorResponse(e);
  if (denied) return denied;
  console.error(`[performance] ${where}`, e);
  return NextResponse.json({ error: e instanceof Error ? e.message : "알 수 없는 오류" }, { status: 400 });
};

export async function GET(req: Request) {
  try {
    const db = adminDb();
    const gate = await requireExec(req, db);
    const q = new URL(req.url).searchParams;
    const r = refs(db);
    switch (q.get("view")) {
      case "rev": {
        const [head, live] = (await db.getAll(r.head, r.live)).map((d) => d.data());
        return NextResponse.json({ rev: Number(head?.rev ?? 0), jobs: live?.jobs ?? {}, pcs: await pcsNow(db, live ?? {}) });
      }
      case "prompts":
        return NextResponse.json({ judge: JUDGE_SYSTEM, rethink: RETHINK, again: AGAIN, twin: TWIN, audit: AUDIT_SYSTEM, record: RECORD_SYSTEM });
      case "judgement": {
        const d = await r.judgements.doc(idOf(q.get("id"), "심사 기록")).get();
        if (!d.exists) throw new Error("심사 기록이 없습니다.");
        return NextResponse.json({ judgement: d.data() });
      }
      case "log": {
        const item = q.get("item");
        if (item) {
          const rows = (await r.log.where("itemId", "==", idOf(item, "성과")).get()).docs.map((d) => d.data() as LogRow);
          return NextResponse.json({ rows: rows.sort((a, b) => b.seq - a.seq) });
        }
        // 끝 번호를 먼저 읽고 거기까지만 보낸다 — 읽는 사이에 붙은 줄 때문에 끝이 어긋나 보이지 않게
        const head = (await r.head.get()).data();
        const seq = Number(head?.seq ?? 0);
        const after = Math.max(0, Math.floor(Number(q.get("after")) || 0));
        const all = (await r.log.where("seq", ">", after).where("seq", "<=", seq).orderBy("seq").limit(LOG_ROWS).get()).docs.map((d) => d.data() as LogRow);
        let bytes = 0;
        const rows = all.filter((row, i) => (bytes += Buffer.byteLength(JSON.stringify(row))) < LOG_BYTES || !i);
        return NextResponse.json({ rows, more: rows.length > 0 && rows[rows.length - 1].seq < seq, head: { seq, hash: head?.hash ?? "" } });
      }
      case "candidates":
        return NextResponse.json(await candidatesOf(db, monthOf(q.get("month"), gate.settings.startMonth)));
      default: {
        // 달이 적혀 있지 않거나 시작한 달보다 앞이면 먼저 보일 달을 고른다 — 오류로 답하면 그 주소로는 화면을 열 수 없다
        const { startMonth } = gate.settings;
        const month = q.get("month");
        return NextResponse.json(await buildView(db, gate, monthOf(month && month >= startMonth ? month : await homeOf(db, gate), startMonth)));
      }
    }
  } catch (e) {
    return fail(e, "GET");
  }
}

type Sent = Record<string, unknown>;
const bodyOf = async (req: Request) => (await req.json().catch(() => ({}))) as Sent;
/** 심사기가 온 것 — 사람의 동작은 하나도 할 수 없다 */
async function fromPc(req: Request, start: number) {
  const db = adminDb();
  const from = await requirePc(req, db);
  const body = await bodyOf(req);
  const month = () => monthOf(body.month, from.gate.settings.startMonth);
  switch (body.action) {
    case "pc.visit":
      return visit(db, from, body);
    case "pc.answer":
      return answer(db, from, body);
    case "judge.run":
      return runJudge(db, from.gate, idOf(body.id, "성과"), month(), await carryOf(db, from.gate, month()), start);
    case "audit.run":
      return runAudit(db, from.gate, month(), start);
    default:
      throw new Error("모르는 동작입니다.");
  }
}

export async function POST(req: Request) {
  const start = Date.now();
  try {
    if (req.headers.has(PC_HEADER)) return NextResponse.json(await fromPc(req, start));
    const db = adminDb();
    const gate = await requireExec(req, db);
    const body = await bodyOf(req);
    const leak = leakIn(body);
    if (leak) throw new Error(leak);
    const month = monthOf(body.month, gate.settings.startMonth);
    switch (body.action) {
      case "draft": {
        const text = textOf(body.text, LONGEST.draft, "한 일");
        if (text.length < 5) throw new Error("한 일을 적어 주세요.");
        return NextResponse.json(await draftFrom(db, gate, month, text, start));
      }
      default: {
        const actions = actionsOf(db, gate);
        const run = Object.prototype.hasOwnProperty.call(actions, String(body.action)) ? actions[body.action as ActionName] : undefined;
        if (!run) throw new Error("모르는 동작입니다.");
        return NextResponse.json({ ok: true, ...(await run(body)) });
      }
    }
  } catch (e) {
    return fail(e, "POST");
  }
}
