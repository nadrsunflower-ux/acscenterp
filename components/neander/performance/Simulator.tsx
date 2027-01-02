"use client";

// ============================================================
//  직접 해 보기 — 나눠 올리기 · 조금씩 더하기 · 금액만 크게 적기
// ------------------------------------------------------------
//  이 화면의 숫자는 성과를 매길 때 쓰는 그 계산식(engine)이 바로 낸 값이다.
// ============================================================
import { useId, useState, type ReactNode } from "react";
import { Card, SectionHeader, SegmentedControl, cn } from "@/components/neander/ui";
import { claimPoints, growPoints, splitPoints } from "@/lib/neander/performance/sim";
import { pct, pts } from "./parts";

type Mode = "split" | "grow" | "claim";
const man = (n: number) => (n >= 1e8 ? `${(n / 1e8).toLocaleString("ko-KR", { maximumFractionDigits: 1 })}억 원` : `${Math.round(n / 1e4).toLocaleString("ko-KR")}만 원`);

export function Simulator() {
  const [mode, setMode] = useState<Mode>("split");
  return (
    <Card className="sm:px-7">
      <SectionHeader title="직접 해 보기" hint="점수를 매길 때 쓰는 계산식을 그대로 돌립니다" />
      <div className="nd-scroll -mx-1 mb-5 overflow-x-auto px-1">
        <SegmentedControl<Mode> ariaLabel="해 볼 경우" value={mode} onChange={setMode} options={[{ value: "split", label: "나눠 올리면" }, { value: "grow", label: "조금씩 더하면" }, { value: "claim", label: "금액만 크게 적으면" }]} />
      </div>
      {mode === "split" ? <Split /> : mode === "grow" ? <Grow /> : <Claim />}
    </Card>
  );
}

function Split() {
  const [worth, setWorth] = useState(3_000_000);
  const [parts, setParts] = useState(3);
  const one = splitPoints(worth, 1, "same");
  const same = splitPoints(worth, parts, "same");
  const renamed = splitPoints(worth, parts, "renamed");
  return (
    <Case
      controls={<>
        <Slide label="밖에 맡기면 드는 값" value={worth} min={1_000_000} max={30_000_000} step={500_000} show={man(worth)} onChange={setWorth} />
        <Slide label="몇 번에 나눠 올리나" value={parts} min={2} max={10} step={1} show={`${parts}번`} onChange={setParts} />
      </>}
      bars={[
        { label: "한 번에 올림", value: one },
        { label: `같은 묶음 이름으로 ${parts}번`, value: same },
        { label: `이름을 바꿔 ${parts}번 (감사 전)`, value: renamed, soft: true },
        { label: "감사가 묶은 뒤", value: splitPoints(worth, parts, "audited") },
      ]}
      say={`${parts}번에 나눠 올려도 점수는 한 번에 올린 것과 거의 같습니다. ${renamed > same * 1.15 ? `이름을 바꿔 다른 일처럼 올리면 잠깐 ${(renamed / one).toFixed(1)}배로 보이지만, 감사가 같은 일로 묶으면 제자리로 돌아옵니다.` : "이름을 바꿔도 마찬가지입니다. 한두 시간짜리 일은 같은 사람 것끼리 모아서 잽니다."}`}
      note="품질과 단계는 모두 같다고 놓고 셌습니다. 심사는 크기를 여덟 칸 가운데 하나로 고르므로 실제로는 조금 다를 수 있습니다."
    />
  );
}

function Grow() {
  const [before, setBefore] = useState(160_000);
  const [added, setAdded] = useState(1_000);
  const [times, setTimes] = useState(3);
  const whole = growPoints(0, before);
  const once = growPoints(before, added);
  const all = growPoints(before, added * times);
  const each = growPoints(before, added, times);
  const n = (v: number) => v.toLocaleString("ko-KR");
  return (
    <Case
      controls={<>
        <Slide label="이미 있던 문항" value={before} min={10_000} max={300_000} step={10_000} show={`${n(before)}개`} onChange={setBefore} />
        <Slide label="한 번에 더하는 문항" value={added} min={500} max={50_000} step={500} show={`${n(added)}개`} onChange={setAdded} />
        <Slide label="몇 번 더하나" value={times} min={1} max={10} step={1} show={`${times}번`} onChange={setTimes} />
      </>}
      bars={[
        { label: `처음 ${n(before)}개를 만들 때`, value: whole },
        { label: `${n(added)}개를 한 번 더함`, value: once },
        { label: `${times}번 더해 저마다 올림`, value: each },
        { label: `${n(added * times)}개를 한꺼번에 올림`, value: all },
      ]}
      say={`${n(added)}개를 더한 점수는 처음 만들 때의 ${pct(once / whole)}입니다. ${times}번에 나눠 올려도 한꺼번에 올린 것과 점수가 같습니다.`}
      note="실제 크기는 심사 셋이 정합니다. 여기서는 16만 개를 만든 일을 크기 10점으로 놓고 셌습니다."
    />
  );
}

