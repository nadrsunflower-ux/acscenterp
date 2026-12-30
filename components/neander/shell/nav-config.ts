// ============================================================
//  탐색 구성 — 전역 ERP 메뉴 · 재무 워크스페이스 메뉴 · 경로 설명
// ------------------------------------------------------------
//  사이드바(데스크톱·드로어)와 상단 브레드크럼이 같은 표를 본다.
//  재무·매출 아래에서는 사이드바 내용이 그 워크스페이스 그룹으로 바뀌고
//  "전체 ERP" 로 돌아가는 길이 붙는다 (승인 목업 기준).
//
//  워크스페이스가 둘이 되면서 분기를 WORKSPACES 표 하나로 모았다 —
//  Sidebar 가 if (finance) 로 갈라지면 세 번째가 생길 때 또 갈라진다.
// ============================================================
import type { LucideIcon } from "lucide-react";
import {
  Building2,
  CircleDollarSign,
  CircleUserRound,
  FileSignature,
  ArrowLeftRight,
  Bot,
  Boxes,
  CalendarCheck,
  CalendarPlus,
  Clapperboard,
  Briefcase,
  CalendarDays,
  ChartColumn,
  ChartNoAxesColumn,
  CreditCard,
  Cpu,
  Database,
  Download,
  FileText,
  FolderOpen,
  HandCoins,
  Inbox,
  Landmark,
  LayoutDashboard,
  Link2,
  Mail,
  Megaphone,
  ListChecks,
  MessageCircle,
  Package,
  Newspaper,
  PenLine,
  Plug,
  Radar,
  RefreshCw,
  Rocket,
  Scale,
  ScrollText,
  Send,
  Sparkles,
  Server,
  Telescope,
  TrendingUp,
  Users,
  Wallet,
  Banknote,
  FolderKanban,
  Receipt,
  WalletCards,
} from "lucide-react";

/** 사이드바 배지 키 — 값은 ShellContext.badges 에서 온다 */
export type BadgeKey = "requests" | "messenger" | "mail" | "finance-review" | "sales-review" | "shorts-attention";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** 정확히 일치할 때만 활성 (섹션 홈) */
  exact?: boolean;
  badge?: BadgeKey;
}

export interface NavGroup {
  label?: string;
  items: NavItem[];
}

export const GLOBAL_NAV: NavGroup[] = [
  {
    label: "업무",
    items: [
      { href: "/neander", label: "대시보드", icon: LayoutDashboard, exact: true },
      { href: "/neander/tasks", label: "일일업무", icon: ListChecks },
      { href: "/neander/requests", label: "업무요청", icon: Send, badge: "requests" },
      { href: "/neander/schedule", label: "스케줄", icon: CalendarDays },
      // 프로젝트 워크스페이스 — 행사 · 납품 건의 일정 · 장비 · 남은 일 · 메모를 팀원 모두가 본다.
      // 금액 · 손익은 재무 › 프로젝트 손익(재무 권한)에만 있다 (lib/neander/projects/view.ts)
      { href: "/neander/projects", label: "프로젝트", icon: FolderOpen },
      { href: "/neander/clients", label: "발주처", icon: Building2 },
    ],
  },
  {
    label: "협업",
    items: [
      { href: "/neander/dev", label: "개발", icon: Rocket },
      { href: "/neander/messenger", label: "메신저", icon: MessageCircle, badge: "messenger" },
      { href: "/neander/mail", label: "메일", icon: Mail, badge: "mail" },
      { href: "/neander/meetings", label: "회의록", icon: FileText },
      { href: "/neander/shortcuts", label: "바로가기", icon: Link2 },
    ],
  },
  {
    label: "경영",
    items: [
      { href: "/neander/sales", label: "매출", icon: TrendingUp },
      { href: "/neander/finance", label: "재무", icon: Wallet },
    ],
  },
  {
    label: "콘텐츠",
    items: [{ href: "/neander/shorts", label: "AI STUDIO", icon: Clapperboard, badge: "shorts-attention" }],
  },
  {
    label: "조직",
    items: [{ href: "/neander/members", label: "팀원", icon: Users }],
  },
];

/**
 * 재무 메뉴도 매출처럼 **한 달을 닫는 순서**로 읽힌다.
 *
 *   데이터    : 엑셀 임포트 → 검토 대기함 → 월 마감        (이 달에 하는 일)
 *   재무      : 대시보드 · 거래 원장 · 카드 기록            (그래서 나온 결과)
 *   사업 관리 : 프로젝트 손익 · 지원금 · 돌려줄 돈 · 가수금 · API 비용  (건마다 챙기는 돈)
 *   분석 및 관리 : 리포트 · 급여 · 세무 서류                 (장부를 맞춰 보는 것)
 *
 * 사업 관리는 원장을 건별로 묶어 보는 화면들이다 — 받을 돈 · 쓴 돈 · 돌려줄 돈을
 * 계약 · 지원사업 단위로 쫓는다. 매일 들여다보는 화면이라 재무 바로 아래에 둔다.
 */
