"use client";

import { useEffect, useState } from "react";
import { ChevronRight, ExternalLink, Pencil, Plus, Trash2, Users } from "lucide-react";
import { useAppData } from "@/components/neander/app-data";
import { addMember, updateMember, deleteMember } from "@/lib/neander/db/members";
import { emptyToUndef } from "@/lib/neander/db/helpers";
import { linkHost, normalizeLinkUrl } from "@/lib/neander/prep-docs";
import {
  Badge,
  Button,
  buttonClass,
  Card,
  Field,
  Icon,
  Input,
  PageHeader,
  EmptyState,
  MemberAvatar,
  AvatarPicker,
  ColorPalette,
  AVATAR_PALETTE as PALETTE,
  useConfirm,
  useToast,
  cn,
} from "@/components/neander/ui";
import type { Member } from "@/lib/neander/types";

export default function MembersPage() {
  const { members, currentMember } = useAppData();
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [email, setEmail] = useState("");
  const [color, setColor] = useState(PALETTE[0]);
  const [avatar, setAvatar] = useState("");
  const [showStyle, setShowStyle] = useState(false);
  const [saving, setSaving] = useState(false);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      await addMember({
        name: name.trim(),
        role: emptyToUndef(role),
        email: emptyToUndef(email)?.toLowerCase(),
        color,
        avatar: emptyToUndef(avatar),
      });
      setName("");
      setRole("");
      setEmail("");
      setColor(PALETTE[0]);
      setAvatar("");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col">
      <PageHeader
        title="팀원 관리"
        description="구성원을 등록합니다. Google 이메일을 입력하면 그 계정으로 로그인 시 이 팀원으로 연결됩니다."
        actions={
          // 휴대폰에선 팀원 카드가 먼저 나오고 추가 폼은 아래로 내려간다 — 바로 가는 단추
          <a href="#member-form" className={buttonClass("primary", "md", "sm:hidden")}>
            <Icon icon={Plus} size={16} />
            팀원 추가
          </a>
        }
      />

      {/* 추가 폼 — 넓은 화면은 위, 휴대폰은 카드 아래 */}
      <Card
        id="member-form"
        className="order-2 mt-6 scroll-mt-[calc(var(--nd-topbar-h)+12px)] sm:order-none sm:mb-6 sm:mt-0"
      >
        <h2 className="mb-4 text-nd-section text-nd-fg">팀원 추가</h2>
        <form onSubmit={handleAdd} className="flex flex-col gap-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-nowrap sm:items-end sm:gap-3">
            <Field label="이름" required className="min-w-0 sm:flex-[2]">
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="예: 김주연"
              />
            </Field>
            <Field label="Google 이메일 · 선택" className="min-w-0 sm:flex-[3]">
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="예: name@gmail.com"
              />
            </Field>
            <Field label="역할 · 선택" className="min-w-0 sm:flex-[2]">
              <Input
                value={role}
                onChange={(e) => setRole(e.target.value)}
                placeholder="예: 영업, 디자인"
              />
            </Field>
            <Button type="submit" loading={saving} disabled={!name.trim()} className="w-full sm:w-auto">
              {saving ? "추가 중…" : "추가하기"}
            </Button>
          </div>

          {/* 색상·캐릭터 (접이식, 기본 접힘) */}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setShowStyle((v) => !v)}
            aria-expanded={showStyle}
            aria-controls="member-style-panel"
            className="self-start"
          >
            색상·캐릭터 설정
            <Icon
              icon={ChevronRight}
              size={14}
              className={cn("transition-transform duration-nd-fast", showStyle && "rotate-90")}
            />
          </Button>
          {showStyle && (
            <div id="member-style-panel" className="flex flex-wrap gap-8 rounded-nd-md bg-nd-sunken p-4">
              <Field label="색상">
                <ColorPalette value={color} onChange={setColor} />
              </Field>
              <Field label="캐릭터" hint="없으면 이름 첫 글자">
                <AvatarPicker value={avatar} onChange={setAvatar} />
              </Field>
            </div>
          )}
        </form>
      </Card>

      {/* 캐릭터 카드 (그리드 정렬) */}
      {members.length === 0 ? (
        <div className="order-1 sm:order-none">
          <EmptyState icon={Users} title="등록된 팀원이 없습니다" description="「팀원 추가」 에서 등록하세요." />
        </div>
      ) : (
        <div className="order-1 grid grid-cols-2 items-start gap-4 sm:order-none sm:grid-cols-3 lg:grid-cols-4">
          {members.map((m) => (
            <MemberCard key={m.id} member={m} isMe={m.id === currentMember?.id} />
          ))}
        </div>
      )}
    </div>
  );
}

