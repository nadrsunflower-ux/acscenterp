"use client";

// ============================================================
//  발주처 화면 공용 부품 — 목록 · 상세 · 프로젝트 화면이 함께 쓴다
// ============================================================
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Building2, Check, Search, X } from "lucide-react";
import { Badge, Button, Dialog, Icon, Input, cn, type Tone } from "@/components/neander/ui";
import {
  CLIENT_KIND_LABEL,
  DUE_REASON_LABEL,
  NO_CLIENT,
  daysBetween,
  kstToday,
  normName,
  type ClientKind,
  type DueItem,
} from "@/lib/neander/clients/model";
import { fetchClientOptions, linkProjects, type ClientOption } from "@/lib/neander/clients/client";

const KIND_TONE: Record<ClientKind, Tone> = { agency: "info", public: "success", company: "accent", person: "neutral" };

export function KindBadge({ kind, size = "lg" }: { kind: ClientKind; size?: "sm" | "md" | "lg" }) {
  return (
    <Badge tone={KIND_TONE[kind]} size={size}>
      {CLIENT_KIND_LABEL[kind]}
    </Badge>
  );
}

/** 「3일 뒤」 · 「오늘」 · 「5일 지남」 */
export function relDay(date: string, today = kstToday()): string {
  const d = daysBetween(today, date);
  if (d === 0) return "오늘";
  if (d === 1) return "내일";
  if (d > 0) return `${d}일 뒤`;
  if (d === -1) return "어제";
  return `${-d}일 지남`;
}

/** 「12. 3.」 — 올해가 아니면 연도까지 */
export function shortDate(ymd: string, today = kstToday()): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return y === Number(today.slice(0, 4)) ? `${m}. ${d}.` : `${y}. ${m}. ${d}.`;
}

export function DueBadge({ item }: { item: DueItem }) {
  const today = kstToday();
  const late = item.date < today;
  const tone: Tone = late ? "danger" : item.date === today ? "warning" : "info";
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Badge tone={tone} dot size="lg">
        {DUE_REASON_LABEL[item.reason]}
      </Badge>
      <span className={cn("text-[13px]", late ? "text-nd-danger-text" : "text-nd-fg-2")}>
        {shortDate(item.date)} · {relDay(item.date)}
      </span>
    </span>
  );
}

/** 주소 끝 해시(#timeline)에 남는 탭 — 새로고침해도 보던 탭 그대로 */
export function useHashTab<K extends string>(keys: readonly K[], fallback: K): [K, (k: string) => void] {
  const [tab, setTab] = useState<K>(fallback);
  useEffect(() => {
    const apply = () => {
      const h = window.location.hash.slice(1) as K;
      setTab(keys.includes(h) ? h : fallback);
    };
    apply();
    window.addEventListener("hashchange", apply);
    return () => window.removeEventListener("hashchange", apply);
    // keys 는 화면마다 고정
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fallback]);
  const go = useCallback(
    (k: string) => {
      const next = (keys.includes(k as K) ? k : fallback) as K;
      setTab(next);
      window.history.replaceState(null, "", next === fallback ? `${window.location.pathname}${window.location.search}` : `#${next}`);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fallback],
  );
  return [tab, go];
}

let optionsCache: ClientOption[] | null = null;

