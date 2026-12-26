"use client";

// ============================================================
//  연결 — 내 키(쿠팡 · YouTube 검색) · 쿠팡 채널 아이디 · 서버 연결 상태 (메뉴 「연결」)
// ------------------------------------------------------------
//  키 · 토큰은 서버에서 암호화되어 브라우저로 오지 않는다.
//  「설정됨」 은 서버에 값이 있다는 뜻일 뿐 계정 · 권한 · 할당량을 확인했다는 뜻이 아니다.
//
//  2026-12-26 — 「내 채널」(게시 계정 표 · 계정 연결)과 영상 · 게시 화면을 걷어 내면서 이 화면은
//  예전 「연결」 구간만 남겼다. 지운 화면을 가리키던 안내(계정 준비 순서 · 예약 게시)도 뺐다.
// ============================================================

import { HardDrive, Plug, Server, Trash2 } from "lucide-react";
import { Badge, Button, useToast } from "@/components/neander/ui";
import { useShorts } from "@/components/neander/shorts/ShortsProvider";
import { RecordTable, StudioCard, StudioHeader, type RecordColumn } from "@/components/neander/shorts/studio";
import { clearMediaCache } from "@/lib/neander/shorts/client";
import { CoupangKeyCard, CoupangSubIdsCard, YoutubeKeyCard } from "./KeyCards";

