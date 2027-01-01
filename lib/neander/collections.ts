// ============================================================
//  NEANDER Firestore 컬렉션 이름
// ------------------------------------------------------------
//  firebase.ts 에서 분리해 둔다. 서버 API 라우트(Admin SDK)도 이 이름이
//  필요한데, firebase.ts 를 import 하면 클라이언트 Firebase SDK 전체가
//  서버 번들로 딸려온다. 상수에는 의존성이 없어야 한다.
// ============================================================

/** 성과 관리를 시험할 때만 다른 이름의 모음에 쓴다 (docs/performance.md). 운영에는 넣지 않는다 */
const PERF = process.env.NEANDER_PERF_SPACE || "neander_perf";

/** NEANDER 컬렉션 이름 (neander_ 접두사로 AC'SCENT 데이터와 분리) */
export const NEANDER_COL = {
  members: "neander_members",
  sales: "neander_sales",
  dailyTasks: "neander_daily_tasks",
  workRequests: "neander_work_requests",
  meetings: "neander_meetings",
  /**
   * 회의 첨부 파일 — 회의 id 에 매인다. Storage 버킷이 없어 메일 첨부처럼
   * 768KB 조각(parts/{n})으로 둔다. 보안 규칙에 없어 서버(meetings/server/files.ts)만 접근
   */
  meetingFiles: "neander_meeting_files",
  /**
   * 회의 기록 — 누가 무엇을 했는가 한 줄씩 (meetings/server/log.ts).
   * 회의 문서 안 배열이 아니라 따로 둔다 — 같은 순간에 둘이 손대도 안 덮어쓰게
   */
  meetingLog: "neander_meeting_log",
  /**
   * 회의 녹음 — 회의 id 에 매인다. 아래에 segments/{n}(10분 조각 · 받아쓴 줄)
   * 과 그 아래 parts/{k}(768KB 음성 조각)가 붙는다. 서버(meetings/server/recordings.ts)만 접근
   */
  meetingRecordings: "neander_meeting_recordings",
  shortcuts: "neander_shortcuts",
  schedules: "neander_schedules",
  messages: "neander_messages",
  chatReads: "neander_chat_reads",
  conversations: "neander_conversations",
  /** 이메일 → 팀원 매핑 (보안 규칙의 '허용 팀원' 판정 근거) */
  memberEmails: "neander_member_emails",
  // ---- 개발 협업 허브 (/neander/dev) ----
  /** 기능(에픽) — 비개발자가 보는 상위 묶음 */
  devFeatures: "neander_dev_features",
  /** 개발 작업(칸반 배정 단위) */
  devTasks: "neander_dev_tasks",
  /** 개발 타임라인 활동(수동 업데이트 + 향후 git/claude 자동연동) */
  devActivity: "neander_dev_activity",
  /** 작업/활동에 대한 댓글 */
  devComments: "neander_dev_comments",
  // ---- 재무 (/neander/finance) ----
  /** 통합거래장 — 거래 1건 = 문서 1개 */
  finTransactions: "neander_fin_transactions",
  /** 계정 마스터 (통합_MAP 317 잎 계정) */
  finAccounts: "neander_fin_accounts",
  /** 계좌·카드 마스터 */
  finPaymentMethods: "neander_fin_payment_methods",
  /** 거래처 키워드 → 구독 서비스 자동분류 규칙 */
  finVendorRules: "neander_fin_vendor_rules",
  /**
   * 분류 규칙 — 사람이 정해 둔 「이 거래처(·계좌·금액)는 이 계정·사업구분」.
   * 재무 비서에게 말해서 만들고, 자동분류가 이력보다 먼저 본다 (finance/class-rules.ts)
   */
  finClassRules: "neander_fin_class_rules",
  /** 구독 서비스 마스터 (계정+거래처 키워드 매칭 · 결제수단 정비 계획) */
  finSubscriptions: "neander_fin_subscriptions",
  /** 공통비 배분 규칙 (공용·홍대공용 → 사업부) */
  finAllocations: "neander_fin_allocations",
  /** 월별 예산 (문서 1개 = 한 달, 계정 경로별 금액 맵) */
  finBudgets: "neander_fin_budgets",
  /** 런웨이 가정 (문서 하나 `main` — 평균 기간·줄 켜고 끄기·가정 항목·직접 적은 잔액) */
  finRunway: "neander_fin_runway",
  /** 엑셀 임포트 배치 이력 */
  finImports: "neander_fin_imports",
  /** 월 마감 (문서 1개 = 한 달, 마감 시점 숫자 스냅샷) */
  finCloses: "neander_fin_closes",
  /** 법인카드 사용 메모 — 현장에서 남기고, 나중에 카드 명세서와 대조한다 */
  finCardMemos: "neander_fin_card_memos",
  /** 재무 비서와 나눈 대화 (문서 1개 = 대화 1개, 사용자별) */
  finChats: "neander_fin_chats",
  /** 프로젝트 손익 (문서 1개 = 프로젝트 1개, 체크리스트 줄은 문서 안 배열) */
  finProjects: "neander_fin_projects",
  // ---- 발주처 (/neander/clients · lib/neander/clients) — 서버(Admin SDK)만 접근 ----
  /** 발주처 한 곳 = 문서 1개 — 사명 · 도메인 · 담당자 · 메모 · 손으로 적은 소통 기록 · 정기 연락. 프로젝트는 clientId 로 이 문서를 가리킨다 */
  clients: "neander_clients",
  /** 발주처 소통 기록용 메일 색인 — 모든 메일 계정의 받은 · 보낸 메일 한 통 = 문서 1개 (주소 · 도메인 peers 로 찾는다) */
  clientMail: "neander_client_mail",
  /** 메일 색인이 어디까지 읽었는가 — 메일 계정 하나 = 문서 1개 */
  clientMailCursor: "neander_client_mail_cursor",
  /** 연락 서식 — 제목 · 본문 · 첨부(메일 첨부 조각 저장소에 「client-templates」 주인으로 둔다) */
  clientTemplates: "neander_client_templates",
  /** 발주처 화면 설정 — 「새 발주처 후보」 에서 넘긴 주소 (문서 dismissed) */
  clientMeta: "neander_client_meta",
  // ---- 시즌 영업 (/neander/outreach · lib/neander/outreach) — 서버(Admin SDK)만 접근 ----
  /** 제안 캠페인 한 건 = 문서 1개 (문서 id = 코드 2027-01) */
  outreachCampaigns: "neander_outreach_campaigns",
  /** 아직 거래가 없는 후보 — 답이 오거나 견적이 나가면 발주처로 옮기고 clientId 를 남긴다 */
  outreachTargets: "neander_outreach_targets",
  /** 보낸 기록 — 캠페인 × 받는 곳 × 1차/2차 */
  outreachSends: "neander_outreach_sends",
  /** 광고 수신 동의 · 철회 · 거부 · 거래처 확인 — 쌓기만 한다(고치거나 지우지 않는다) */
  outreachConsents: "neander_outreach_consents",
  /** 수신거부 링크 — 문서 id = 토큰의 sha256 (토큰은 저장하지 않는다). 로그인 없이 그 주소 하나만 처리 */
  outreachLinks: "neander_outreach_links",
  /** 조사 자료 — 종류 · 연도 · 조사일마다 문서 1개 (지난 자료를 덮지 않는다) */
  outreachResearch: "neander_outreach_research",
  /** 시즌 영업 설정(settings) · 준비할 일(check-…) */
  outreachMeta: "neander_outreach_meta",
  // ---- 성과 관리 (/neander/performance · lib/neander/performance) — 서버(Admin SDK)만 접근, 임원 네 사람만 ----
  /** 성과 한 건 = 문서 1개 — 덧붙인 기록 · 이의 · 확인 · 달마다의 심사 결과가 문서 안에 */
  perfItems: `${PERF}_items`,
  /** 이어진 일 — 어느 성과가 어느 성과를 도왔나 */
  perfLinks: `${PERF}_links`,
  /** 달 — 감사 지적 · 네 사람의 동의 · 확정한 숫자 (문서 id = YYYY-MM) */
  perfMonths: `${PERF}_months`,
  /** 심사 기록 — 심사 셋이 낸 답과 이유 원문 (쌓기만 한다) */
  perfJudgements: `${PERF}_judgements`,
  /** 공개 기록 — 앞줄의 지문을 품는 사슬 (문서 id = 순번, 쌓기만 한다. performance/chain.ts) */
  perfLog: `${PERF}_log`,
  /** 심사기에게 줄 물음 — 이름을 가린 글과 받은 답. 답을 읽으면 지운다 (performance/server/desk.ts) */
  perfAsks: `${PERF}_asks`,
  /** 클로드 코드로 올리기 전에 검사해 둔 원고 — 올린 뒤에도 며칠 남겨 이어서 올릴 수 있게 한다 (performance/server/mcp/draft.ts) */
  perfDrafts: `${PERF}_drafts`,
  /** 임원 명단(settings) · 기록 끝(head) · 심사기가 도는 PC(pcs) · 심사 진행과 PC 의 소식(live) */
  perfMeta: `${PERF}_meta`,
  /** 프로젝트 문서 — 견적서·계약서 (문서 1개 = 서류 1개, kind 로 구분, 파일은 Storage 경로, 만든 계약서는 본문 body 를 문서 안에) */
  finDocs: "neander_fin_docs",
  /**
   * 계약서 비서와 나눈 대화 (문서 1개 = 대화 1개, 계약서 문서 id 로 묶인다).
   * 보안 규칙에 없어 서버(api/neander/finance/ai/contract)만 접근한다
   */
  finContractChats: "neander_fin_contract_chats",
  /**
   * 견적서 인감 이미지 (문서 id = supplier.ts 의 SEALS id, data = PNG 바이트).
   * 보안 규칙에 없어 서버(api/neander/finance/seals)만 접근 — 깃·public/ 에 두지 않는다
   */
  finSeals: "neander_fin_seals",
  /**
   * 재무 설정 (문서 id = 설정 이름). `gcal` — 검토 대기함 옆에 보일 구글 캘린더 목록.
   * 보안 규칙에 없어 서버(api/neander/finance/calendar)만 접근한다 (finance/calendar.ts)
   */
  finSettings: "neander_fin_settings",
  /**
   * 은행 입출금 문자 받은 편지함 — 회사 전용폰(매크로드로이드)이 보낸 원문 그대로 (finance/bank-sms.ts).
   * 장부에 넣지 않는 잠정 자료다. 보안 규칙에 없어 서버(api/neander/finance/sms)만 접근한다
   */
  finSmsInbox: "neander_fin_sms_inbox",
  /**
   * 회사폰 부재중 전화 — 매크로드로이드가 보낸 번호 · 폰 연락처 이름 (phone/missed-call.ts).
   * 노션 「부재중전화」 알림의 원본. 보안 규칙에 없어 서버(api/neander/phone/missed-call)만 접근한다
   */
  phoneCalls: "neander_phone_calls",
  /**
   * 매장 기기 문제 알림 — acscent 사이트가 보낸 기기(펀그라운드 별내 체험기 등) 꺼짐 · 카메라 · 프린터 · 인쇄 실패 (device/server/device-alert.ts).
   * 노션 「기기알림」 표의 원본. 보안 규칙에 없어 서버(api/neander/device/alert)만 접근한다
   */
  deviceAlerts: "neander_device_alerts",
  /**
   * 세금 고지서 — 국세 · 지방세 전자고지 알림(문자 · 카톡 · 메일)과 사람이 넣은 고지서 (finance/tax-notice.ts).
   * 돈 나가는 날 표에 납기 줄이 된다. 보안 규칙에 없어 서버(api/neander/finance/tax-notices · sms · cron)만 접근한다
   */
  finTaxNotices: "neander_fin_tax_notices",
  /**
   * 통장 잔액 직접 확인 — 「오늘 9719 에 925,119원」 처럼 사람이 은행 앱을 보고 적은 잔액.
   * 문자도 장부도 없는(또는 그보다 새) 날의 자금 일보 잔액이 된다 (finance/daily-cash.ts applyCashCheck).
   * 문서 id = `${last4}_${date}`. 서버(daily-cash 조회 · mutate)만 읽고 쓴다
   */
  finCashChecks: "neander_fin_cash_checks",
  /** 원장에 사람이 덧붙인 열 (값은 거래 문서의 extra 에 담긴다) */
  finLedgerColumns: "neander_fin_ledger_columns",
  /** 형광펜 끄기 — 신뢰한 거래처(영구) · 이 달 확인한 계정 (finance/anomaly.ts) */
  finAnomalyIgnores: "neander_fin_anomaly_ignores",
  /** 가수금 기록장 — 임직원과 오간 돈 한 건 = 문서 1개, 장부 거래를 건에 붙인다 (finance/suspense.ts) */
  finSuspense: "neander_fin_suspense",
  /** 월간 인사이트 — 매출·재무 보고의 AI 해설 (문서 id = `${module}_${month}`, insights/types.ts) */
  insights: "neander_insights",
  /** 지운 거래의 원본 — 되돌리기가 숨긴 필드(dedupHash 등)를 되살리는 근거 (server/trash.ts) */
  finTrash: "neander_fin_trash",
  /**
   * 거래 변경 이력 — 쓰기 한 번에 바뀐 칸만 한 줄 (finance/tx-log.ts). 남긴 사람은 서버가 찍는다.
   * 보안 규칙에 없어 서버(api/neander/finance/tx-log · mutate)만 접근한다
   */
  finTxLog: "neander_fin_tx_log",
  /** 지원사업 — 받을 회차 · 비목별 예산 · 집행 배정 (finance/grant.ts). 서버(api/neander/finance/grants)만 접근한다 */
  finGrants: "neander_fin_grants",
  /** 지원사업 첨부파일 — grantId로 연결, 원본은 parts/{n}에 보관. 서버만 접근한다 */
  finGrantFiles: "neander_fin_grant_files",
  /** 프로젝트 자료(제안서 등) — projectId로 연결, 원본은 parts/{n}에 보관. 서버만 접근한다 */
  finProjectFiles: "neander_fin_project_files",
  /** 돌려줄 돈 — 프로젝트에 묶이지 않은 환급 · 페이백 (finance/payback.ts). 서버(api/neander/finance/paybacks)만 접근한다 */
  finPaybacks: "neander_fin_paybacks",
  /** 급여 지급 — 지급하는 달마다 보낼 사람 · 금액 · 계좌 (finance/payroll.ts). 계좌번호가 있어 서버(api/neander/finance/payroll)만 접근한다 */
  finPayroll: "neander_fin_payroll",
  /**
   * API 비용 — 오픈라우터 키 · 모델별 사용액을 한국 날짜 하루로 모은 것 (문서 id = 한국 날짜).
   * 아침 cron 이 쌓는다 (finance/server/api-cost.ts). 서버만 접근한다
   */
  finApiDays: "neander_fin_api_days",
  /** API 비용 — 키마다 붙일 곳 (기본 + 날짜 구간, 문서 id = 키 해시). 서버(api/neander/finance/api-costs)만 접근한다 */
  finApiAlloc: "neander_fin_api_alloc",
  /** 임직원 개인 결제의 회사 비용. 비용 원장·은행 상환은 claimId 꼬리표로 연결하며 법인카드 적재와 분리한다. */
  finExpenseClaims: "neander_fin_expense_claims",
  /**
   * 급여·세무 서류 — 세무사가 보낸 급여대장 · 명세서 · 신고서 · 납부서 PDF (finance/tax-docs.ts).
   * 파일은 parts/{n} 768KB 조각, 읽은 숫자는 문서 안에. 서버(api/neander/finance/tax-docs)만 접근한다
   */
  finTaxDocs: "neander_fin_tax_docs",
  // ---- 매출 단위경제 (/neander/sales) ----
  //  재무와 같은 이유로 서버(Admin SDK)를 거친다 — 보안 규칙을 게시할
  //  권한이 없어서 새 컬렉션은 클라이언트에서 직접 붙을 수 없다.
  /** 판매 줄 — POS·예약 한 줄 = 문서 1개 */
  salesLines: "neander_sales_lines",
  /** 상품 마스터 (문서 id = 상품코드) */
  salesProducts: "neander_sales_products",
  /** 기본가정 — 고정비·시급·수수료율 (문서 1개, id = "current") */
  salesAssumptions: "neander_sales_assumptions",
  /** 이벤트 (문서 id = 이벤트코드) */
  salesEvents: "neander_sales_events",
  /** 적재 배치 이력 — 되돌리기 단위 */
  salesImports: "neander_sales_imports",
  /** 매출 비서와 나눈 대화 (문서 1개 = 대화 1개, 사용자별) */
  salesChats: "neander_sales_chats",
  /** 지운 판매 줄의 원본 — 되돌리기가 숨긴 필드(importId 등)를 되살리는 근거 */
  salesTrash: "neander_sales_trash",
  // ---- 사이트 자동 동기화 (/neander/sales/sync) ----
  //  우리 사이트(acscent.co.kr · smoat.co.kr)의 매출을 피드로 끌어온다.
  //  lib/neander/sync/contract.ts 가 그 계약이다.
  /** 피드별 커서·마지막 결과 (문서 id = FeedSource) */
  syncState: "neander_sync_state",
  /**
   * 사람이 봐야 할 것 — 적재하지 못한 주문, 사람이 고친 줄과 어긋난 사이트 값.
   * (문서 id = `${source}_${주문·결제 id}`)
   *
   * 실행 결과(lastRun)에만 남기면 다음 실행이 덮어써 한 시간 뒤에 사라진다.
   * 그 주문은 커서가 이미 지나갔으니 다시 오지도 않는다 — 조용히 잃는다.
   * 그래서 풀릴 때까지 따로 남긴다. 그 주문이 나중에 제대로 적재되면 지운다.
   */
  syncIssues: "neander_sync_issues",
  // ---- SMOAT 매출 (/neander/sales/smoat) ----
  //  향수 매장과 성격이 달라 판매 줄(salesLines)에 섞지 않는다. 같은
  //  워크스페이스 안의 **다른 사업**이다 (lib/neander/smoat/types.ts 주석).
  /** SMOAT 결제 한 건 = 문서 1개 (id = `${kind}_${사이트 id}`) */
  smoatSales: "neander_smoat_sales",
  /** SMOAT 월별 AI 원가·크레딧 (문서 id = YYYY-MM) */
  smoatCosts: "neander_smoat_costs",
  // ---- 메일 (/neander/mail) ----
  //  카페24 메일함을 ERP 안에서 읽고 보낸다 (lib/neander/mail/server/).
  //  서버(Admin SDK)만 접근한다 — 암호화된 메일 비밀번호가 들어 있다.
  /**
   * 사람마다 메일 계정 1개 (문서 id = ERP 로그인 이메일).
   * 아래에 inbox · sent · trash 하위 컬렉션과 meta/uidls(받은 표시) 가 붙는다.
   */
  mailAccounts: "neander_mail_accounts",
  /**
   * 예약 메일 — 계정 아래가 아니라 한 곳에 모은다. 누구의 ERP 가 열려 있든
   * 20초 확인이 「보낼 때가 된 예약」을 한 번의 질의로 찾아 보내야 해서다.
   */
  mailScheduled: "neander_mail_scheduled",
  /**
   * 첨부 조각 저장소 — Storage 버킷이 없어 Firestore 에 768KB 씩 나눠 둔다.
   * 보내기 전 첨부 · 임시저장 · 예약 · 큰 첨부 내려받기가 쓴다.
   */
  mailBlobs: "neander_mail_blobs",
  /** 수신확인 — 열람 표시 id → 보낸 메일 (공개 픽셀 라우트가 찾는다) */
  mailTrack: "neander_mail_track",
  // ---- 회의 발표 장표 (/neander/meetings/prep/<slug>) ----
  //  장표의 내용(문구·가정 기본값·학원 이름·매물)은 저장소에 두지 않는다 —
  //  저장소가 public 이다. 깃에서 빠진 private/decks/ 에서 쓰고
  //  scripts/neander/upload-deck.ts 가 여기 올린다. 서버(decks/server/store.ts)만 접근.
  /**
   * 장표 한 벌 (문서 id = slug). 아래에 parts/{n}(내용 JSON 조각) 과
   * assets/{id}(매물 사진·지도 타일 바이트)가 붙는다.
   */
  decks: "neander_decks",
  /** 회의용 저장본 — 장표 가정값 한 벌에 이름을 붙여 둔 것 */
  deckScenarios: "neander_deck_scenarios",
  // ---- 쇼핑쇼츠 (/neander/shorts) ----
  //  쿠팡 파트너스 쇼핑쇼츠 제작·게시. 전부 서버(api/neander/shorts)만 접근한다.
  //  문서마다 owner(이메일) · visibility(private|team) 가 붙는다 (shorts/server/access.ts).
  /** 소재 후보 — 트렌드 표본 한 건 = 문서 1개 */
  shortsTrends: "neander_shorts_trends",
  /** 제작 프로젝트 — 소스 · 쿠팡 확인 · 대본 · 장면 · 게시 설정이 문서 안에 */
  shortsProjects: "neander_shorts_projects",
  /** 영상 폴더 — AI STUDIO 공용 나무 하나 (영상은 ProjectDoc.folderId 로 한 폴더에). shorts/folders.ts */
  shortsFolders: "neander_shorts_folders",
  /**
   * AI STUDIO 프로젝트(채널 단위) — shorts/spaces.ts. 기본 「살림설계사무소」(salim) 밖의 프로젝트는
   * 분석 컬렉션(레이더 · 정찰 · 시장 · 노트 · 대본 · 설정)을 `<이름>__<프로젝트 id>` 로 따로 쓴다 (server/space-db.ts)
   */
  shortsSpaces: "neander_shorts_spaces",
  /** AI STUDIO 일정 — 손으로 적는 촬영 · 미팅 · 마감 (프로젝트마다 · shorts/calendar.ts · server/events.ts) */
  shortsEvents: "neander_shorts_events",
  /** 참고 자료 · 구성 분석 · 대본의 버전 기록 */
  shortsVersions: "neander_shorts_versions",
  /** 성공 공식 템플릿 */
  shortsTemplates: "neander_shorts_templates",
  /** 영상 · 음성 · 이미지 파일 (Storage 버킷이 없어 parts/{n} 768KB 조각) */
  shortsMedia: "neander_shorts_media",
  /** 비동기 작업 큐 — AI 영상 · 음성 · 출력 · 게시 */
  shortsJobs: "neander_shorts_jobs",
  /** 게시 계정 — 토큰은 암호문, 연결한 사람의 것 */
  shortsAccounts: "neander_shorts_accounts",
  /** OAuth 진행 중 상태 (10분) */
  shortsOAuth: "neander_shorts_oauth",
  /** 게시 원장 — 문서 id 가 계정·파일·플랫폼 중복 열쇠 */
  shortsPublications: "neander_shorts_publications",
  /** 성과 기록 (출처별 스냅숏) */
  shortsMetrics: "neander_shorts_metrics",
  /** 사람별 설정 (점수 가중치) · 사용량 계수기 */
  shortsSettings: "neander_shorts_settings",
  /** 사람별 채널 세트 — 쿠팡 파트너스 키(암호문) · 채널 아이디 · 개인 검색 키 (문서 id = ERP 이메일) */
  shortsProfiles: "neander_shorts_profiles",
  /** 고객사(브랜드 대행) — 계약 · 브리프 · 금지 표현 · 제품 · 담당자 (shorts/server/clients.ts) */
  shortsClients: "neander_shorts_clients",
  /** 고객 검토 링크 — 문서 id = 토큰의 sha256 (토큰은 저장하지 않는다) · 로그인 없이 그 영상만 */
  shortsReviewLinks: "neander_shorts_review_links",
  //  바이럴 형식 정찰 — 회사 공용(visibility 없음). shorts/scout.ts · server/scout-*.ts
  /** 감시 채널 (문서 id = yt_{채널 id}) */
  shortsWatch: "neander_shorts_watch",
  /** 터진 영상 — 채널 평소의 몇 배 (문서 id = yt_{영상 id} · 직접 등록은 임의) */
  shortsHits: "neander_shorts_hits",
  /** 형식 카드 — 터진 영상을 「어떻게 만들었나」 로 묶은 것 */
  shortsFormats: "neander_shorts_formats",
  /** 주간 보고 (문서 id = 2026-W44) */
  shortsReports: "neander_shorts_reports",
  /** AI 레이더 후보 — 매일 키워드로 훑은 반응 큰 쇼츠 (문서 id = yt_{영상 id} · 회사 공용). shorts/radar.ts */
  shortsRadar: "neander_shorts_radar",
  /** 대본 작성기 세션 — 사람마다 비공개 · 대화 · 버전 · 사진 미리보기 (사진 원본은 하위 photos). shorts/script-writer.ts */
  shortsScripts: "neander_shorts_scripts",
  /** 시장 트렌드 — 검색어 묶음 추이(series) · 브리핑(brief_<날짜>) · 비교 캐시(cache_…). shorts/market.ts */
  shortsMarket: "neander_shorts_market",
  /** 채널 모니터링 — 감시 채널 · 내 채널의 하루 한 번 숫자 기록 (yt_<채널> · ig_<계정>) */
  shortsChannelStats: "neander_shorts_channel_stats",
  /** 트렌드 노트 — 기본 나만 보기 · 팀 공개 카드 (참고 영상 · 사진 목록 포함) */
  shortsNotes: "neander_shorts_notes",
  /** 트렌드 노트 사진 원본 — 한 장에 문서 하나(원본 + 작은 그림 · Storage 버킷이 없어서). shorts/note-media.ts */
  shortsNoteImages: "neander_shorts_note_images",
  /** 레퍼런스 영상 컷 표 — 장면 · 대사 · 초 (문서 id = yt_{영상 id} · 프로젝트마다 · 회사 공용). shorts/cuts.ts */
  shortsCuts: "neander_shorts_cuts",
  /** AI STUDIO 비서 대화 — 사람마다 비공개 (재무 · 매출 비서와 같은 모양 · ai/chat-log.ts) */
  shortsChats: "neander_shorts_chats",
  /** AI 사용료 — 오픈라우터 키 목록을 하루 한 번 통째로 찍은 기록 (문서 id = 한국 날짜 · 그날의 마지막 상태). shorts/ai-usage.ts */
  shortsAiUsage: "neander_shorts_ai_usage",
} as const;
