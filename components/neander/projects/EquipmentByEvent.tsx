"use client";

// 날짜 칸의 장비를 행사별로 — 「주거복지대전 📷1 로봇1 키오스크2」 (2026-12-12 사용자 「기기도 행사별로 나눠서」)
// 달력(ProjectBoard)과 「주」 보기(WeekView)가 같이 쓴다. 숫자는 그날 그 행사가 가장 많이 쓴 대수(equipment.ts byProject).
import { Icon, Tooltip, cn } from "@/components/neander/ui";
import { EQUIPMENT_ICON } from "@/components/neander/finance/EquipmentFields";
import { EQUIPMENT_KINDS, EQUIPMENT_LABEL, equipmentText, type EquipmentDay } from "@/lib/neander/finance/equipment";
import { calName } from "@/lib/neander/finance/project-calendar";

/** 「2026 주거복지대전 — AI 체험존」 → 「주거복지대전」 */
export const eventName = (name: string) => calName(name).split(" — ")[0].trim();

export const EVENT_ROW_PX = 28;

export function EquipmentByEvent({ day, colorOf, className }: { day: EquipmentDay; colorOf?: (id: string) => string | undefined; className?: string }) {
  if (day.byProject.length === 0) return null;
  return (
    <ul className={cn("flex flex-col gap-0.5", className)} aria-label="행사별 장비">
      {day.byProject.map((p) => (
        <li key={p.id}>
          <Tooltip
            className="flex w-full"
            label={
              <div className="text-[13px] leading-relaxed">
                <div className="font-bold">{calName(p.name)}</div>
                <div>{equipmentText(p.equipment)}</div>
                <div className="opacity-80">{p.time ? `이날 ${p.time}` : "이날 하루 전체"}{p.status === "planning" ? " · 심사 중" : ""}</div>
              </div>
            }
          >
            <span className={cn("flex h-[26px] w-full min-w-0 items-center gap-1.5 rounded-md bg-white/70 px-1.5 text-[13px] font-semibold text-nd-fg ring-1 ring-inset ring-nd-line", p.status === "planning" && "border border-dashed border-slate-400 ring-0")}>
              <span aria-hidden className="h-3 w-1.5 shrink-0 rounded-sm" style={{ backgroundColor: colorOf?.(p.id) ?? "#64748b" }} />
              <span className="min-w-0 flex-1 truncate">{eventName(p.name)}</span>
              {EQUIPMENT_KINDS.filter((k) => (p.equipment[k] ?? 0) > 0).map((k) => (
                <span key={k} className="nd-num inline-flex shrink-0 items-center gap-0.5 font-extrabold" aria-label={`${EQUIPMENT_LABEL[k]} ${p.equipment[k]}대`}>
                  <Icon icon={EQUIPMENT_ICON[k]} size={15} className="text-nd-fg-2" />
                  {p.equipment[k]}
                </span>
              ))}
            </span>
          </Tooltip>
        </li>
      ))}
    </ul>
  );
}
