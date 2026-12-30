"use client";

// ============================================================
//  시즌 영업 (팀원 모두) — 1년치 제안 발송 계획 · 보낼 곳 · 기록 · 조사 자료
// ------------------------------------------------------------
//  탭은 주소 끝 해시, 열어 둔 상세는 ?campaign= · ?place= 로 남는다.
//  규칙과 판정은 lib/neander/outreach/model.ts, 권한과 저장은 app/api/neander/outreach.
//  ERP 는 캠페인 메일을 보내지 않는다 — 초안까지만.
// ============================================================
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MailSearch, Settings } from "lucide-react";
import { Button, ErrorState, InlineNotice, LoadingState, PageHeader, PageShell, Select, Tabs, useStickyState, useToast } from "@/components/neander/ui";
import { useHashTab } from "@/components/neander/clients/parts";
import { CampaignSheet } from "@/components/neander/outreach/CampaignSheet";
import { PlaceSheet } from "@/components/neander/outreach/PlaceSheet";
import { AddToCampaignDialog, ConsentDialog, DraftDialog, SettingsDialog, type ConsentInit } from "@/components/neander/outreach/dialogs";
import { PlacesTab } from "@/components/neander/outreach/PlacesTab";
import { PlanTab } from "@/components/neander/outreach/PlanTab";
import { RecordsTab } from "@/components/neander/outreach/RecordsTab";
import { ResearchTab } from "@/components/neander/outreach/ResearchTab";
import { TodoTab } from "@/components/neander/outreach/TodoTab";
import { Ctx, type OutreachCtx } from "@/components/neander/outreach/parts";
import type { SendRecord } from "@/lib/neander/outreach/model";
import type { OutreachData } from "@/lib/neander/outreach/server/service";
import { fetchOutreach } from "@/lib/neander/outreach/client";

const TABS = ["todo", "plan", "places", "records", "research"] as const;
type Opened = { kind: "campaign" | "place"; id: string } | null;

let cache: OutreachData | null = null;

