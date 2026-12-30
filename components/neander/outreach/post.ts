// 시즌 영업 — 우편 QR 그림 · 발송 명단 엑셀 (브라우저에서만)
import qrcode from "qrcode-generator";
import { postLink, type Campaign } from "@/lib/neander/outreach/model";
import type { PlaceRow } from "@/lib/neander/outreach/server/service";

/** 인쇄해도 또렷한 크기 — 한 칸을 정수 픽셀로, 둘레 여백 4칸 */
export function qrDataUrl(text: string, px = 960): string {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const cell = Math.max(1, Math.floor(px / (n + 8)));
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = cell * (n + 8);
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = "#000";
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) g.fillRect((c + 4) * cell, (r + 4) * cell, cell, cell);
  return canvas.toDataURL("image/png");
}

/** 우편 발송 명단 — 주소가 있는 곳은 첫 시트, 빈 곳은 둘째 시트. 돌려주는 값은 주소가 빈 곳 */
export async function downloadPostList(places: PlaceRow[], today: string, campaign?: Campaign, base?: string): Promise<PlaceRow[]> {
  const XLSX = await import("xlsx");
  const ready = places.filter((p) => p.address?.trim());
  const empty = places.filter((p) => !p.address?.trim());
  const link = campaign && base ? postLink(base, campaign.code) : "";
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([
    ["번호", "받는 곳", "담당자", "주소", "전화", "캠페인", "우편 링크"],
    ...ready.map((p, i) => [i + 1, p.name, p.contact ?? "", p.address ?? "", p.phone ?? "", campaign ? `${campaign.code} ${campaign.season}` : "", link]),
  ]);
  ws["!cols"] = [6, 28, 14, 56, 18, 30, 70].map((wch) => ({ wch }));
  XLSX.utils.book_append_sheet(wb, ws, "발송 명단");
  if (empty.length) {
    const es = XLSX.utils.aoa_to_sheet([["주소를 찾아야 할 곳", "담당자", "전화"], ...empty.map((p) => [p.name, p.contact ?? "", p.phone ?? ""])]);
    es["!cols"] = [28, 14, 18].map((wch) => ({ wch }));
    XLSX.utils.book_append_sheet(wb, es, "주소 없음");
  }
  XLSX.writeFile(wb, `우편발송명단_${campaign?.code ?? today}.xlsx`);
  return empty;
}