export const FINANCE_NAV: NavGroup[] = [
  {
    label: "재무",
    items: [
      { href: "/neander/finance", label: "대시보드", icon: ChartNoAxesColumn, exact: true },
      // 은행 입출금 문자로 받은 통장별 잔액 · 거래 (잠정 — 장부와 별도)
      { href: "/neander/finance/daily", label: "자금 일보", icon: Banknote },
      { href: "/neander/finance/ledger", label: "거래 원장", icon: ScrollText },
      { href: "/neander/finance/card", label: "카드 기록", icon: CreditCard },
    ],
  },
  {
    label: "사업 관리",
    items: [
      // 프로젝트별 금액 · 입금 · 지출 · 손익 — 일정 · 장비 · 메모는 프로젝트 워크스페이스(/neander/projects)
      { href: "/neander/finance/projects", label: "프로젝트 손익", icon: FolderOpen },
      { href: "/neander/finance/grants", label: "지원금", icon: Landmark },
      { href: "/neander/finance/paybacks", label: "돌려줄 돈", icon: HandCoins },
      { href: "/neander/finance/suspense", label: "가수금", icon: ArrowLeftRight },
      // 국세 · 지방세 전자고지로 받은 고지서 — 납기는 노션 「돈 나가는 날」 로 알린다
      { href: "/neander/finance/tax", label: "세금 고지서", icon: Receipt },
      // 지급일에 보낼 사람 · 금액 · 계좌 — 장부에 출금이 들어오면 줄마다 「보냄」
      { href: "/neander/finance/payroll", label: "급여 지급", icon: WalletCards },
      // 오픈라우터 키마다 쓴 돈을 어느 프로젝트에 썼는지 — 프로젝트 원가로 보낼 수 있다
      { href: "/neander/finance/api-costs", label: "API 비용", icon: Cpu },
    ],
  },
  {
    label: "분석 및 관리",
    items: [
      { href: "/neander/finance/reports", label: "리포트", icon: ChartColumn },
      // 세무사가 보낸 급여대장 · 명세서 · 신고서 — 장부를 만드는 데이터가 아니라 맞춰 보는 서류라 여기
      { href: "/neander/finance/tax-docs", label: "급여 · 세무 서류", icon: FileText },
    ],
  },
  {
    label: "데이터",
    items: [
      { href: "/neander/finance/import", label: "엑셀 임포트", icon: Download },
      { href: "/neander/finance/review", label: "검토 대기함", icon: Inbox, badge: "finance-review" },
      { href: "/neander/finance/auto", label: "자동 처리", icon: Bot },
      { href: "/neander/finance/close", label: "월 마감", icon: CalendarCheck },
      { href: "/neander/finance/master", label: "마스터", icon: Database },
    ],
  },
];

/**
 * 매출 메뉴는 **한 달을 닫는 순서**로 읽힌다.
 *
 *   데이터 : 매출 적재 → 이벤트 입력 → 검토 대기함   (이 달에 하는 일)
 *   매출   : AC'SCENT 대시보드 · SMOAT 대시보드            (그래서 나온 결과)
 *
 * 검토 대기함이 위쪽 「매출」에 있을 때는 적재·이벤트와 떨어져 있어서,
 * 매달 하는 세 단계가 메뉴에서 이어지지 않았다. 재무와 자리가 달라지지만
 * 재무의 검토는 상시로 쌓이고 매출의 검토는 적재 직후에만 생긴다.
 */
export const SALES_NAV: NavGroup[] = [
  {
    label: "매출",
    items: [
      { href: "/neander/sales", label: "AC'SCENT 대시보드", icon: ChartNoAxesColumn, exact: true },
      // SMOAT 은 향수 매장과 성격이 달라 매장 축에 끼우지 않았다. 같은
      // 워크스페이스 안의 **다른 사업**이라 메뉴에서도 옆자리에 둔다
      // (lib/neander/smoat/types.ts 주석).
      { href: "/neander/sales/smoat", label: "SMOAT 대시보드", icon: Server },
    ],
  },
  {
    label: "분석 및 관리",
    items: [
      { href: "/neander/sales/reports", label: "리포트", icon: ChartColumn },
      { href: "/neander/sales/products", label: "상품 수익성", icon: Boxes },
      { href: "/neander/sales/catalog", label: "상품 관리", icon: Package },
      { href: "/neander/sales/reconcile", label: "장부 대사", icon: Scale },
    ],
  },
  {
    label: "데이터",
    items: [
      { href: "/neander/sales/import", label: "매출 적재", icon: Download },
      { href: "/neander/sales/sync", label: "자동 동기화", icon: RefreshCw },
      { href: "/neander/sales/event-entry", label: "이벤트 입력", icon: CalendarPlus },
      { href: "/neander/sales/review", label: "검토 대기함", icon: Inbox, badge: "sales-review" },
      { href: "/neander/sales/master", label: "마스터", icon: Database },
    ],
  },
];