export default function OutreachPage() {
  const toast = useToast();
  const [data, setData] = useState<OutreachData | null>(cache);
  const [error, setError] = useState<string | null>(null);
  const [tab, goTab] = useHashTab(TABS, "todo");
  const [yearPick, setYearPick] = useStickyState<number>("outreach.year", 0, (v) => typeof v === "number");
  const [opened, setOpened] = useState<Opened>(null);
  const [draft, setDraft] = useState<SendRecord | null>(null);
  const [consent, setConsent] = useState<ConsentInit | null>(null);
  const [addTo, setAddTo] = useState<{ campaignId?: string; places?: string[] } | null>(null);
  const [settings, setSettings] = useState(false);
  const [checking, setChecking] = useState(false);
  const seq = useRef(0);

  const load = useCallback(async (quick: boolean) => {
    const mine = ++seq.current;
    const next = await fetchOutreach(quick);
    // 늦게 온 옛 답이 새 답을 덮지 않게
    if (mine !== seq.current) return;
    cache = next;
    setData(next);
    setError(null);
  }, []);
  useEffect(() => {
    // 먼저 화면을 띄우고, 보낸 메일 확인은 뒤에서
    load(true)
      .then(() => load(false))
      .catch((e) => setError(e instanceof Error ? e.message : "시즌 영업을 불러오지 못했습니다."));
  }, [load]);

  const show = useCallback((next: Opened) => {
    setOpened(next);
    const url = new URL(window.location.href);
    url.searchParams.delete("campaign");
    url.searchParams.delete("place");
    if (next) url.searchParams.set(next.kind, next.id);
    window.history.replaceState(null, "", url);
  }, []);
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const c = p.get("campaign");
    const t = p.get("place");
    if (c) setOpened({ kind: "campaign", id: c });
    else if (t) setOpened({ kind: "place", id: t });
  }, []);

  // 상세 위에 다른 창이 떠 있으면 Esc 는 그 창만 닫는다
  const closeSheet = useCallback(() => {
    if (document.querySelectorAll('[role="dialog"],[role="alertdialog"]').length > 1) return;
    show(null);
  }, [show]);

  const years = useMemo(() => [...new Set((data?.campaigns ?? []).map((c) => c.year))].sort(), [data]);
  const thisYear = Number(data?.today.slice(0, 4) ?? 0);
  const year = years.includes(yearPick) ? yearPick : years.find((y) => y >= thisYear) ?? years[years.length - 1] ?? thisYear;

  const ctx = useMemo<OutreachCtx | null>(() => {
    if (!data) return null;
    const places = new Map(data.places.map((p) => [p.key, p]));
    const campaigns = new Map(data.campaigns.map((c) => [c.id, c]));
    const reload = () => load(true);
    return {
      data,
      year,
      reload,
      patchCampaign: (id, patch) => setData((d) => (d ? (cache = { ...d, campaigns: d.campaigns.map((c) => (c.id === id ? { ...c, ...patch } : c)) }) : d)),
      openCampaign: (id) => show({ kind: "campaign", id }),
      openPlace: (id) => show({ kind: "place", id }),
      openDraft: setDraft,
      openConsent: setConsent,
      placeOf: (k) => places.get(k),
      campaignOf: (id) => campaigns.get(id),
      run: async (fn, done) => {
        try {
          const r = await fn();
          await reload();
          if (done) toast.success(typeof done === "string" ? done : done(r));
          return r;
        } catch (e) {
          toast.error(e instanceof Error ? e.message : "처리하지 못했습니다.");
          return undefined;
        }
      },
    };
  }, [data, year, load, show, toast]);

  if (!ctx || !data) return error ? <ErrorState description={error} /> : <LoadingState label="캠페인 · 거래 · 기록을 모으는 중…" />;

  const checkMail = async () => {
    setChecking(true);
    const before = data.sends.filter((s) => s.mail).length;
    try {
      await load(false);
      const n = (cache?.sends.filter((s) => s.mail).length ?? before) - before;
      toast.success(n > 0 ? `보낸메일함에서 ${n}통을 확인해 「보냄」으로 바꿨습니다.` : "새로 확인된 보낸 메일이 없습니다.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "메일을 확인하지 못했습니다.");
    } finally {
      setChecking(false);
    }
  };

  return (
    <Ctx.Provider value={ctx}>
      <div data-nd-text="comfortable">
        <PageShell width="wide">
          <PageHeader
            title="시즌 영업"
            description="1년치 제안 계획과 보낸 기록입니다. 메일은 초안까지만 만듭니다."
            className="mb-4"
            actions={
              <div className="flex flex-wrap items-center gap-2">
                {years.length > 1 && <Select className="w-[7rem]" aria-label="연도" value={year} onChange={(e) => setYearPick(Number(e.target.value))}>{years.map((y) => <option key={y} value={y}>{y}년</option>)}</Select>}
                <Button variant="secondary" icon={MailSearch} onClick={checkMail} disabled={checking}>{checking ? "확인 중…" : "보낸 메일 확인"}</Button>
                <Button variant="secondary" icon={Settings} onClick={() => setSettings(true)}>설정</Button>
              </div>
            }
          />
          {error && <InlineNotice tone="danger" className="mb-3">{error}</InlineNotice>}
          <Tabs className="mb-4" ariaLabel="시즌 영업 보기" value={tab} onChange={goTab} items={[
            { key: "todo", label: "할 일" },
            { key: "plan", label: "연간 계획", badge: data.campaigns.filter((c) => c.year === year).length },
            { key: "places", label: "보낼 곳", badge: data.places.length },
            { key: "records", label: "기록과 성과" },
            { key: "research", label: "조사 자료" },
          ]} />
          {tab === "todo" && <TodoTab />}
          {tab === "plan" && <PlanTab />}
          {tab === "places" && <PlacesTab />}
          {tab === "records" && <RecordsTab />}
          {tab === "research" && <ResearchTab />}
        </PageShell>
      </div>

      <CampaignSheet campaign={opened?.kind === "campaign" ? ctx.campaignOf(opened.id) : undefined} onClose={closeSheet} onAddPlaces={(campaignId) => setAddTo({ campaignId })} />
      <PlaceSheet place={opened?.kind === "place" ? ctx.placeOf(opened.id) : undefined} onClose={closeSheet} onAddTo={(key) => setAddTo({ places: [key] })} />
      <DraftDialog send={draft} onClose={() => setDraft(null)} />
      <ConsentDialog init={consent} onClose={() => setConsent(null)} />
      <AddToCampaignDialog open={!!addTo} places={addTo?.places} campaignId={addTo?.campaignId} onClose={() => setAddTo(null)} />
      <SettingsDialog open={settings} onClose={() => setSettings(false)} />
    </Ctx.Provider>
  );
}
