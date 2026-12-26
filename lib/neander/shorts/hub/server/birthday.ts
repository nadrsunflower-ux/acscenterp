import { dateKST } from "../gl/dates";
import type { BirthdayEvent } from "../work";

// AI STUDIO 홈 — 생일이벤트 업무 관리(worktoolbd)의 일정 읽기 (예전 독립 사이트 neander-ai-studio 의 src/server/birthday.ts)
// 그 사이트의 Firestore 는 로그인 없이 읽힌다. 그쪽 저장소를 잠그면 여기서 읽는 방법도 같이 바꿔야 한다.

/** 생일이벤트 사이트(worktoolbd)가 쓰는 저장소. 읽기만 한다. */
const DOCS = process.env.NEANDER_HUB_BIRTHDAY_DOCS ?? "https://firestore.googleapis.com/v1/projects/bdworktool/databases/(default)/documents/eventTasks";

type Value = { stringValue?: string; integerValue?: string; doubleValue?: number; booleanValue?: boolean; timestampValue?: string };
export interface Doc {
  name: string;
  fields?: Record<string, Value>;
}

export function toEvent(doc: Doc): BirthdayEvent {
  const f = doc.fields ?? {};
  const day = (k: string) => (f[k]?.timestampValue ? dateKST(f[k].timestampValue) : null);
  const num = (k: string) => f[k]?.integerValue ?? f[k]?.doubleValue;
  const month = num("roundMonth");
  const session = num("roundSession");
  return {
    id: doc.name.slice(doc.name.lastIndexOf("/") + 1),
    title: (f.title?.stringValue ?? "").trim() || "제목 없음",
    round: month != null && session != null ? `${month}-${session}` : "",
    location: f.location?.stringValue ?? "",
    start: day("startDate"),
    end: day("endDate"),
    planning: day("planningDeadline"),
    design: day("designDeadline"),
    upload: day("uploadDate"),
    notes: f.notes?.stringValue ?? "",
    completed: f.completed?.booleanValue ?? f.hasOrganizer?.booleanValue ?? false,
  };
}

export async function readBirthday(): Promise<BirthdayEvent[]> {
  const list: BirthdayEvent[] = [];
  let page = "";
  do {
    const res = await fetch(`${DOCS}?pageSize=300${page && `&pageToken=${encodeURIComponent(page)}`}`, { cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`eventTasks ${res.status}`);
    const body = (await res.json()) as { documents?: Doc[]; nextPageToken?: string };
    list.push(...(body.documents ?? []).map(toEvent));
    page = body.nextPageToken ?? "";
  } while (page);
  return list;
}
