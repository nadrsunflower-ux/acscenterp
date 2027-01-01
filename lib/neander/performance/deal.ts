// ============================================================
//  성과 관리 — 계약 하나와 거기에 딸린 제안 · 제작을 한 번에 재는 법
// ------------------------------------------------------------
//    제안   그 계약을 따낸 일이다. 계약 값 가운데 「계약」 몫(매출이면 절반)과 겹치므로 큰 쪽만 세고,
//           해낸 몫과 돈을 받은 몫은 그 위에 더한다. 그래서 큰 제안 끝에 작은 계약을 맺어도 해낸 일은 셈에 남는다
//    제작   그 계약을 해낸 일이다. 계약을 다 끝냈을 때의 값까지만 보탠다. 제작이 그보다 큰 일이면 그것이 값이다
//
//  이번 달 점수 = 지금까지의 값 − 지난달까지 센 값. 다만 계약을 맺은 달에는 그 계약 없이 올렸을 때보다 줄지 않는다.
//  그렇게 계약 값보다 먼저 세어 준 만큼(ahead)은 적어 두었다가, 그 계약이 나아가는 달에 먼저 메운다.
//  그래서 몇 건으로, 몇 달에 나눠 올려도 「계약의 값」 과 「계약 없이 저마다 올린 합」 가운데 큰 쪽을 넘지 않는다.
// ============================================================
import { TYPE_RULE, type PerfType } from "./rules";

/** 한 계약을 한 때에 잰 값 */
export interface Side {
  full: number;
  /** 다 끝냈을 때의 값과, 그 가운데 처음 단계의 몫 */
  most: number;
  head: number;
}
/** 계약 한 칸 — 지난달까지는 그때의 금액으로 잰다. 이번 달에 금액이 바뀌어도 지난달에 센 것이 커지지 않는다 */
export interface Money {
  now: Side;
  before: Side;
}
export interface Soft {
  pitch: number;
  work: number;
}
export const sideOf = (type: PerfType, full: number, stage: number): Side => {
  const most = stage > 0 ? full / stage : full;
  return { full, most, head: (most * TYPE_RULE[type].stages[0].pct) / 100 };
};
/** 둘 가운데 작은 쪽만 — 줄어든 계약에서 지난달 몫을 지금 값보다 많이 빼지 않게 */
export const lower = (a: Side, b: Side): Side => ({ full: Math.min(a.full, b.full), most: Math.min(a.most, b.most), head: Math.min(a.head, b.head) });
/** 계약 여럿과 제안 하나 — 제안은 가장 크게 남는 계약 하나에 얹는다 */
const withPitch = (list: { all: number; head: number }[], pitch: number) =>
  list.length ? Math.max(...list.map((_, k) => Math.hypot(...list.map((u, i) => u.all + (i === k ? Math.max(0, pitch - u.head) : 0))))) : pitch;

function worth(list: Side[], { pitch, work }: Soft): number {
  const there = list.filter((u) => u.full > 0);
  const cash = withPitch(there.map((u) => ({ all: u.full, head: Math.min(u.full, u.head) })), pitch);
  const roof = there.length ? withPitch(there.map((u) => ({ all: u.most, head: u.head })), pitch) : Infinity;
  return Math.max(cash, Math.hypot(pitch, work), Math.min(Math.hypot(cash, work), roof));
}
/**
 * 이번 달에 늘어난 값. had 는 이 계약에 딸려 지난달까지 센 제안 · 제작, add 는 이번 달에 새로 한 것.
 * floor 는 이번 달에 맺은 계약이 없었을 때의 점수, ahead 는 지난달까지 계약 값보다 먼저 세어 준 만큼이다.
 * due 는 고른 계약을 다 끝내면 앞으로 더 셀 점수.
 */
export function gainOf(list: Money[], had: Soft, add: Soft, floor = 0, ahead = 0): { gain: number; ahead: number; due: (picked: Money[]) => number } {
  const was = worth(list.map((u) => u.before), had) + ahead;
  const all = { pitch: had.pitch + add.pitch, work: had.work + add.work };
  const now = worth(list.map((u) => u.now), all);
  const gain = Math.max(0, now - was, floor);
  const left = was + gain - now;
  const due = (picked: Money[]) => Math.max(0, worth(list.map((u) => (picked.includes(u) ? { ...u.now, full: u.now.most } : u.now)), all) - was - gain);
  return { gain, ahead: left > 1e-9 ? left : 0, due };
}