function MemberCard({ member, isMe }: { member: Member; isMe: boolean }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(member.name);
  const [role, setRole] = useState(member.role ?? "");
  const [email, setEmail] = useState(member.email ?? "");
  const [color, setColor] = useState(member.color ?? PALETTE[0]);
  const [avatar, setAvatar] = useState(member.avatar ?? "");
  const [prepUrl, setPrepUrl] = useState(member.prepUrl ?? "");
  const [busy, setBusy] = useState(false);

  // 원격 변경(onSnapshot)이 prop으로 내려오면 표시값 동기화 (편집 중이 아닐 때)
  useEffect(() => {
    if (editing) return;
    setName(member.name);
    setRole(member.role ?? "");
    setEmail(member.email ?? "");
    setColor(member.color ?? PALETTE[0]);
    setAvatar(member.avatar ?? "");
    setPrepUrl(member.prepUrl ?? "");
  }, [member.name, member.role, member.email, member.color, member.avatar, member.prepUrl, editing]);

  async function save() {
    if (!name.trim()) {
      toast.error("이름을 입력하세요.");
      return;
    }
    setBusy(true);
    try {
      await updateMember(member.id, {
        name: name.trim(),
        role: emptyToUndef(role),
        email: emptyToUndef(email)?.toLowerCase(),
        color,
        avatar: emptyToUndef(avatar),
        prepUrl: prepUrl.trim() ? normalizeLinkUrl(prepUrl) : undefined,
      });
      setEditing(false);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (
      !(await confirm({
        title: `'${member.name}' 팀원을 삭제할까요?`,
        confirmLabel: "삭제",
        tone: "danger",
      }))
    )
      return;
    setBusy(true);
    try {
      await deleteMember(member.id);
    } finally {
      setBusy(false);
    }
  }

  // ---- 편집 모드 ----
  if (editing) {
    return (
      <Card padding="sm" className="flex w-full flex-col gap-3 ring-2 ring-nd-accent/60">
        <div className="flex flex-col gap-3">
          <Field label="이름" required>
            <Input size="sm" value={name} onChange={(e) => setName(e.target.value)} placeholder="이름" />
          </Field>
          <Field label="역할">
            <Input size="sm" value={role} onChange={(e) => setRole(e.target.value)} placeholder="역할 (선택)" />
          </Field>
          <Field label="Google 이메일">
            <Input
              size="sm"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="로그인 연결용 (선택)"
            />
          </Field>
          <Field label="발표 자료 주소" hint="회의 때마다 여는 자료 — 회의록에 바로 가는 링크로 뜹니다">
            <Input
              size="sm"
              inputMode="url"
              value={prepUrl}
              onChange={(e) => setPrepUrl(e.target.value)}
              placeholder="https://… (선택)"
            />
          </Field>
          <Field label="색상">
            <ColorPalette value={color} onChange={setColor} size="sm" />
          </Field>
          <Field label="캐릭터">
            <AvatarPicker value={avatar} onChange={setAvatar} />
          </Field>
        </div>
        <div className="flex gap-2">
          <Button size="sm" onClick={save} loading={busy} disabled={!name.trim()}>
            {busy ? "저장 중…" : "저장"}
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setEditing(false)} disabled={busy}>
            취소
          </Button>
        </div>
      </Card>
    );
  }

  // ---- 표시 모드 (캐릭터 카드) ----
  return (
    <Card padding="sm" className="flex w-full flex-col items-center gap-2 text-center">
      <MemberAvatar
        name={member.name}
        color={member.color}
        avatar={member.avatar}
        className="h-16 w-16 text-3xl"
      />
      <div className="flex items-center gap-1.5">
        <span className="text-nd-body font-semibold text-nd-fg">{member.name}</span>
        {isMe && (
          <Badge tone="accent" size="sm">
            나
          </Badge>
        )}
      </div>
      {member.role ? (
        <span className="text-nd-caption text-nd-fg-2">{member.role}</span>
      ) : (
        <span className="text-nd-caption text-nd-fg-4">역할 미지정</span>
      )}
      <span className="w-full truncate text-nd-micro text-nd-fg-3" title={member.email ?? ""}>
        {member.email || "이메일 미등록"}
      </span>
      {member.prepUrl && (
        <a
          href={member.prepUrl}
          target={member.prepUrl.startsWith("/") ? undefined : "_blank"}
          rel="noreferrer"
          title={`회의 때마다 쓰는 발표 자료 · ${linkHost(member.prepUrl)}`}
          className="inline-flex max-w-full items-center gap-1 rounded-[6px] max-sm:min-h-[32px] max-sm:px-1.5 text-nd-table font-medium text-nd-accent-strong hover:underline"
        >
          <Icon icon={ExternalLink} size={13} className="shrink-0" />
          <span className="truncate">발표 자료</span>
        </a>
      )}
      <div className="mt-1 flex gap-1">
        <Button variant="ghost" size="sm" icon={Pencil} onClick={() => setEditing(true)}>
          수정
        </Button>
        <Button variant="ghost" size="sm" icon={Trash2} onClick={remove} disabled={busy} className="hover:!text-nd-danger-text">
          삭제
        </Button>
      </div>
    </Card>
  );
}