export function ConnectScreen() {
  const { data } = useShorts();
  const d = data!;
  const toast = useToast();
  const s = d.status;

  // publish — 게시에 꼭 필요한 연결. 없으면 「연결 필요」 (빨강), 선택은 「선택 · 없음」, 나머지는 「미연결」
  type EnvRow = { label: string; ok: boolean; missing: string[]; enables: string; publish?: boolean; optional?: boolean };
  const ENV_ROWS: EnvRow[] = [
    { label: "AI (OpenRouter)", ok: s.openrouter.configured, missing: s.openrouter.configured ? [] : ["OPENROUTER_API_KEY"], enables: "구성 분석 · 대본 · 중국어 검색어 · AI 음성 · AI 영상" },
    { label: "회사 YouTube 검색 키", ok: s.youtubeSearch.configured, missing: s.youtubeSearch.missing, enables: "개인 키가 없는 사람의 검색 표본 · 공개 통계 · 댓글 표본 (search 하루 100회)" },
    { label: "YouTube 게시 OAuth", ok: s.youtubeOAuth.configured, missing: s.youtubeOAuth.missing, enables: "사람마다 YouTube 채널 연결 · 업로드 · 내 영상 통계", publish: true },
    { label: "Instagram (Meta 앱)", ok: s.meta.configured, missing: s.meta.missing, enables: "Facebook 로그인으로 프로페셔널 계정 연결 · 릴스 게시 · 인사이트", publish: true },
    { label: "회사 공용 쿠팡 키", ok: s.companyCoupang.configured, missing: s.coupang.missing, enables: "개인 키가 없는 사람의 상품 검색만 — 딥링크 · 리포트는 각자의 키로", optional: true },
    { label: "토큰 암호화 키", ok: s.tokenKey.configured, missing: s.tokenKey.missing, enables: "게시 계정 토큰 · 내 키 보관 (없으면 NEANDER_MAIL_KEY 에서 끌어냄)", publish: true },
    { label: "주기 실행 (Cron)", ok: s.cron.configured, missing: s.cron.configured ? [] : ["CRON_SECRET"], enables: "매일 06:30 AI 사용료 기록 (오픈라우터 키 목록 · 충전 잔액)" },
  ];
  const envColumns: RecordColumn<EnvRow>[] = [
    {
      key: "label",
      header: "연결",
      mobile: "title",
      cell: (r) => (
        <span className="font-medium">
          {r.label}
          {r.publish && <span className="ml-1.5 text-[13px] font-normal text-nd-fg-3">게시에 필요</span>}
        </span>
      ),
    },
    {
      key: "st",
      header: "설정",
      cell: (r) =>
        r.ok ? (
          <Badge size="lg" tone={r.optional ? "neutral" : "success"}>{r.optional ? "선택 · 설정됨" : "설정됨"}</Badge>
        ) : (
          <Badge size="lg" tone={r.publish ? "danger" : "neutral"}>{r.publish ? "연결 필요" : r.optional ? "선택 · 없음" : "미연결"}</Badge>
        ),
    },
    {
      key: "missing",
      header: "빠진 환경변수",
      className: "md:w-[30%]",
      cell: (r) =>
        r.missing.length && !r.ok ? (
          <ul className="font-mono text-[13px] text-nd-fg-2">
            {r.missing.map((m) => (
              <li key={m} className="break-all">{m}</li>
            ))}
          </ul>
        ) : (
          <span className="text-nd-fg-3">—</span>
        ),
    },
    { key: "en", header: "켜지는 기능", cell: (r) => <span className="text-[13px] text-nd-fg-2">{r.enables}</span> },
  ];
  const usedRatio = s.storage.quotaMb > 0 ? s.storage.usedMb / s.storage.quotaMb : null;
  const nearFull = usedRatio !== null && usedRatio >= 0.9;

  return (
    <div className="space-y-8">
      <StudioHeader
        kicker="사람별"
        kickerIcon={Plug}
        title="연결"
        description="내 쿠팡 키 · 채널 아이디 · YouTube 검색 키를 넣고, 서버 연결 상태를 봅니다. 내 키는 나만 씁니다. 토큰 · 키는 서버에서 암호화되어 화면으로 오지 않습니다 — 서버 설정은 배포 환경변수이고, 「설정됨」 은 값이 있다는 뜻일 뿐 계정 · 권한 · 할당량을 확인했다는 뜻이 아닙니다."
      />

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-4">
          <CoupangKeyCard />
          <YoutubeKeyCard />
        </div>
        <CoupangSubIdsCard />
      </div>

      <StudioCard id="server-status" className="scroll-mt-24" title={<span className="inline-flex items-center gap-2"><Server size={17} aria-hidden className="text-nd-fg-3" />서버 연결 상태</span>} description="배포 환경변수 — 값은 보이지 않습니다 (있음 · 없음과 빠진 이름만). 위의 내 연결과 다릅니다." flush>
        <RecordTable rows={ENV_ROWS} columns={envColumns} rowKey={(r) => r.label} ariaLabel="서버 연결 상태" className="[&>ul]:px-4" />
        <div className="p-4 sm:px-6 sm:pb-5">
          <div className="rounded-nd-md border border-nd-line bg-nd-sunken/60 px-4 py-3.5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <span className="inline-flex items-center gap-2 text-nd-body font-semibold text-nd-fg">
                <HardDrive size={16} aria-hidden className="text-nd-fg-3" />
                파일 저장 용량 · Firestore 조각
              </span>
              <span className="nd-num text-[13px] text-nd-fg-2">
                {s.storage.usedMb.toLocaleString("ko-KR")}MB / {s.storage.quotaMb.toLocaleString("ko-KR")}MB
                {usedRatio !== null && <b className={nearFull ? "ml-2 text-nd-danger-text" : "ml-2 text-nd-fg"}>{Math.round(usedRatio * 100)}%</b>}
                {nearFull && <span className="ml-1.5 font-medium text-nd-danger-text">거의 참</span>}
              </span>
            </div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-nd-fg/[.08]" role="meter" aria-label="파일 저장 사용량" aria-valuemin={0} aria-valuemax={s.storage.quotaMb} aria-valuenow={s.storage.usedMb}>
              <div className={nearFull ? "h-full rounded-full bg-nd-danger" : "h-full rounded-full bg-nd-accent"} style={{ width: `${Math.max(0, Math.min(100, (usedRatio ?? 0) * 100))}%` }} />
            </div>
            <p className="mt-2 text-[13px] leading-relaxed text-nd-fg-3">
              한도 NEANDER_SHORTS_MEDIA_QUOTA_MB · Firebase Storage 버킷이 없어 ERP 전체의 Firestore 용량을 나눠 씁니다.
              {s.allowlist.restricted ? " · 사용자 제한: NEANDER_SHORTS_EMAILS 에 있는 사람만" : " · 사용자 제한 없음 (NEANDER 팀원 전체)"}
            </p>
            <Button className="mt-3" size="md" variant="secondary" icon={Trash2} onClick={() => void clearMediaCache().then(() => toast.success("이 브라우저의 파일 사본을 지웠습니다 (서버 파일은 그대로)."))}>
              이 브라우저의 파일 사본 지우기
            </Button>
          </div>
        </div>
      </StudioCard>
    </div>
  );
}
