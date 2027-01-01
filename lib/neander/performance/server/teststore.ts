// ============================================================
//  시험에 쓰는 가짜 저장소 — Firestore 가운데 성과 관리가 쓰는 만큼만 흉내 낸다 (시험에서만 쓴다)
// ------------------------------------------------------------
//  너그러우면 진짜에서만 나는 오류를 놓치므로, 까다로운 것까지 똑같이 군다.
//    · 트랜잭션은 다 읽고 나서 쓴다. 쓴 것은 끝나야 보이고, 하나라도 못 쓰면 모두 없던 일이다
//    · undefined 와 목록 안의 목록은 받지 않는다
//    · 없는 문서는 고치지 못하고, 있는 문서는 새로 만들지 못한다
// ============================================================
import type { Firestore } from "firebase-admin/firestore";

export type Row = Record<string, unknown>;
/** 모음 이름 → 문서 번호 → 내용 */
export type Data = Record<string, Record<string, Row>>;

const isMap = (v: unknown): v is Row => !!v && typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype;
/** 장부가 내는 오류에는 번호가 붙는다 */
const fault = (code: number, message: string) => Object.assign(new Error(message), { code });
/** 저장할 수 있는 값인가 — 아니면 진짜처럼 그 자리에서 멈춘다 */
function check(v: unknown, where: string, inList = false): void {
  if (v === undefined) throw new Error(`Cannot use "undefined" as a Firestore value (${where})`);
  if (Array.isArray(v)) {
    if (inList) throw new Error(`Nested arrays are not supported (${where})`);
    v.forEach((x, i) => check(x, `${where}[${i}]`, true));
  } else if (isMap(v)) Object.entries(v).forEach(([k, x]) => check(x, where ? `${where}.${k}` : k));
}
/** 칸 하나 — 값 대신 할 일(지우기 · 더하기)이 올 수 있고, merge 면 안쪽 칸끼리 합친다 */
function put(at: Row, key: string, v: unknown, merge: boolean): void {
  const { methodName, operand, elements = [] } = (v ?? {}) as { methodName?: string; operand?: number; elements?: unknown[] };
  const had = at[key];
  const list = Array.isArray(had) ? had : [];
  if (methodName === "FieldValue.delete") delete at[key];
  else if (methodName === "FieldValue.increment") at[key] = Number(had ?? 0) + operand!;
  else if (methodName === "FieldValue.arrayUnion") at[key] = [...list, ...elements.filter((x) => !list.includes(x))];
  else if (methodName === "FieldValue.arrayRemove") at[key] = list.filter((x) => !elements.includes(x));
  else if (merge && isMap(v) && Object.keys(v).length) {
    const inner: Row = isMap(had) ? had : {};
    at[key] = inner;
    Object.entries(v).forEach(([k, x]) => put(inner, k, x, true));
  } else at[key] = structuredClone(v);
}
const inside = (d: Row, field: string) => field.split(".").reduce<unknown>((o, k) => (isMap(o) ? o[k] : undefined), d);
const TEST: Record<string, (x: unknown, v: unknown) => boolean> = {
  "==": (x, v) => x === v,
  in: (x, v) => (v as unknown[]).includes(x),
  "array-contains": (x, v) => Array.isArray(x) && x.includes(v),
  ">=": (x, v) => typeof x === typeof v && (x as string) >= (v as string),
  "<": (x, v) => typeof x === typeof v && (x as string) < (v as string),
};

