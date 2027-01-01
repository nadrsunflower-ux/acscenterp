import "server-only";

// ============================================================
//  클로드 코드가 보는 자리 — 성과 · 달 · 사람 · 계약을 이름으로 찾아 준다
// ------------------------------------------------------------
//  클로드 코드는 문서 번호를 모른다. 성과는 「성과 12」 의 번호로, 사람은 이름으로, 계약은 장부의 코드로 가리킨다.
//  어느 달의 성과인지는 사람에게 묻지 않고 일한 날짜로 정한다. 1월에 적어도 12월에 한 일은 12월로 간다.
// ============================================================
import type { Firestore } from "firebase-admin/firestore";
import { NEANDER_COL } from "@/lib/neander/collections";
import { fitJosa } from "../../blind";
import { contentMonth, itemAt, itemsAt, sinceOf } from "../../content";
import { isYmd, nextMonth, type MonthDoc, type PerfItem, type PerfLink } from "../../model";
import { kstToday, monthOnly } from "../input";
import { matchExec } from "../record";
import { homeOf, monthsFrom } from "../service";
import { emptyMonth, readAll, type Gate } from "../store";

export interface World {
  db: Firestore;
  gate: Gate;
  /** 화면 주소의 앞부분 */
  site: string;
  today: string;
  items: PerfItem[];
  links: PerfLink[];
  months: MonthDoc[];
  /** 아직 확정하지 않은 달 — 새것부터 */
  open: string[];
  /** 달을 말하지 않았을 때 보는 달 */
  home: string;
}
export async function worldOf(db: Firestore, gate: Gate, site: string): Promise<World> {
  const [{ items, links, months }, home] = await Promise.all([readAll(db), homeOf(db, gate)]);
  const today = kstToday();
  const closed = months.filter((m) => m.status === "closed").map((m) => m.month).sort().pop() ?? "";
  return { db, gate, site, today, items, links, months, home, open: monthsFrom(gate.settings.startMonth, today).filter((m) => m > closed) };
}
export type Days = Pick<World, "today" | "months" | "open"> & { gate: { settings: Pick<Gate["settings"], "startMonth"> } };
const docOf = (w: Pick<World, "months">, m: string) => w.months.find((d) => d.month === m) ?? emptyMonth(m);

/** 달력에 있는 날짜인가 */
const isDay = (v: unknown): v is string => isYmd(v) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
/** 그날까지 한 일은 어느 달의 성과인가. 말일 전에 확정한 달이면, 확정한 다음 날부터는 다음 달에 든다 */
export function monthFor(w: Days, day: unknown, what: string): string {
  const now = monthOnly(w.today.slice(0, 7));
  if (!isDay(day)) throw new Error(`${what}을 2026-12-31처럼 적어 주세요.`);
  if (day > w.today) throw new Error(`${what}이 ${day}로 적혀 있는데 아직 오지 않은 날입니다. 마지막으로 일한 날을 적고, 아직 하는 중이면 오늘(${w.today})을 적어 주세요. 계획은 성과가 아닙니다.`);
  const m = day.slice(0, 7);
  const { startMonth } = w.gate.settings;
  if (m < startMonth) throw new Error(`성과는 ${Number(startMonth.slice(0, 4))}년 ${monthOnly(startMonth)}에 한 일부터 셉니다. ${day}에 끝난 일은 올리지 않습니다.`);
  if (w.open.includes(m)) return m;
  const next = nextMonth(m);
  if (w.open.includes(next) && day >= sinceOf(next, docOf(w, m))) return next;
  throw new Error(`${monthOnly(m)}은 네 사람이 이미 확정해서 ${day}에 한 일을 더 올릴 수 없습니다. ${now}에 이어서 한 것이 있으면 그것만 ${now} 날짜로 적어 주세요.`);
}
/** 도구에 적어 보낸 달 */
export function monthIn(w: World, asked: unknown): string {
  if (asked === undefined || asked === null || asked === "") return w.home;
  const all = monthsFrom(w.gate.settings.startMonth, w.today);
  const m = String(asked);
  if (!all.includes(m)) throw new Error(`볼 수 있는 달은 ${all.join(", ")}입니다.`);
  return m;
}

/** 「성과 12」 — 그 달에 본 모습으로. 뺀 것은 까닭을 말한다 */
export function findItem(w: Pick<World, "items">, no: unknown): PerfItem {
  const i = w.items.find((x) => x.no === Number(no));
  if (!i) throw new Error(`성과 ${String(no)}번이 없습니다. performance_list 로 번호를 확인해 주세요.`);
  if (i.void) throw new Error(`성과 ${i.no} 「${i.title}」${fitJosa(i.title, "은")} 뺀 성과입니다. 까닭: ${i.void.reason}`);
  return i;
}
/** 적힌 내용의 달 — 달을 말하지 않으면 그 성과에 가장 나중에 적은 달 */
export const itemIn = (i: PerfItem, month?: string) => itemAt(i, month ?? contentMonth(i));
/** 그 달에 있던 성과 — 뺀 것은 없다 */
export const itemsIn = (w: Pick<World, "items">, month: string) => itemsAt(w.items, month).filter((i) => !i.void);

const ME = /^(나|저|본인|내가|제가)$/;
/** 이름 → 임원. 직원이나 외주의 이름이면 어디에 적는지 함께 말한다 */
export function personOf({ gate }: Pick<World, "gate">, name: unknown): string {
  const n = String(name ?? "").trim();
  if (ME.test(n)) return gate.me.id;
  const id = matchExec(n, gate.execs) ?? gate.execs.find((e) => gate.settings.aliases?.[e.id]?.includes(n))?.id;
  if (!id) throw new Error(`「${n}」${fitJosa(n, "은")} 임원 네 사람(${gate.execs.map((e) => e.name).join(" · ")})에 없습니다. 직원 · 외주 · 협력사가 한 몫은 other 에 적어 주세요.`);
  return id;
}
export const nameOf = ({ gate }: Pick<World, "gate">, id: string) => gate.execs.find((e) => e.id === id)?.name ?? "?";

/** 장부의 계약 — 코드(PJ-2612-07)로 찾는다 */
export async function dealOf(w: Pick<World, "db">, code: string): Promise<{ id: string; code: string; name: string }> {
  const told = code.trim();
  const hit = (await w.db.collection(NEANDER_COL.finProjects).where("code", "in", [...new Set([told, told.toUpperCase()])]).limit(1).get()).docs[0];
  if (!hit) throw new Error(`장부에 「${told}」 계약이 없습니다. performance_contracts 로 코드를 찾아 주세요.`);
  return { id: hit.id, code: String(hit.data().code), name: String(hit.data().name ?? "") };
}
/** 묶인 계약의 코드 */
export async function codesOf(w: Pick<World, "db">, ids: string[]): Promise<Map<string, string>> {
  const all = [...new Set(ids.filter(Boolean))];
  if (!all.length) return new Map();
  const rows = await w.db.getAll(...all.map((id) => w.db.collection(NEANDER_COL.finProjects).doc(id)));
  return new Map(rows.filter((d) => d.exists).map((d) => [d.id, String(d.data()!.code ?? d.id)]));
}
