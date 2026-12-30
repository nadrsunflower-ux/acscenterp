"use client";

import { useState, type FormEvent } from "react";
import { LogOut } from "lucide-react";
import { GL_SITE } from "@/lib/neander/shorts/hub/sites";
import { hubFetch, useWork } from "./WorkProvider";

/** 일정이 들어갈 자리에 불러오는 중 · 업체 관리 로그인 · 오류를 보여 준다 */
export function Gate() {
  const { status, error, reload } = useWork();
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState<string>();

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setWrong(undefined);
    try {
      const res = await hubFetch("login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: f.get("name"), password: f.get("password") }),
      });
      if (res.ok) await reload();
      else setWrong((await res.json().catch(() => null))?.error ?? "로그인하지 못했습니다. 잠시 뒤 다시 해 주세요.");
    } catch {
      setWrong("인터넷 연결을 확인해 주세요.");
    }
    setBusy(false);
  }

  if (status === "error") {
    return (
      <div className="gate">
        <p role="alert">{error}</p>
        <button className="btn dark" onClick={() => void reload()}>
          다시 불러오기
        </button>
      </div>
    );
  }
  if (status !== "login") {
    return (
      <div className="gate">
        <p role="status">일정을 불러오는 중입니다</p>
      </div>
    );
  }
  return (
    <div className="gate">
      <form onSubmit={submit}>
        <h3>로그인하면 일정이 보입니다</h3>
        <p>GL AI STUDIO 업체 관리 사이트의 이름과 비밀번호를 그대로 쓰세요.</p>
        <label>
          이름
          <input name="name" autoComplete="username" required />
        </label>
        <label>
          비밀번호
          <input name="password" type="password" autoComplete="current-password" required />
        </label>
        {wrong && (
          <p className="warn" role="alert">
            {wrong}
          </p>
        )}
        <button className="btn dark" disabled={busy}>
          {busy ? "확인하는 중" : "로그인"}
        </button>
        <p className="small">
          계정이 없으면 관리자에게 <a href={`${GL_SITE}/team`} target="_blank" rel="noopener">업체 관리 사이트의 팀원 화면</a>에서 초대 링크를 받아 주세요.
        </p>
      </form>
    </div>
  );
}

/** 업체 관리 사이트 계정 이름 · 그 로그인만 풀기 (ERP 로그인은 그대로) */
export function GlAccount() {
  const { work, reload } = useWork();
  if (!work) return null;
  async function logout() {
    await hubFetch("logout", { method: "POST" }).catch(() => null);
    await reload();
  }
  return (
    <button className="who" onClick={() => void logout()} title="업체 관리 사이트 로그아웃" aria-label={`업체 관리 사이트 ${work.me} 로그아웃`}>
      업체 관리 · {work.me}
      <LogOut size={15} aria-hidden="true" />
    </button>
  );
}