/** 금액 눈금 — 100만 원에서 20억 원까지 곱으로 벌어진다 */
const AMOUNTS = [1e6, 2e6, 3e6, 5e6, 1e7, 2e7, 3e7, 5e7, 1e8, 2e8, 3e8, 5e8, 1e9, 2e9];
function Claim() {
  const [k, setK] = useState(AMOUNTS.indexOf(1e9));
  const net = AMOUNTS[k];
  return (
    <Case
      controls={<Slide label="적은 금액 (남는 돈)" value={k} min={0} max={AMOUNTS.length - 1} step={1} show={man(net)} onChange={setK} />}
      bars={[
        { label: `계약이 장부에 있는 ${man(net)}`, value: claimPoints(net, true) },
        { label: `말로만 적은 ${man(net)}`, value: claimPoints(net, false) },
        { label: "견주기: 장부에 있는 300만 원", value: claimPoints(3_000_000, true), soft: true },
      ]}
      say="계약이 확인되기 전에는 금액으로 재지 않고, 제안과 협의에 든 일의 크기만큼만 셉니다. 금액을 더 크게 적어도 점수는 그대로입니다."
      note="말로만 적은 쪽은 제안서 한 벌을 보낸 일로 놓고 셌습니다. 계약 쪽은 아직 일을 시작하지 않은 때의 점수이고, 수행과 입금이 끝나면 두 배가 됩니다."
    />
  );
}

interface Bar {
  label: string;
  value: number;
  soft?: boolean;
}
function Case({ controls, bars, say, note }: { controls: ReactNode; bars: Bar[]; say: string; note?: string }) {
  const top = Math.max(...bars.map((b) => b.value), 1e-9);
  return (
    <div className="grid gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,300px)_minmax(0,1fr)]">
      <div className="flex flex-col gap-5">{controls}</div>
      <div className="min-w-0">
        <ul className="flex flex-col gap-3.5">
          {bars.map((b) => (
            <li key={b.label}>
              <span className="mb-1 flex items-baseline justify-between gap-3 text-[16px]"><span className="min-w-0 text-nd-fg">{b.label}</span><span className="nd-num shrink-0 text-[17px] font-bold text-nd-fg">{pts(b.value)}</span></span>
              <span className="block h-2.5 rounded-[4px] bg-nd-fg/[.06]"><span className={cn("block h-full min-w-[2px] rounded-[4px] transition-[width] duration-300 ease-nd motion-reduce:transition-none", b.soft ? "bg-nd-fg/30" : "bg-nd-accent")} style={{ width: `${(b.value / top) * 100}%` }} /></span>
            </li>
          ))}
        </ul>
        <p aria-live="polite" className="mt-6 text-[17px] font-bold leading-relaxed text-nd-fg">{say}</p>
        {note && <p className="mt-1.5 text-[15px] leading-relaxed text-nd-fg-2">{note}</p>}
      </div>
    </div>
  );
}

function Slide({ label, value, min, max, step, show, onChange }: { label: string; value: number; min: number; max: number; step: number; show: string; onChange: (v: number) => void }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-2 flex items-baseline justify-between gap-3 text-[16px]"><span className="text-nd-fg">{label}</span><span className="nd-num text-[17px] font-bold text-nd-fg">{show}</span></label>
      <input id={id} type="range" min={min} max={max} step={step} value={value} aria-valuetext={show} onChange={(e) => onChange(Number(e.target.value))} className="h-6 w-full cursor-pointer accent-nd-accent" />
    </div>
  );
}