/**
 * AI STUDIO 메뉴는 **영상 한 편이 만들어지는 순서**로 읽힌다.
 * (주소 · 코드 이름은 처음 이름인 shorts 그대로 — 화면에 보이는 이름만 AI STUDIO · 영상)
 *
 *   기획      : 소재 발굴 → 성공 공식          (무엇을 · 어떤 구성으로)
 *   제작      : 영상 · 고객사                  (영상 한 편 = 소스 · 쿠팡 확인 · 대본 · 편집 · 게시가 한 화면)
 *   게시·성과 : 게시 현황 · 성과 비교           (올라갔나 · 무엇이 클릭·구매로 이어졌나)
 *   사람별    : 사용자별 현황 · 내 채널·연결    (사람마다 YouTube·Instagram·쿠팡 키를 따로 · 관리자는 몰아보기)
 */
export const SHORTS_NAV: NavGroup[] = [
  {
    label: "AI STUDIO",
    items: [
      { href: "/neander/shorts", label: "대시보드", icon: LayoutDashboard, exact: true },
      // 채널 하나 = 프로젝트 (살림설계사무소 · AI 쿠팡 채널 …) — 위 툴바에서 고르면 아래 메뉴가 그 프로젝트 것으로
      { href: "/neander/shorts/spaces", label: "영상 프로젝트", icon: FolderKanban },
      // 브랜드 대행 업체 — 계약 · 브리프 · 대행 프로젝트 · 재무 계약 · 계약서 · 월 N편 · 승인 · 월간 보고
      { href: "/neander/shorts/clients", label: "업체", icon: Building2 },
      // 업체마다의 계약 조건 · 재무 계약(받을 돈 · 연체) · 계약서를 한 표로 — 고치는 곳은 업체 상세 「재무 · 계약서」
      { href: "/neander/shorts/contracts", label: "계약", icon: FileSignature },
      // 촬영 · 미팅 · 마감 + 게시 예약 · 고객 검토 · 업체 계약 · 받을 돈이 저절로 모이는 달력
      { href: "/neander/shorts/calendar", label: "일정", icon: CalendarDays },
    ],
  },
  {
    label: "기획",
    items: [
      // 매일 아침 AI 브리핑 · 네이버 검색어 추이 · 채널 모니터링 · 트렌드 노트
      { href: "/neander/shorts/market", label: "시장 트렌드", icon: Newspaper },
      { href: "/neander/shorts/trends", label: "소재 발굴", icon: Radar },
      { href: "/neander/shorts/scout", label: "바이럴 형식", icon: Telescope },
      { href: "/neander/shorts/templates", label: "성공 공식", icon: Sparkles },
    ],
  },
  {
    label: "제작",
    items: [
      { href: "/neander/shorts/projects", label: "영상", icon: Clapperboard },
      // 제품 사진 · 정보 + 분석(형식 카드 · 성공 공식 · 레이더)으로 대본을 쓰고 대화로 고친다
      { href: "/neander/shorts/scripts", label: "대본 작성기", icon: PenLine },
    ],
  },
  {
    label: "게시·성과",
    items: [
      { href: "/neander/shorts/publish", label: "게시 현황", icon: Send, badge: "shorts-attention" },
      { href: "/neander/shorts/analytics", label: "성과 비교", icon: ChartColumn },
    ],
  },
  {
    label: "사람별",
    items: [
      { href: "/neander/shorts/team", label: "사용자별 현황", icon: Users },
      // 같은 계정 관리 화면의 두 구간 — 내 채널(게시 계정 · 프로젝트 귀속) · 연결(키 · 토큰 · 서버 준비)
      { href: "/neander/shorts/accounts", label: "내 채널", icon: CircleUserRound, exact: true },
      { href: "/neander/shorts/accounts/connect", label: "연결", icon: Plug },
      // 오픈라우터 키마다 쓴 돈 — 사람 · 달 · 충전 잔액 · 한도 (관리자만)
      { href: "/neander/shorts/usage", label: "AI 사용료", icon: CircleDollarSign },
    ],
  },
];

/**
 * 워크스페이스 — 전역 ERP 밖으로 나가는 모듈들.
 * 사이드바·브레드크럼·스위처가 모두 이 표 하나를 본다.
 */