/** 발주처 고르기 창 — 이름 · 다른 이름으로 찾는다. 「발주처 없음」 · 「연결 풀기」 도 고를 수 있다 */
export function ClientPickerDialog({
  open,
  onClose,
  onPick,
  current,
  title = "발주처 고르기",
  allowNone = true,
  suggestText,
}: {
  open: boolean;
  onClose: () => void;
  /** 발주처 id · 「-」(발주처 없음) · null(연결 풀기) */
  onPick: (clientId: string | null, name?: string) => void | Promise<void>;
  current?: string;
  title?: string;
  allowNone?: boolean;
  /** 처음 검색 칸에 넣을 글자 (프로젝트의 발주처 글자) */
  suggestText?: string;
}) {
  const [options, setOptions] = useState<ClientOption[] | null>(optionsCache);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setQ(suggestText ? suggestText.replace(/\([^)]*\)/g, "").trim() : "");
    setError(null);
    fetchClientOptions()
      .then((r) => {
        optionsCache = r.clients;
        setOptions(r.clients);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "발주처를 불러오지 못했습니다."));
  }, [open, suggestText]);

  const shown = useMemo(() => {
    const n = normName(q);
    const list = options ?? [];
    if (!n) return list;
    return list.filter((o) => [o.name, ...(o.aliases ?? [])].some((s) => normName(s).includes(n) || n.includes(normName(s))));
  }, [options, q]);

  const pick = async (id: string | null, name?: string) => {
    setBusy(true);
    try {
      await onPick(id, name);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "연결하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} title={title} size="md">
      <div className="relative mb-3">
        <Icon icon={Search} size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-nd-fg-3" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="사명 · 다른 이름" className="pl-9" aria-label="발주처 찾기" autoFocus />
      </div>
      {error && <p className="mb-2 text-[14px] text-nd-danger-text">{error}</p>}
      <ul className="max-h-[50vh] overflow-y-auto rounded-nd-md border border-nd-line" aria-label="발주처">
        {options === null ? (
          <li className="px-3 py-4 text-[14px] text-nd-fg-3">불러오는 중…</li>
        ) : shown.length === 0 ? (
          <li className="px-3 py-4 text-[14px] text-nd-fg-3">맞는 발주처가 없습니다. 발주처 화면에서 먼저 만들어 주세요.</li>
        ) : (
          shown.map((o) => (
            <li key={o.id} className="border-b border-nd-line last:border-b-0">
              <button
                type="button"
                disabled={busy}
                onClick={() => pick(o.id, o.name)}
                className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-[14px] hover:bg-nd-sunken disabled:opacity-50"
              >
                <Icon icon={Building2} size={15} className="text-nd-fg-3" />
                <span className="min-w-0 flex-1 truncate">
                  {o.name}
                  {o.aliases?.length ? <span className="ml-1.5 text-[13px] text-nd-fg-3">{o.aliases.join(" · ")}</span> : null}
                </span>
                <KindBadge kind={o.kind} />
                {current === o.id && <Icon icon={Check} size={15} className="text-nd-accent" />}
              </button>
            </li>
          ))
        )}
      </ul>
      {allowNone && (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => pick(NO_CLIENT)}>
            발주처 없음 (사내 일)
          </Button>
          {current && (
            <Button size="sm" variant="ghost" icon={X} disabled={busy} onClick={() => pick(null)}>
              연결 풀기
            </Button>
          )}
        </div>
      )}
    </Dialog>
  );
}

/** 고르기 창의 목록을 새로 받게 (발주처를 새로 만든 뒤) */
export const forgetClientOptions = () => {
  optionsCache = null;
};

/**
 * 프로젝트 화면의 발주처 단추 — 연결돼 있으면 그 발주처로 가는 단추 + 바꾸기, 아니면 「발주처 연결」.
 * 연결은 발주처 API 의 link 로 한다(재무 통째 저장이 지우지 않는 칸).
 */
export function ProjectClientButton({ projectId, clientId, clientText, onChanged }: { projectId: string; clientId?: string; clientText?: string; onChanged: () => void | Promise<void> }) {
  const [name, setName] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!clientId || clientId === NO_CLIENT) {
      setName(null);
      return;
    }
    let alive = true;
    const find = (list: ClientOption[]) => list.find((o) => o.id === clientId)?.name ?? null;
    if (optionsCache) setName(find(optionsCache));
    fetchClientOptions()
      .then((r) => {
        optionsCache = r.clients;
        if (alive) setName(find(r.clients));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [clientId]);
  return (
    <>
      {clientId && clientId !== NO_CLIENT ? (
        <span className="inline-flex items-center">
          <Link href={`/neander/clients/${clientId}`} className="inline-flex h-10 items-center gap-1.5 rounded-l-nd-md border border-nd-border bg-nd-content px-3 text-[14px] font-medium hover:bg-nd-sunken">
            <Icon icon={Building2} size={15} className="text-nd-fg-3" />
            <span className="max-w-[14rem] truncate">{name ?? "발주처"}</span>
          </Link>
          <button type="button" onClick={() => setOpen(true)} className="h-10 rounded-r-nd-md border border-l-0 border-nd-border bg-nd-content px-2.5 text-[13px] text-nd-fg-2 hover:bg-nd-sunken">
            바꾸기
          </button>
        </span>
      ) : (
        <Button variant="secondary" icon={Building2} onClick={() => setOpen(true)}>
          {clientId === NO_CLIENT ? "발주처 없음" : "발주처 연결"}
        </Button>
      )}
      <ClientPickerDialog
        open={open}
        onClose={() => setOpen(false)}
        current={clientId}
        suggestText={clientText}
        onPick={async (cid) => {
          await linkProjects([projectId], cid);
          await onChanged();
        }}
      />
    </>
  );
}
