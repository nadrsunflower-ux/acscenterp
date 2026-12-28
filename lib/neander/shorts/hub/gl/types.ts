// GL AI STUDIO 업체 관리 사이트(gl-studio-admin · 원본 alstudio/gl-studio-web/src/lib/types.ts)의 사본 — AI STUDIO 홈이
// 그쪽 /api/state 를 같은 규칙으로 읽으려고 그대로 가져왔다. 그쪽 계산 · 자료 모양이 바뀌면 여기도 같이 맞춘다.

export type ISODate = string; // "2026-12-09" (한국 날짜)
export type Month = string; // "2026-12"

/**
 * channel  : 우리가 채널에 직접 올리고 성과와 월간 보고서까지 관리 (뷰클린)
 * delivery : 영상을 만들어 넘기고 업로드는 업체가 직접 (바비온)
 */
export type ClientKind = "channel" | "delivery";
export type PostType = "reel" | "carousel" | "etc";
/** 업로드 상태: 예정 → 제작완료 → 업로드완료 */
export type PostStatus = "planned" | "made" | "uploaded";
/** plan = 기획 전달(한 달 치를 한 번에). draft · approve 는 예전 기록(초본 전달 · 업체 업로드)을 읽으려고 남겨 둠 */
export type EventType = "plan" | "draft" | "request" | "revision" | "approve" | "etc";
export type Role = "admin" | "member";

/** 누가 언제 */
export interface Stamp {
  at: string; // ISO 시각
  by: string; // 팀원 이름
}

export interface Client {
  id: string;
  name: string;
  nameEn: string;
  kind: ClientKind;
  contract: string; // 계약 조건 <기본>
  quota: number; // 월 기준 편수
  note: string; // 특이 사항
  color: string; // 폴더 색 (hex)
  startDate: ISODate; // 관리 시작일
  reportDay: number | null; // 매월 보고서 송부일
  monthStart?: number; // 한 달이 시작하는 날. 없으면 10일 (제이진옴므는 30일)
  archived?: boolean;
}

export interface Post {
  id: string;
  clientId: string;
  date: ISODate;
  type: PostType;
  status?: PostStatus; // 없으면 예정. 게시물 링크가 있으면 늘 업로드완료 (derive 의 statusOf)
  title: string; // 릴스는 "시리즈 N화"로 저장(화면 어디서나 그대로 쓰도록)
  sub?: string;
  series?: string; // 릴스 시리즈 제목
  ep?: number; // 회차 (N화)
  total?: number; // 몇 부작 — 같은 시리즈의 게시물이 모두 같은 값을 가짐
  url?: string;
  cover?: string;
  assignee?: string;
  asset?: string; // 올릴 파일 링크
  caption?: string; // 게시글 본문
  memo?: string;
  igId?: string; // 인스타그램 미디어 ID (자동 기록 때 채워짐)
  created: Stamp;
  updated?: Stamp;
}

/** 하루에 한 줄. 모르는 값은 null. */
export interface Snap {
  d: ISODate;
  views: number | null;
  likes: number | null;
  shares: number | null;
  src: "auto" | "manual" | "report";
}

export interface Video {
  id: string;
  clientId: string;
  title: string;
  month: Month; // 몇 월분 영상인지 (한 달 = 10일 ~ 다음 달 9일)
  upload?: ISODate; // 업체가 올릴 날 (화 · 목)
  uploaded?: { date: ISODate; by: string }; // 올라간 것을 보고 체크한 날 · 사람
  memo?: string;
  created: Stamp;
  updated?: Stamp;
}

export interface WorkEvent {
  id: string;
  clientId: string;
  date: ISODate;
  type: EventType;
  videoId?: string;
  series?: string; // 영상 한 편이 아니라 시리즈에 적은 기록
  text?: string;
  link?: string;
  created: Stamp;
  updated?: Stamp;
}

export interface ReportFile {
  id: string;
  path: string;
  name: string;
  size: number;
  type: string;
  uploaded: Stamp;
}

export interface Report {
  clientId: string;
  due: ISODate; // 송부일
  from: ISODate;
  to: ISODate;
  files: ReportFile[];
  sent?: { date: ISODate; by: string };
}

export interface FoundPost {
  igId: string;
  url: string;
  type: PostType;
  date: ISODate;
  title: string;
}

export interface LogEntry extends Stamp {
  clientId?: string;
  text: string;
}

/* ── 화면으로 내려가는 모양 (비밀 값 제외) ───────────────────── */

export interface PostView extends Post {
  latest?: Snap;
  prev?: Snap;
}

export interface IgView {
  username: string;
  connected: Stamp;
  /** reconnect = 토큰을 새로 받아야 다시 기록됨. ok 인데 error 가 있으면 일부 게시물만 실패 */
  lastRun?: { at: string; ok: boolean; count: number; error?: string; reconnect?: boolean };
  expires: string;
  found: FoundPost[];
}

export interface MemberView {
  id: string;
  name: string;
  role: Role;
}

export interface InviteView {
  id: string;
  role: Role;
  forName?: string; // 비밀번호 재설정이면 그 사람 이름
  created: Stamp;
  expires: string;
}

export interface State {
  rev: number;
  today: ISODate;
  me: MemberView;
  clients: Client[];
  posts: PostView[];
  videos: Video[];
  events: WorkEvent[];
  reports: Report[];
  ig: Record<string, IgView>;
  members: MemberView[];
  invites: InviteView[];
  log: LogEntry[];
}
