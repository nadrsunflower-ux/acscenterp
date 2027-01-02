"use client";

// ============================================================
//  연결한 PC — 클로드 코드로 성과를 올리는 PC 이자 심사 AI 를 부르는 PC. 내 PC 연결 · 다시 연결 · 빼기
// ------------------------------------------------------------
//  남의 구독을 얼마나 썼는지는 보이지 않는다. 부를 수 있는지와, 쉬고 있으면 그 까닭만 보인다.
//  열쇠는 연결할 때 한 번만 보인다. 서버에는 지문만 남으므로 잃어버리면 다시 연결한다.
// ============================================================
import { useState, type ReactNode } from "react";
import { Check, Copy, MonitorCheck, MonitorUp } from "lucide-react";
import { Badge, Button, Card, Checkbox, Dialog, EmptyState, Field, Icon, Input, SectionHeader, SegmentedControl, Spinner, cn } from "@/components/neander/ui";
import { fitJosa } from "@/lib/neander/performance/blind";
import { addPc, linkPc, removePc } from "@/lib/neander/performance/client";
import { PC_VERSION, TOOLS, TOOL_LABEL, ableOf, isOn, setupOf, stateText, type Pc, type Tool } from "@/lib/neander/performance/pcs";
import { usePerf } from "./ctx";
import { Note, WIN, Who, useAct, useAsk, when } from "./parts";
import { useGuard } from "./place";

const LABEL_MAX = 30;
/** 클로드 코드에 하는 말 — 화면 여러 곳에서 같게 보인다 */
export const SAY = "이번 주 한 일 성과로 올려줘";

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
      <code className="block select-all break-all font-mono text-[15px] leading-relaxed text-nd-fg">{text}</code>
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
      <p className="text-[16px] leading-relaxed text-nd-fg">
        {os === "win" ? "그 PC에서 시작 단추를 누르고 PowerShell을 열어 아래 한 줄을 붙여 넣습니다." : "그 PC에서 터미널을 열어 아래 한 줄을 붙여 넣습니다."}
        <span className="mt-1 block text-[15px] text-nd-fg-2">{value ? "Node.js 20 이상과 클로드 코드가 있어야 합니다. 클로드 코드가 없으면 먼저 깔고 로그인해 주세요." : "Node.js 20 이상이 있어야 합니다."} node를 찾을 수 없다고 나오면 nodejs.org에서 LTS를 깔고, {os === "win" ? "PowerShell" : "터미널"}을 새로 연 뒤 같은 줄을 다시 붙여 넣으세요.</span>
      </p>
      <Command text={setupOf(value)[os]} once={!!value} />
    </div>
  );
}

const Points = ({ rows }: { rows: string[] }) => (
  <ul className="flex flex-col gap-2 text-[16px] leading-relaxed text-nd-fg-2">
    {rows.map((t) => <li key={t} className="flex gap-2"><Icon icon={Check} size={15} className="mt-[5px] shrink-0 text-nd-fg-3" />{t}</li>)}
  </ul>
);
const TALKS = [
  `「${SAY}」라고 하면 그 PC에서 나눈 클로드 코드 · 코덱스 대화, git 기록, 새로 만든 파일에서 한 일을 찾아 적습니다. 올리기 전에 먼저 보여 줍니다.`,
  "「내가 확인할 성과 보여줘」라고 하면 내 이름이 적힌 성과를 보여 주고, 맞는지 틀린지 내가 한 답만 남깁니다.",
  "찾은 기록은 내 클로드 코드만 봅니다. ERP로는 올리려고 적은 글만 갑니다.",
];
const DOES = [
  "몇 초마다 ERP에 들러, 이름을 가린 글이 와 있으면 그 PC에 로그인된 AI에게 물어 답을 돌려줍니다. 클로드 코드 · 코덱스 · 안티그래비티 가운데 하나만 있어도 됩니다.",
  "따로 돈이 들지 않습니다. 대신 네 사람의 성과를 심사하고 감사하는 데 내 구독의 사용량을 씁니다. 부르기 전에 남은 한도를 먼저 읽고, 97%를 넘겨 썼으면 부르지 않습니다.",
  "한도를 넘기면 돈이 나가는 계정은 아예 부르지 않습니다. 클로드의 「추가 사용」(claude.ai → 설정 → 사용량)을 꺼 두어야 이 PC의 클로드로 심사할 수 있습니다.",
  "AI를 부르려고 클로드와 코덱스의 로그인 정보를 읽습니다. ERP 서버로는 보내지 않습니다. 문서나 사진 같은 다른 파일은 읽지 않고, AI의 도구도 모두 끕니다.",
  "PC를 켜면 저절로 돌고, 꺼지면 다른 사람의 PC가 이어받거나 켜질 때까지 기다립니다.",
];
/** 명령을 돌린 PC 에서 온 소식 한 줄 */
const News = ({ done, wait, children }: { done: boolean; wait: string; children: ReactNode }) => (
  <p role="status" className={cn("flex items-start gap-2 text-[16px] leading-relaxed", done ? "text-nd-success-text" : "text-nd-fg-2")}>
    {done ? <Icon icon={MonitorCheck} size={16} className="mt-[3px] shrink-0" /> : <Spinner size={14} className="mt-1 shrink-0" />}
    <span>{done ? children : wait}</span>
  </p>
);