export interface Workspace {
  key: string;
  label: string;
  href: string;
  /** 스위처에 쓰는 아이콘 */
  icon: LucideIcon;
  nav: NavGroup[];
  /** href 말고도 이 워크스페이스로 치는 경로 (프로젝트 워크스페이스의 발주처 /neander/clients) */
  also?: string[];
}

/**
 * 프로젝트 워크스페이스 — 팀원 모두. 행사 · 납품 건의 일정 · 장비 · 남은 일 · 메모.
 * 개발 허브의 「개발 프로젝트」 · AI STUDIO 의 「영상 프로젝트」와 다른 것이다.
 */
export const PROJECTS_NAV: NavGroup[] = [
  {
    label: "프로젝트",
    items: [
      { href: "/neander/projects", label: "전체 프로젝트", icon: FolderOpen },
      // 발주처 — 회사(개인 기획자 포함) 한 곳 = 한 기록. 소통 기록 · 정기 연락 · 연락 서식 (lib/neander/clients/model.ts)
      { href: "/neander/clients", label: "발주처", icon: Building2 },
      // 시즌 영업 — 1년치 제안 발송 계획 · 보낼 곳 · 보낸 기록 · 메일 발송 판정 (lib/neander/outreach/model.ts)
      { href: "/neander/outreach", label: "시즌 영업", icon: Megaphone },
      { href: "/neander/client-templates", label: "연락 서식", icon: FileText },
    ],
  },
];

export const WORKSPACES: Workspace[] = [
  { key: "projects", label: "프로젝트", href: "/neander/projects", icon: FolderOpen, nav: PROJECTS_NAV, also: ["/neander/clients", "/neander/client-templates", "/neander/outreach"] },
  { key: "finance", label: "재무", href: "/neander/finance", icon: Wallet, nav: FINANCE_NAV },
  { key: "sales", label: "매출", href: "/neander/sales", icon: TrendingUp, nav: SALES_NAV },
  { key: "shorts", label: "AI STUDIO", href: "/neander/shorts", icon: Clapperboard, nav: SHORTS_NAV },
];

/** 이 경로가 어느 워크스페이스인가 (아니면 undefined) */
export function workspaceOf(pathname: string): Workspace | undefined {
  const under = (base: string) => pathname === base || pathname.startsWith(base + "/");
  return WORKSPACES.find((w) => under(w.href) || (w.also ?? []).some(under));
}

/** 개발 허브 하위 탭 — 브레드크럼용 (탭 자체는 dev/layout 이 그린다) */
const DEV_TABS: { href: string; label: string; exact?: boolean }[] = [
  { href: "/neander/dev", label: "한눈에", exact: true },
  { href: "/neander/dev/board", label: "작업 보드" },
  { href: "/neander/dev/timeline", label: "진행 소식" },
  { href: "/neander/dev/features", label: "개발 프로젝트" },
];

export const isFinancePath = (pathname: string) => pathname.startsWith("/neander/finance");
export const isSalesPath = (pathname: string) => pathname.startsWith("/neander/sales");

export function isActive(item: { href: string; exact?: boolean }, pathname: string): boolean {
  return item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(item.href + "/");
}

/** 현재 경로를 "모듈 / 화면" 으로 — 상단 브레드크럼 (상세 이름은 페이지가 useCrumbTail 로 붙인다) */
export function describePath(pathname: string): {
  module?: { label: string; href: string };
  page: string;
  /** 상세 화면이 이름을 덧붙이면 메뉴 칸이 링크가 된다 (재무 / 프로젝트 / 2026 BL 향수) */
  pageHref?: string;
} {
  const ws = workspaceOf(pathname);
  if (ws) {
    const items = ws.nav.flatMap((g) => g.items);
    const hit = items.filter((i) => isActive(i, pathname)).sort((a, b) => b.href.length - a.href.length)[0];
    return { module: { label: ws.label, href: ws.href }, page: hit?.label ?? ws.label, pageHref: hit?.href ?? ws.href };
  }
  if (pathname.startsWith("/neander/dev")) {
    const hit = DEV_TABS.filter((t) => isActive(t, pathname)).sort((a, b) => b.href.length - a.href.length)[0];
    return { module: { label: "개발", href: "/neander/dev" }, page: hit?.label ?? "개발", pageHref: hit?.href ?? "/neander/dev" };
  }
  const items = GLOBAL_NAV.flatMap((g) => g.items);
  const hit = items.filter((i) => isActive(i, pathname)).sort((a, b) => b.href.length - a.href.length)[0];
  return { page: hit?.label ?? "NEANDER ERP", pageHref: hit?.href };
}
