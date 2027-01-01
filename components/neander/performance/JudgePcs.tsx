"use client";

// ============================================================
//  심사 AI 를 부르는 PC — 누구의 PC 가 켜져 있고 무엇을 부를 수 있는지, 내 PC 더하기 · 빼기
// ------------------------------------------------------------
//  남의 구독을 얼마나 썼는지는 보이지 않는다. 부를 수 있는지와, 쉬고 있으면 그 까닭만 보인다.
//  열쇠는 더할 때 한 번만 보인다. 서버에는 지문만 남으므로 잃어버리면 빼고 다시 더한다.
// ============================================================
import { useState } from "react";
import { Check, Copy, MonitorCheck, Plus } from "lucide-react";
import { Badge, Button, Card, Dialog, EmptyState, Field, Icon, InlineNotice, Input, SectionHeader, SegmentedControl, Spinner, cn } from "@/components/neander/ui";
import { fitJosa } from "@/lib/neander/performance/blind";
import { addPc, removePc } from "@/lib/neander/performance/client";
import { PC_VERSION, TOOLS, TOOL_LABEL, ableOf, isOn, setupOf, stateText, type Pc, type Tool } from "@/lib/neander/performance/pcs";
import { usePerf } from "./ctx";
import { KEEP, Who, useAct, useAsk, when } from "./parts";
import { useGuard } from "./place";

const LABEL_MAX = 30;

/** 붙여 넣을 한 줄. once 는 이 창에서만 볼 수 있는 것 — 닫기 전에 복사하도록 단추를 앞세운다 */
function Command({ text, once }: { text: string; once: boolean }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2_000);
    } catch {
      // 복사가 막힌 창에서는 글을 직접 골라 복사한다
    }
  };
  return (
    <div className="rounded-nd-md border border-nd-border bg-nd-sunken p-3">
      <code className="block select-all break-all font-mono text-[13px] leading-relaxed text-nd-fg">{text}</code>
      <div className="mt-2 flex justify-end"><Button size="sm" variant={once ? "primary" : "secondary"} icon={copied ? Check : Copy} onClick={() => void copy()}>{copied ? "복사함" : "복사"}</Button></div>
    </div>
  );
}
/** 윈도와 맥의 설치 명령. 열쇠가 없으면 있던 열쇠로 새 판만 다시 깐다 */
function Setup({ value }: { value?: string }) {
  const [os, setOs] = useState<"win" | "mac">(() => (typeof navigator !== "undefined" && /mac/i.test(navigator.platform) ? "mac" : "win"));
  return (
    <div className="flex flex-col gap-3">
      <SegmentedControl ariaLabel="PC 종류" value={os} onChange={setOs} options={[{ value: "win", label: "윈도" }, { value: "mac", label: "맥" }]} />
      <p className="text-[14px] leading-relaxed text-nd-fg">
        {os === "win" ? "그 PC에서 시작 단추를 누르고 PowerShell을 열어 아래 한 줄을 붙여 넣습니다." : "그 PC에서 터미널을 열어 아래 한 줄을 붙여 넣습니다."}
        <span className="mt-1 block text-[13px] text-nd-fg-3">Node.js 20 이상이 있어야 합니다. node를 찾을 수 없다고 나오면 nodejs.org에서 LTS를 깔고, {os === "win" ? "PowerShell" : "터미널"}을 새로 연 뒤 같은 줄을 다시 붙여 넣으세요.</span>
      </p>
      <Command text={setupOf(value)[os]} once={!!value} />
    </div>
  );
}

