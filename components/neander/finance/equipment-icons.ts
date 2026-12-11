// ============================================================
//  장비 아이콘 — 실제 기기 모양을 본떠 그렸다 (2026-12-12 사용자 「실제 기기 모습에 맞는 직관적인 아이콘」)
// ------------------------------------------------------------
//  lucide 와 같은 손맛(24 칸 · 선 2 · 둥근 끝)이라 Icon 에 그대로 넣는다.
//    포토부스  — 키 큰 흰 함: 맨 위 카메라 렌즈 · 가로 화면 · 사진이 나오는 인화 구멍
//    로봇 부스 — 렌즈가 달린 머리 · 눈과 입이 있는 얼굴 화면 · 양옆 조명 막대 · 한복 몸통
//    키오스크  — 받침 상자 위에 세운 세로 화면
// ============================================================
import { createLucideIcon } from "lucide-react";

export const PhotoBoothIcon = createLucideIcon("PhotoBooth", [
  ["rect", { x: "5", y: "2", width: "14", height: "20", rx: "1.5", key: "body" }],
  ["path", { d: "M12 5h.01", key: "lens" }],
  ["rect", { x: "8", y: "8", width: "8", height: "4.5", rx: "0.5", key: "screen" }],
  ["path", { d: "M9 16.5h6", key: "slot" }],
]);

export const RobotBoothIcon = createLucideIcon("RobotBooth", [
  ["path", { d: "M7.5 7.5L9 4h6l1.5 3.5", key: "head" }],
  ["rect", { x: "6", y: "7.5", width: "12", height: "7.5", rx: "1", key: "face" }],
  ["path", { d: "M9.75 11.25h.01M14.25 11.25h.01", key: "eyes" }],
  ["path", { d: "M3 8.5v5M21 8.5v5", key: "lights" }],
  ["path", { d: "M10 15l-2.5 7h9L14 15", key: "robe" }],
]);

export const KioskIcon = createLucideIcon("Kiosk", [
  ["rect", { x: "7.5", y: "2", width: "9", height: "11.5", rx: "1.5", key: "screen" }],
  ["rect", { x: "6.5", y: "16", width: "11", height: "6", rx: "0.5", key: "stand" }],
]);