/** 내 PC 연결. link 를 주면 이미 있는 그 PC 의 클로드 코드를 다시 연결한다 */
export function AddPc({ link, onClose }: { link?: string; onClose: () => void }) {
  const { data, run } = usePerf();
  const old = data.pcs.find((p) => p.id === link);
  const [label, setLabel] = useState("");
  /** 심사기를 켠 적이 없으면 앞에 만든 한 줄을 돌리지 못한 것이다 — 그 줄은 다시 볼 수 없으니 심사기의 열쇠도 새로 받는다 */
  const [judge, setJudge] = useState(!old || (old.judge && !old.at));
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const close = useGuard(false, onClose, busy);
  const [id, asJudge] = key.split(".");
  const pc = key ? data.pcs.find((p) => p.id === id) : undefined;
  const able = TOOLS.filter((t) => pc?.tools[t]?.ok).map((t) => TOOL_LABEL[t]).join(" · ");
  const ready = !!pc?.used && (!asJudge || pc.on);
  const make = async () => {
    setBusy(true);
    const r = await run(() => (old ? linkPc(old.id, judge) : addPc(label.trim() || "내 PC", judge)));
    setBusy(false);
    if (r) setKey(r.key);
  };
  return (
    <Dialog open text="large" className={WIN} onClose={close} closeOnOverlay={false} size="md" title={key ? "이 한 줄을 그 PC에서 돌려 주세요" : old ? `「${old.label}」의 클로드 코드 연결` : "내 PC 연결"}
      description={key ? "열쇠가 들어 있어 지금만 보입니다. 창을 닫으면 다시 볼 수 없습니다. 한 줄은 PC 한 대에서만 쓰고, 다른 PC는 따로 연결해 주세요." : old?.used ? "새 한 줄을 만들면 이 PC에서 지금 쓰고 있는 연결은 끊깁니다. 새 줄을 돌리면 다시 이어집니다." : "한 번만 연결하면 그 PC의 클로드 코드에 말로 시켜 성과를 올리고, 점수를 보고, 확인할 수 있습니다."}
      footer={key ? <Button variant={ready ? "primary" : "secondary"} onClick={close}>{ready ? "마치기" : "닫기"}</Button> : <Button loading={busy} onClick={() => void make()}>{old ? "새 한 줄 만들기" : "연결하기"}</Button>}
    >
      {key ? (
        <div className="flex flex-col gap-4">
          <Setup value={key} />
          <div className="flex flex-col gap-2">
            <News done={!!pc?.used} wait="그 PC에서 소식이 오기를 기다립니다. 이 창을 닫지 마세요.">클로드 코드에 연결됐습니다. 그 PC에서 클로드 코드를 새로 열고 「{SAY}」라고 말해 보세요.</News>
            {!!asJudge && !!pc?.used && <News done={pc.on} wait="이어서 심사기를 깔고 있습니다. 몇 분 걸릴 수 있습니다.">심사기도 돌고 있습니다. {able ? `부를 수 있는 AI: ${able}` : "아직 부를 수 있는 AI가 없습니다. 창을 닫으면 까닭이 보입니다."}</News>}
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          {!old && <Field label="PC 이름" hint="네 사람에게 보이는 이름입니다"><Input value={label} maxLength={LABEL_MAX} placeholder="예: 사무실 데스크톱" onChange={(e) => setLabel(e.target.value)} data-autofocus /></Field>}
          <div>
            <Points rows={TALKS} />
            {!old && <p className="mt-3 text-[15px] leading-relaxed text-nd-fg-2">클로드 코드를 쓰지 않으면 「성과 추가」에 직접 적어도 됩니다. 점수를 매기는 기준은 같습니다.</p>}
          </div>
          {(!old?.judge || !old.on) && (
            <div className="border-t border-nd-line pt-4">
              <Checkbox checked={judge} onChange={(e) => setJudge(e.target.checked)} label={<span className="text-[17px] font-medium">이 PC로 심사도 돕기</span>} />
              <p className="mb-3 mt-1 text-[16px] leading-relaxed text-nd-fg-2">심사는 클로드 · 코덱스 · 안티그래비티 세 AI가 합니다. 네 사람의 켜진 PC를 모두 합쳐 이 가운데 두 AI를 부를 수 있어야 심사가 시작됩니다.{old?.judge && old.at ? " 이 PC의 심사기는 지금 꺼져 있습니다. 체크하면 심사기도 새로 깔고, 그대로 두면 클로드 코드만 다시 연결합니다." : ""}</p>
              {judge && <Points rows={DOES} />}
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}
export function AddPcButton({ variant }: { variant: "primary" | "secondary" }) {
  const { openPc } = usePerf();
  return <Button size="sm" variant={variant} icon={MonitorUp} onClick={() => openPc()}>내 PC 연결</Button>;
}

/** 아직 클로드 코드를 연결하지 않은 사람에게 — 성과는 클로드 코드에서 올린다는 것부터 알린다. 심사를 돕느라 이미 더한 PC 가 있으면 한 대를 또 더하지 않고 그 PC 에 잇는다 */
export function LinkNotice({ toPcs }: { toPcs: () => void }) {
  const { data, me, closed, openPc } = usePerf();
  const mine = data.pcs.filter((p) => p.who === me.id);
  if (closed || mine.some((p) => p.linked && p.used)) return null;
  const action = mine.length > 1 ? <Button size="sm" icon={MonitorUp} onClick={toPcs}>연결할 PC 고르기</Button>
    : mine.length ? <Button size="sm" icon={MonitorUp} onClick={() => openPc(mine[0].id)}>클로드 코드 연결</Button> : <AddPcButton variant="primary" />;
  return (
    <Note tone="info" className="mb-4" action={action}>
      성과는 클로드 코드에서 올립니다. {mine.length === 1 ? `「${mine[0].label}」의 클로드 코드를` : "내 PC를"} 한 번 연결해 두면 「{SAY}」라고 말하는 것으로 끝납니다. 한 일은 그 PC의 기록에서 찾아 적고, 올리기 전에 보여 줍니다.
    </Note>
  );
}

/** 그 PC 에서 돌리는 줄 */
const onPc = (word: "status" | "remove") => `node "$HOME/.neander-judge/app/setup.mjs" ${word}`;
/** 돈이 나갈 수 있어 부르지 않는 까닭과 푸는 법 — 그 PC 의 주인에게만 */
const PAY: Partial<Record<Tool, string>> = {
  claude: "이 클로드 계정은 「추가 사용」이 켜져 있어 한도를 넘기면 돈이 나갈 수 있습니다. 그래서 이 PC의 클로드로는 심사하지 않습니다. claude.ai → 설정 → 사용량에서 끄면 저절로 다시 부릅니다.",
  codex: "이 코덱스 계정은 쓴 만큼 돈이 나가는 요금제입니다. 그래서 이 PC의 코덱스로는 심사하지 않습니다.",
  agy: "이 안티그래비티 계정에는 구독의 한도가 없어 쓴 만큼 돈이 나갈 수 있습니다. 그래서 이 PC의 안티그래비티로는 심사하지 않습니다.",
};
/** 심사를 돕는 PC 의 상태 */
function Judging({ pc }: { pc: Pc }) {
  const { me } = usePerf();
  const old = pc.on && pc.v !== PC_VERSION;
  const login = TOOLS.filter((t) => pc.tools[t]?.why === "login").map((t) => (t === "claude" ? "클로드 코드" : TOOL_LABEL[t]));
  return (
    <>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[15px]">
        <span className="text-nd-fg-2">심사 돕기</span>
        <Badge tone={isOn(pc) ? "success" : old ? "warning" : "neutral"}>{!pc.at ? "아직 켠 적 없음" : isOn(pc) ? "켜짐" : old ? "심사기가 옛것" : "꺼짐"}</Badge>
        {!!pc.at && !pc.on && <span className="text-nd-fg-2">{when(pc.at)}까지 켜져 있었음</span>}
        {isOn(pc) && TOOLS.map((t) => (
          <span key={t} className="flex items-center gap-1.5">
            <span aria-hidden className={cn("h-2 w-2 rounded-full", pc.tools[t]?.ok ? "bg-nd-success" : "bg-nd-fg/20")} />
            <span className="text-nd-fg">{TOOL_LABEL[t]}</span>
            <span className="text-nd-fg-2">{stateText(pc.tools[t])}</span>
          </span>
        ))}
      </div>
      {isOn(pc) && !!login.length && <p className="mt-1.5 text-[15px] leading-relaxed text-nd-fg-2">그 PC에서 {login.join(" · ")}를 열어 한 번 쓰면 다시 부릅니다. 로그인하라고 나오면 로그인해 주세요. 그래도 그대로면 그 PC의 PowerShell(맥은 터미널)에서 <code className="select-all break-all font-mono text-nd-fg-2">{onPc("status")}</code> 를 돌려 주세요. 무엇을 해야 하는지 나옵니다.</p>}
      {isOn(pc) && pc.who === me.id && TOOLS.map((t) => pc.tools[t]?.why === "pay" && PAY[t] && <p key={t} className="mt-1.5 text-[15px] leading-relaxed text-nd-warning-text">{PAY[t]}</p>)}
      {old && <div className="mt-3"><Setup /></div>}
    </>
  );
}
function Row({ pc }: { pc: Pc }) {
  const { execOf, me, openPc } = usePerf();
  const { busy, act } = useAct();
  const confirm = useAsk();
  const mine = pc.who === me.id;
  /** 클로드 코드로 한 번이라도 들른 적이 있나 */
  const live = pc.linked && !!pc.used;
  const remove = async () => {
    const ok = await confirm({
      title: `「${pc.label}」${fitJosa(pc.label, "를")} 뺄까요?`,
      message: `${mine ? "이 PC" : `${execOf(pc.who)?.name} 님의 PC`}에서는 더 성과를 올리거나 심사를 돕지 못합니다. 누가 뺐는지 기록에 남고, 다시 쓰려면 ${mine ? "" : "그 사람이 "}새로 연결해야 합니다.${(pc.at || pc.used) && mine ? ` 그 PC에 깔린 것도 지우려면, 빼기 전에 이 줄을 복사해 그 PC의 PowerShell(맥은 터미널)에서 돌립니다: ${onPc("remove")}` : ""}`,
      confirmLabel: "빼기", tone: "danger",
    });
    if (ok) await act("off", () => removePc(pc.id), `「${pc.label}」${fitJosa(pc.label, "를")} 뺐습니다.`);
  };
  return (
    <li className="py-3.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="min-w-0 text-[17px] font-medium text-nd-fg">{pc.label}</span>
        <Who exec={execOf(pc.who)} className="text-[16px] text-nd-fg-2" />
        <span className="ml-auto flex gap-1">
          {mine && <Button size="sm" variant={live ? "ghost" : "secondary"} onClick={() => openPc(pc.id)}>{live ? "다시 연결" : "클로드 코드 연결"}</Button>}
          <Button size="sm" variant="ghost" loading={busy === "off"} onClick={() => void remove()}>빼기</Button>
        </span>
      </div>
      <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[15px]">
        <span className="text-nd-fg-2">성과 올리기</span>
        <Badge tone={live ? "success" : "neutral"}>{live ? "클로드 코드 연결됨" : "연결 안 됨"}</Badge>
        {live && mine && <span className="text-nd-fg-2">{when(pc.used)}에 씀</span>}
        {!live && pc.linked && <span className="text-nd-fg-2">만든 한 줄을 아직 그 PC에서 돌리지 않음</span>}
      </p>
      {pc.judge && <Judging pc={pc} />}
    </li>
  );
}

export function JudgePcs() {
  const { data, me } = usePerf();
  const { pcs } = data;
  /** 혼자서도 셋을 모두 부를 수 있는 사람 — 셋이 넘어야 심사 셋이 늘 서로 다른 사람에게 간다 */
  const whole = data.execs.filter((e) => TOOLS.every((t) => ableOf(pcs, t, e.id).length)).length;
  return (
    <Card className="sm:px-7">
      <SectionHeader title="연결한 PC" action={<AddPcButton variant={pcs.some((p) => p.who === me.id) ? "secondary" : "primary"} />} />
      <p className="text-[16px] leading-relaxed text-nd-fg-2">성과는 여기 연결한 PC의 클로드 코드에서 올립니다. 심사도 서버가 아니라 이 PC들에서, 임원이 이미 내고 있는 AI 구독으로 부릅니다. 따로 드는 돈은 없고, 어느 심사를 누구의 PC가 답했는지는 성과마다 남습니다.</p>
      {pcs.length ? <ul className="mt-2 flex flex-col divide-y divide-nd-line">{pcs.map((p) => <Row key={p.id} pc={p} />)}</ul> : <EmptyState compact title="아직 연결한 PC가 없습니다" description="내 PC를 연결하면 클로드 코드로 성과를 올릴 수 있고, 심사도 시작됩니다." />}
      {pcs.some(isOn) && whole < Math.min(3, data.execs.length) && <p className="mt-3 text-[16px] leading-relaxed text-nd-fg-2">세 사람 이상이 저마다 세 AI를 모두 부를 수 있게 켜 두면, 한 성과의 세 심사가 서로 다른 사람의 PC에서 나옵니다. 모자라면 한 사람의 PC가 두세 가지를 맡습니다.</p>}
    </Card>
  );
}