const DOES = [
  "몇 초마다 ERP에 들러, 이름을 가린 글이 와 있으면 그 PC에 로그인된 AI에게 물어 답을 돌려줍니다.",
  "따로 돈이 들지 않습니다. 대신 네 사람의 성과를 심사하고 감사하는 데 내 구독의 사용량을 씁니다. 부르기 전에 남은 한도를 먼저 읽고, 90%를 넘겨 썼으면 부르지 않습니다. 다른 사람의 PC도 켜져 있으면 나눠 맡습니다.",
  "한도를 넘기면 돈이 나가는 계정은 아예 부르지 않습니다. 클로드의 「추가 사용」(claude.ai → 설정 → 사용량)을 꺼 두어야 이 PC의 클로드로 심사할 수 있습니다.",
  "AI를 부르려고 클로드와 코덱스의 로그인 정보를 읽습니다. ERP 서버로는 보내지 않습니다. 문서나 사진 같은 다른 파일은 읽지 않고, AI의 도구도 모두 끕니다.",
  "PC를 켜면 저절로 돌고, 꺼지면 다른 사람의 PC가 이어받거나 켜질 때까지 기다립니다.",
];
export function AddPc({ onClose }: { onClose: () => void }) {
  const { data, run } = usePerf();
  const [label, setLabel] = useState("");
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const close = useGuard(false, onClose, busy);
  const pc = key ? data.pcs.find((p) => p.id === key.split(".")[0]) : undefined;
  const able = TOOLS.filter((t) => pc?.tools[t]?.ok).map((t) => TOOL_LABEL[t]).join(" · ");
  const add = async () => {
    setBusy(true);
    const r = await run(() => addPc(label.trim() || "내 PC"));
    setBusy(false);
    if (r) setKey(r.key);
  };
  return (
    <Dialog open className={KEEP} onClose={close} closeOnOverlay={false} size="md" title={key ? "이 한 줄을 그 PC에서 돌려 주세요" : "내 PC로 심사 AI 부르기"}
      description={key ? "열쇠가 들어 있어 지금만 보입니다. 창을 닫으면 다시 볼 수 없으니, 잃어버리면 빼고 다시 더해 주세요. 한 줄은 PC 한 대에서만 씁니다. 다른 PC는 따로 더해 주세요." : "클로드 코드 · 코덱스 · 안티그래비티 가운데 하나라도 로그인해 둔 PC면 됩니다. 켜진 PC를 모두 합쳐 셋 가운데 둘을 부를 수 있으면 심사가 시작됩니다."}
      footer={key ? <Button variant={pc?.on ? "primary" : "secondary"} onClick={close}>{pc?.on ? "마치기" : "닫기"}</Button> : <Button loading={busy} onClick={() => void add()}>더하기</Button>}
    >
      {key ? (
        <div className="flex flex-col gap-4">
          <Setup value={key} />
          <p role="status" className={cn("flex items-center gap-2 text-[14px]", pc?.on ? "text-nd-success-text" : "text-nd-fg-2")}>
            {pc?.on ? <><Icon icon={MonitorCheck} size={16} />「{pc.label}」에서 심사기가 돌고 있습니다. {able ? `부를 수 있는 AI: ${able}` : "아직 부를 수 있는 AI가 없습니다. 창을 닫으면 까닭이 보입니다."}</> : <><Spinner size={14} className="shrink-0" />그 PC에서 소식이 오기를 기다립니다. 몇 분 걸릴 수 있으니 이 창을 닫지 마세요.</>}
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          <Field label="PC 이름" hint="네 사람에게 보이는 이름입니다"><Input value={label} maxLength={LABEL_MAX} placeholder="예: 사무실 데스크톱" onChange={(e) => setLabel(e.target.value)} data-autofocus /></Field>
          <ul className="flex flex-col gap-2 text-[14px] leading-relaxed text-nd-fg-2">
            {DOES.map((t) => <li key={t} className="flex gap-2"><Icon icon={Check} size={15} className="mt-[5px] shrink-0 text-nd-fg-3" />{t}</li>)}
          </ul>
        </div>
      )}
    </Dialog>
  );
}
export function AddPcButton({ variant }: { variant: "primary" | "secondary" }) {
  const { openPc } = usePerf();
  return <Button size="sm" variant={variant} icon={Plus} onClick={openPc}>내 PC 더하기</Button>;
}

