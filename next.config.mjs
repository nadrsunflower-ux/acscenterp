// ============================================================
//  빌드 타깃 분리 — ACSCENT ERP / NEANDER ERP
// ------------------------------------------------------------
//  하나의 레포에서 두 개의 Vercel 프로젝트(= 서로 다른 도메인)를 배포한다.
//  어느 쪽을 빌드할지는 환경변수 APP_TARGET 으로 정한다.
//
//    APP_TARGET=acscent  (기본) → 매장 운영 사이트. 알바 직원 공개.
//    APP_TARGET=neander           → 본사 ERP. 이사진·핵심 직원 전용.
//
//  ⚠️ 분리 방식: pageExtensions
//  ------------------------------------------------------------
//  NEANDER 라우트 파일은 `page.tsx` 가 아니라 `page.neander.tsx` 로 둔다.
//  Next.js 는 pageExtensions 목록에 있는 확장자만 라우트로 인식하므로,
//  ACSCENT 빌드(['tsx','ts'])에서는 `page.neander.tsx` 가 라우트로 잡히지
//  않는다. 라우트가 없으면 그 트리를 import 하는 코드도 없으므로
//  NEANDER 화면 코드는 **매장 도메인 번들에 아예 포함되지 않는다.**
//
//  이게 중요한 이유: 로그인 게이트는 클라이언트에서 화면만 가릴 뿐,
//  정적 청크(/_next/static/*)는 인증과 무관하게 공개 서빙된다. 실제로
//  분리 전에는 회의 준비 발표덱 전문이 로그인 없이 읽혔다. 번들에서
//  빼는 것만이 확실한 차단이다.
//
//  ➡️ NEANDER 라우트를 새로 만들 때는 반드시 `page.neander.tsx` /
//     `layout.neander.tsx` 로 이름 짓는다. `page.tsx` 로 만들면 매장
//     도메인에도 배포되어 유출된다.
// ============================================================

const TARGET = process.env.APP_TARGET === "neander" ? "neander" : "acscent";

// NEANDER 빌드는 자기 라우트(.neander.tsx)와 공용 라우트(.tsx)를 모두 포함한다.
// ACSCENT 빌드는 공용 라우트만 포함한다 → NEANDER 라우트 전면 제외.
const pageExtensions =
  TARGET === "neander"
    ? ["neander.tsx", "neander.ts", "tsx", "ts"]
    : ["tsx", "ts"];

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  pageExtensions,
  // 두 타깃을 로컬에서 동시에 띄울 때 빌드 출력이 충돌하지 않도록 분리한다.
  // (dev:neander 스크립트가 NEXT_DIST_DIR 을 지정한다. 미지정 시 기본 .next
  //  이므로 Vercel 배포 동작은 두 프로젝트 모두 변함없다.)
  distDir: process.env.NEXT_DIST_DIR || ".next",
  images: {
    // 로컬/정적 이미지를 그대로 사용 (외부 도메인 설정 불필요)
    unoptimized: true,
  },
  experimental: {
    // firebase-admin 은 번들링하지 않고 런타임에 그대로 require 한다.
    // 내부 의존성(jwks-rsa → jose)이 CJS/ESM 경계에 걸쳐 있어서 번들러가
    // 끌어안으면 ERR_REQUIRE_ESM 으로 빌드가 깨진다.
    //
    // 메일(nodemailer · mailparser · imapflow)도 같은 이유로 런타임 require 로 둔다 —
    // 글자 집합 변환표(iconv-lite · encoding-japanese)를 번들러가 끌어안으면
    // 함수가 커지고, 동적 require 경고로 빌드가 시끄러워진다.
    serverComponentsExternalPackages: ["firebase-admin", "nodemailer", "mailparser", "imapflow"],
  },
  env: {
    // 클라이언트에서도 현재 빌드 타깃을 알 수 있게 노출 (크롬 분기 등에 사용)
    NEXT_PUBLIC_APP_TARGET: TARGET,
  },
  // AI STUDIO 개편(2026-12-26)으로 걷어 낸 화면의 옛 주소 — 즐겨찾기 · 알림 링크가 빈 화면에 닿지 않게 새 홈으로.
  // 「내 채널」 은 남은 「연결」 로. 영구(308)가 아니라 임시(307) — 화면을 되살리면 바로 다시 쓸 수 있게.
  async redirects() {
    if (TARGET !== "neander") return [];
    const gone = "projects|spaces|clients|contracts|calendar|market|trends|scout|templates|scripts|publish|analytics|team";
    return [
      { source: "/neander/shorts/accounts", destination: "/neander/shorts/accounts/connect", permanent: false },
      { source: `/neander/shorts/:section(${gone})`, destination: "/neander/shorts", permanent: false },
      { source: `/neander/shorts/:section(${gone})/:rest*`, destination: "/neander/shorts", permanent: false },
    ];
  },
};

export default nextConfig;
