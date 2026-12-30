"use client";

// ============================================================
//  메일 수신거부 — 로그인 없이 링크로 여는 화면 (Providers 의 isPublicPath)
// ------------------------------------------------------------
//  열기만 해서는 처리하지 않는다. 버튼 한 번이면 끝난다. 받는 사람은 가린 주소로만 보인다.
//  안내는 한글과 영문 둘 다 (정보통신망법 안내서 49~50쪽).
// ============================================================
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { CircleCheck, Link2Off, MailX } from "lucide-react";
import { Button, Icon, Spinner } from "@/components/neander/ui";

const API = "/api/neander/outreach/unsubscribe";

export default function UnsubscribePage() {
  const { token } = useParams<{ token: string }>();
  const [info, setInfo] = useState<{ masked: string; done: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const call = async (init?: RequestInit) => {
    const res = await fetch(init ? API : `${API}?token=${encodeURIComponent(token)}`, { cache: "no-store", ...init });
    const body = (await res.json().catch(() => ({}))) as { masked: string; done: boolean; error?: string };
    if (!res.ok) throw new Error(body.error || "열지 못했습니다. / Could not open this page.");
    setInfo(body);
  };
  useEffect(() => {
    call().catch((e) => setError(e instanceof Error ? e.message : "열지 못했습니다."));
    // 토큰은 화면마다 하나
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await call({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) });
    } catch (e) {
      setError(e instanceof Error ? e.message : "처리하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main data-nd-text="comfortable" className="flex min-h-screen items-center justify-center bg-nd-page px-4 py-10">
      <div className="nd-surface w-full max-w-md rounded-nd-lg px-6 py-8 text-center">
        {!info && !error ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : !info ? (
          <>
            <Icon icon={Link2Off} size={30} className="mx-auto mb-3 text-nd-fg-3" />
            <h1 className="text-[20px] font-semibold text-nd-fg">링크를 열 수 없습니다</h1>
            <p role="alert" className="mt-3 text-[15px] leading-relaxed text-nd-fg-2">{error}</p>
          </>
        ) : info.done ? (
          <div role="status">
            <Icon icon={CircleCheck} size={34} className="mx-auto mb-3 text-nd-success" />
            <h1 className="text-[20px] font-semibold text-nd-fg">수신거부했습니다</h1>
            <p className="mt-3 text-[15px] leading-relaxed text-nd-fg-2">{info.masked} 주소로 더는 안내 메일을 보내지 않습니다.</p>
            <p lang="en" className="mt-4 text-[14px] leading-relaxed text-nd-fg-2">You have been unsubscribed. We will no longer send promotional emails to this address.</p>
          </div>
        ) : (
          <>
            <Icon icon={MailX} size={32} className="mx-auto mb-3 text-nd-fg-2" />
            <h1 className="text-[20px] font-semibold text-nd-fg">네안데르 안내 메일 수신거부</h1>
            <p className="mt-3 text-[15px] leading-relaxed text-nd-fg-2">아래 버튼을 누르면 {info.masked} 주소로 더는 안내 메일을 보내지 않습니다.</p>
            <p lang="en" className="mt-2 text-[14px] leading-relaxed text-nd-fg-2">Press the button below to stop receiving promotional emails from NEANDER.</p>
            <Button size="lg" className="mt-6 w-full" onClick={submit} disabled={busy}>{busy ? "처리하는 중… / Processing…" : "수신거부 / Unsubscribe"}</Button>
            {error && <p role="alert" className="mt-3 text-[14px] text-nd-danger-text">{error}</p>}
          </>
        )}
      </div>
    </main>
  );
}