/** 그 PC 에서 돌리는 줄 */
const onPc = (word: "status" | "remove") => `node "$HOME/.neander-judge/app/setup.mjs" ${word}`;
/** 돈이 나갈 수 있어 부르지 않는 까닭과 푸는 법 — 그 PC 의 주인에게만 */
const PAY: Partial<Record<Tool, string>> = {
  claude: "이 클로드 계정은 「추가 사용」이 켜져 있어 한도를 넘기면 돈이 나갈 수 있습니다. 그래서 이 PC의 클로드로는 심사하지 않습니다. claude.ai → 설정 → 사용량에서 끄면 저절로 다시 부릅니다.",
  codex: "이 코덱스 계정은 쓴 만큼 돈이 나가는 요금제입니다. 그래서 이 PC의 코덱스로는 심사하지 않습니다.",
  agy: "이 안티그래비티 계정에는 구독의 한도가 없어 쓴 만큼 돈이 나갈 수 있습니다. 그래서 이 PC의 안티그래비티로는 심사하지 않습니다.",
};
function Row({ pc }: { pc: Pc }) {
  const { execOf, me } = usePerf();
  const { busy, act } = useAct();
  const confirm = useAsk();
  const old = pc.on && pc.v !== PC_VERSION;
  const remove = async () => {
    const mine = pc.who === me.id;
    const ok = await confirm({
      title: `「${pc.label}」${fitJosa(pc.label, "를")} 뺄까요?`,
      message: `${mine ? "이 PC" : `${execOf(pc.who)?.name} 님의 PC`}로는 더 심사하지 않습니다. 누가 뺐는지 기록에 남고, 다시 쓰려면 ${mine ? "" : "그 사람이 "}새로 더해야 합니다.${pc.at && mine ? ` 그 PC에 깔린 심사기도 지우려면, 빼기 전에 이 줄을 복사해 그 PC의 PowerShell(맥은 터미널)에서 돌립니다: ${onPc("remove")}` : ""}`,
      confirmLabel: "빼기", tone: "danger",
    });
    if (ok) await act("off", () => removePc(pc.id), `「${pc.label}」${fitJosa(pc.label, "를")} 뺐습니다.`);
  };
  const login = TOOLS.filter((t) => pc.tools[t]?.why === "login").map((t) => (t === "claude" ? "클로드 코드" : TOOL_LABEL[t]));
  return (
    <li className="py-3.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="min-w-0 text-[15px] font-medium text-nd-fg">{pc.label}</span>
        <Who exec={execOf(pc.who)} className="text-[14px] text-nd-fg-2" />
        <Badge tone={isOn(pc) ? "success" : old ? "warning" : "neutral"}>{!pc.at ? "아직 켠 적 없음" : isOn(pc) ? "켜짐" : old ? "심사기가 옛것" : "꺼짐"}</Badge>
        {!!pc.at && !pc.on && <span className="text-[13px] text-nd-fg-3">{when(pc.at)}까지 켜져 있었음</span>}
        <Button size="sm" variant="ghost" className="ml-auto" loading={busy === "off"} onClick={() => void remove()}>빼기</Button>
      </div>
      {isOn(pc) && (
        <ul className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1 text-[13px]">
          {TOOLS.map((t) => (
            <li key={t} className="flex items-center gap-1.5">
              <span aria-hidden className={cn("h-2 w-2 rounded-full", pc.tools[t]?.ok ? "bg-nd-success" : "bg-nd-fg/20")} />
              <span className="text-nd-fg">{TOOL_LABEL[t]}</span>
              <span className="text-nd-fg-3">{stateText(pc.tools[t])}</span>
            </li>
          ))}
        </ul>
      )}
      {isOn(pc) && !!login.length && <p className="mt-1.5 text-[13px] leading-relaxed text-nd-fg-3">그 PC에서 {login.join(" · ")}를 열어 한 번 쓰면 다시 부릅니다. 로그인하라고 나오면 로그인해 주세요. 그래도 그대로면 그 PC의 PowerShell(맥은 터미널)에서 <code className="select-all break-all font-mono text-nd-fg-2">{onPc("status")}</code> 를 돌려 주세요. 무엇을 해야 하는지 나옵니다.</p>}
      {isOn(pc) && pc.who === me.id && TOOLS.map((t) => pc.tools[t]?.why === "pay" && PAY[t] && <p key={t} className="mt-1.5 text-[13px] leading-relaxed text-nd-warning-text">{PAY[t]}</p>)}
      {old && <div className="mt-3"><Setup /></div>}
    </li>
  );
}

export function JudgePcs() {
  const { data, me } = usePerf();
  const { pcs } = data;
  /** 혼자서도 셋을 모두 부를 수 있는 사람 — 셋이 넘어야 심사 셋이 늘 서로 다른 사람에게 간다 */
  const whole = data.execs.filter((e) => TOOLS.every((t) => ableOf(pcs, t, e.id).length)).length;
  return (
    <Card>
      <SectionHeader size="lg" title="심사 AI를 부르는 PC" action={<AddPcButton variant={pcs.some((p) => p.who === me.id) ? "secondary" : "primary"} />} />
      <p className="text-[14px] leading-relaxed text-nd-fg-2">심사에는 따로 돈이 들지 않습니다. 임원이 이미 내고 있는 AI 구독으로, 켜져 있는 PC에서 부릅니다. 어느 심사를 누구의 PC가 답했는지는 성과마다 남습니다.</p>
      {pcs.length ? <ul className="mt-2 flex flex-col divide-y divide-nd-line">{pcs.map((p) => <Row key={p.id} pc={p} />)}</ul> : <EmptyState compact title="아직 더한 PC가 없습니다" description="클로드 · 코덱스 · 안티그래비티 가운데 둘을 부를 수 있게 되면 줄에 선 심사가 시작됩니다." />}
      {pcs.some(isOn) && whole < Math.min(3, data.execs.length) && <InlineNotice tone="neutral" className="mt-2">세 사람 이상이 저마다 셋을 모두 부를 수 있게 켜 두면 심사 셋이 모두 다른 사람의 PC에서 나옵니다. 모자라면 한 사람이 둘이나 셋을 맡을 수 있습니다.</InlineNotice>}
    </Card>
  );
}
