// ============================================================
//  이어진 일 — 결과 하나에 그 결과를 도운 일을 모아 한 묶음으로 (순수 함수)
// ------------------------------------------------------------
//  연결 하나는 꼭 한 묶음에 한 번만 나온다. 심사가 도움을 크게 본 것이 위, 아직 확인하지 못한 것이 아래다.
// ============================================================
import { isTogether, verdictAt, type Settlement } from "./engine";
import type { PerfItem, PerfLink } from "./model";

export interface Help {
  link: PerfLink;
  /** 심사가 본 도움의 세기 — 결과가 아직 심사 전이면 없다 */
  k?: number;
  /** 결과에서 이 일로 옮긴 점수 */
  moved: number;
  /** 결과와 이미 한 덩어리로 재서 따로 옮기지 않은 것 */
  together: boolean;
}
export interface Linked {
  key: string;
  /** 결과가 난 성과. 없으면 아직 결과 전이고 text 에 기다리는 결과를 적는다 */
  to?: string;
  text?: string;
  helps: Help[];
  moved: number;
  /** 도왔다고 심사가 본 것이 하나라도 있다 */
  sure: boolean;
}

export function linkedGroups(links: PerfLink[], s: Settlement, items: PerfItem[]): Linked[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const moved = new Map<string, number>();
  s.flows.forEach((f) => moved.set(f.link, (moved.get(f.link) ?? 0) + f.points));
  const at = new Map<string, Linked>();
  for (const link of links) {
    const key = link.to ?? `wait:${link.toText ?? ""}`;
    const g = at.get(key) ?? { key, ...(link.to ? { to: link.to } : { text: link.toText ?? "" }), helps: [], moved: 0, sure: false };
    const item = link.to ? byId.get(link.to) : undefined;
    const help: Help = { link, k: item && verdictAt(item, s.month)?.links[link.id], moved: moved.get(link.id) ?? 0, together: !!link.to && isTogether(s.items, link.from, link.to) };
    g.helps.push(help);
    g.moved += help.moved;
    g.sure ||= !!help.k || help.together;
    at.set(key, g);
  }
  const points = (g: Linked) => (g.to ? s.items[g.to]?.points ?? 0 : 0);
  at.forEach((g) => g.helps.sort((a, b) => b.moved - a.moved || (b.k ?? 0) - (a.k ?? 0) || Number(b.together) - Number(a.together) || a.link.createdAt - b.link.createdAt || a.link.id.localeCompare(b.link.id)));
  return [...at.values()].sort((a, b) => Number(!!b.to) - Number(!!a.to) || b.moved - a.moved || Number(b.sure) - Number(a.sure) || points(b) - points(a) || b.helps.length - a.helps.length || a.key.localeCompare(b.key));
}

/** 모두 같은 사람(회사)을 거쳐 온 묶음이면 그 이름 — 화살표 가운데에 한 번만 세운다 */
export const sameVia = (g: Linked): string | undefined => {
  const via = g.helps[0]?.link.via;
  return via && g.helps.length > 1 && g.helps.every((h) => h.link.via === via) ? via : undefined;
};
