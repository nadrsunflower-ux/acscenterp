"use client";

// ============================================================
//  프로젝트 상태 알약 · 상태 고르기 (2026-12-24)
// ------------------------------------------------------------
//  StatusPill — 상태 글자 알약. 심사 중은 점선(달력의 점선 막대와 같은 뜻), 진행 중은 파랑.
//  StatusPicker — 알약을 누르면 바로 아래에 상태 목록이 열리고, 고르면 바로 바뀐다
//  (사용자: 「남은 날 바로 오른쪽에 두고 눌러서 드롭다운으로 바꾸게」).
//  바꿀 권한이 없으면(onChange 없음) 그냥 알약만 보인다.
//  목록 줄(링크) 안에 들어가도 누를 때 상세로 넘어가지 않게 클릭을 여기서 막는다 —
//  포털로 띄운 목록의 클릭도 React 에서는 부모로 올라가므로 감싼 span 에서 함께 막는다.
//  글씨는 13px 아래로 내리지 않는다 (사용자: 작은 글씨를 읽기 힘들다).
// ============================================================
import { useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { Icon, Popover, cn } from "@/components/neander/ui";
import { PROJECT_STATUSES, PROJECT_STATUS_LABEL, type ProjectStatus } from "@/lib/neander/finance/project";

export const STATUS_PILL: Record<ProjectStatus, string> = {
  planning: "border-2 border-dashed border-slate-400 bg-white text-nd-fg-2",
  active: "bg-nd-accent text-white",
  ongoing: "bg-nd-info-soft text-nd-info-text",
  hold: "bg-slate-100 text-nd-fg-2",
  done: "bg-nd-success-soft text-nd-success-text",
  cancelled: "bg-nd-danger-soft text-nd-danger-text",
};

const PILL = "inline-flex h-[30px] items-center whitespace-nowrap rounded-full px-3 text-[15px] font-bold";

export function StatusPill({ status, className }: { status: ProjectStatus; className?: string }) {
  return <span className={cn(PILL, STATUS_PILL[status], className)}>{PROJECT_STATUS_LABEL[status]}</span>;
}

export function StatusPicker({
  status,
  onChange,
  className,
}: {
  status: ProjectStatus;
  /** 없으면 바꿀 수 없는 알약만 */
  onChange?: (status: ProjectStatus) => void | Promise<void>;
  className?: string;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!onChange) return <StatusPill status={status} className={className} />;

  const pick = async (st: ProjectStatus) => {
    setOpen(false);
    if (st === status) return;
    setBusy(true);
    try {
      await onChange(st);
    } finally {
      setBusy(false);
    }
  };

  return (
    <span
      className="inline-flex"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <button
        ref={ref}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`상태 ${PROJECT_STATUS_LABEL[status]} — 눌러서 바꾸기`}
        title="눌러서 상태 바꾸기"
        disabled={busy}
        onClick={() => setOpen((o) => !o)}
        className={cn(PILL, "gap-1 pr-2 transition hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nd-accent focus-visible:ring-offset-2", STATUS_PILL[status], busy && "opacity-60", className)}
      >
        {PROJECT_STATUS_LABEL[status]}
        <Icon icon={ChevronDown} size={16} className={cn("shrink-0 transition-transform", open && "rotate-180")} />
      </button>
      <Popover open={open} onClose={() => setOpen(false)} anchorRef={ref} role="menu" ariaLabel="상태 바꾸기" className="min-w-[200px]">
        <div className="px-2 pb-1.5 pt-1 text-[15px] font-bold text-nd-fg-3">상태 바꾸기</div>
        {PROJECT_STATUSES.map((st) => (
          <button
            key={st}
            type="button"
            role="menuitemradio"
            aria-checked={st === status}
            onClick={() => void pick(st)}
            className={cn(
              "flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left outline-none hover:bg-nd-fg/[.06] focus-visible:bg-nd-fg/[.06]",
              st === status && "bg-nd-accent-soft/60",
            )}
          >
            <span className={cn(PILL, STATUS_PILL[st], "text-[16px]")}>{PROJECT_STATUS_LABEL[st]}</span>
            <span className="flex-1" />
            {st === status && <Icon icon={Check} size={18} className="text-nd-accent-strong" />}
          </button>
        ))}
      </Popover>
    </span>
  );
}