type Write = { how: "set" | "update" | "create" | "delete"; c: string; id: string; v?: Row; merge?: boolean };
export function storeOf(data: Data): Firestore {
  let made = 0;
  function apply({ how, c, id, v = {}, merge }: Write) {
    const rows = (data[c] ??= {});
    if (how === "delete") return void delete rows[id];
    if (how === "create" && rows[id]) throw fault(6, `ALREADY_EXISTS: ${c}/${id}`);
    if (how === "update" && !rows[id]) throw fault(5, `NOT_FOUND: ${c}/${id}`);
    const doc: Row = how === "update" || merge ? { ...rows[id] } : {};
    for (const [k, x] of Object.entries(v)) {
      const steps = how === "update" ? k.split(".") : [k];
      let at = doc;
      for (const s of steps.slice(0, -1)) at = at[s] = isMap(at[s]) ? { ...at[s] } : {};
      put(at, steps[steps.length - 1], x, !!merge);
    }
    rows[id] = doc;
  }
  const snap = (c: string, id: string) => {
    const d = data[c]?.[id] && structuredClone(data[c][id]);
    return { id, ref: ref(c, id), exists: !!d, data: () => d, updateTime: { toMillis: () => Date.now() } };
  };
  const ref = (c: string, id: string) => {
    const write = (w: Omit<Write, "c" | "id">) => { check(w.v ?? {}, ""); return { ...w, c, id }; };
    const set = (v: Row, o: { merge?: boolean } = {}) => {
      // 흉내 내지 못하는 것을 다르게 흉내 내지 않는다
      if (Object.keys(o).some((k) => k !== "merge")) throw new Error(`이 가짜 저장소는 ${Object.keys(o).join()} 을 모릅니다`);
      return write({ how: "set", v, merge: o.merge });
    };
    const create = (v: Row) => write({ how: "create", v });
    const update = (v: Row) => write({ how: "update", v });
    return {
      id, path: `${c}/${id}`, plan: { set, create, update, delete: () => write({ how: "delete" }) },
      get: async () => snap(c, id),
      set: async (v: Row, o?: { merge?: boolean }) => apply(set(v, o)), create: async (v: Row) => apply(create(v)), update: async (v: Row) => apply(update(v)), delete: async () => apply(write({ how: "delete" })),
    };
  };
  type Ref = ReturnType<typeof ref>;
  const find = (c: string, tests: ((d: Row) => boolean)[] = [], order?: [string, "asc" | "desc"], max = Infinity) => ({
    where: (k: string, op: string, v: unknown) => find(c, [...tests, (d) => inside(d, k) !== undefined && TEST[op](inside(d, k), v)], order, max),
    orderBy: (k: string, way: "asc" | "desc" = "asc") => find(c, tests, [k, way], max),
    limit: (n: number) => find(c, tests, order, n),
    async get() {
      const ids = Object.keys(data[c] ?? {}).sort().filter((id) => tests.every((t) => t(data[c][id])));
      if (order) ids.sort((a, b) => Number(inside(data[c][a], order[0])) - Number(inside(data[c][b], order[0])) || 0);
      if (order?.[1] === "desc") ids.reverse();
      const docs = ids.slice(0, max).map((id) => snap(c, id));
      return { docs, size: docs.length, empty: !docs.length };
    },
  });
  /** 진짜는 같은 문서를 만진 트랜잭션끼리 줄을 세운다 — 여기서는 모두 세운다 */
  let last: Promise<unknown> = Promise.resolve();
  const transact = async <T>(fn: (tx: object) => Promise<T>) => {
    const writes: Write[] = [];
    const reading = () => { if (writes.length) throw new Error("Firestore transactions require all reads to be executed before all writes."); };
    const tx = {
      get: async (x: { get(): Promise<unknown> }) => { reading(); return x.get(); },
      getAll: async (...rows: Ref[]) => { reading(); return Promise.all(rows.map((r) => r.get())); },
      set: (r: Ref, v: Row, o?: { merge?: boolean }) => void writes.push(r.plan.set(v, o)),
      create: (r: Ref, v: Row) => void writes.push(r.plan.create(v)),
      update: (r: Ref, v: Row) => void writes.push(r.plan.update(v)),
      delete: (r: Ref) => void writes.push(r.plan.delete()),
    };
    const out = await fn(tx);
    const back = structuredClone(data);
    try {
      writes.forEach(apply);
    } catch (e) {
      Object.keys(data).forEach((c) => delete data[c]);
      Object.assign(data, back);
      throw e;
    }
    return out;
  };
  return {
    collection: (c: string) => ({ doc: (id = `new${String(++made).padStart(4, "0")}`) => ref(c, id), ...find(c) }),
    getAll: async (...rows: Ref[]) => Promise.all(rows.map((r) => r.get())),
    runTransaction: <T>(fn: (tx: object) => Promise<T>) => {
      const mine = last.then(() => transact(fn));
      last = mine.catch(() => undefined);
      return mine;
    },
  } as unknown as Firestore;
}
