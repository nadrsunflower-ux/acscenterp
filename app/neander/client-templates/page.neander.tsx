"use client";

// ============================================================
//  연락 서식 (팀원 모두) — 발주처에 정기적으로 보내는 메일의 틀
// ------------------------------------------------------------
//  제목 · 본문 · 첨부(회사소개서 · 포트폴리오 · 시즌 제안서)를 한 번 만들어 두면 발주처 화면의
//  「연락하기」 에서 골라 ERP 메일 초안으로 연다. {담당자} {발주처} {보내는 사람} 은 그때 채워진다.
//  첨부는 메일 첨부 조각 저장소에 둔다(서식 주인 「client-templates」 · 지워지지 않게 잡아 둔다).
//  저장 버튼 없이 손을 멈추면 저장한다.
// ============================================================
import { useCallback, useEffect, useRef, useState } from "react";
import { FileText, MailPlus, Paperclip, Plus, Trash2, X } from "lucide-react";
import {
  Button,
  Card,
  DropZone,
  EmptyState,
  ErrorState,
  Field,
  Icon,
  IconButton,
  Input,
  LoadingState,
  MasterDetail,
  PageHeader,
  PageShell,
  SectionHeader,
  Textarea,
  cn,
  useConfirm,
  useToast,
} from "@/components/neander/ui";
import { formatFileSize } from "@/lib/neander/format";
import { deleteTemplate, fetchTemplates, saveTemplate, uploadTemplateFile } from "@/lib/neander/clients/client";
import type { ClientTemplate } from "@/lib/neander/clients/model";

const AUTOSAVE_MS = 800;
const STARTER = {
  name: "새 서식",
  subject: "[네안데르] {발주처} 담당자님께 — AI 체험 프로그램 소개",
  text: "{담당자} 님, 안녕하세요.\n네안데르 {보내는 사람}입니다.\n\n…\n\n감사합니다.\n{보내는 사람} 드림",
};

export default function ClientTemplatesPage() {
  const toast = useToast();
  const [list, setList] = useState<ClientTemplate[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetchTemplates();
      setList(r.templates);
      setSel((s) => s ?? r.templates[0]?.id ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "서식을 불러오지 못했습니다.");
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const add = async () => {
    try {
      const { template } = await saveTemplate({ ...STARTER, files: [] });
      setList((l) => [...(l ?? []), template]);
      setSel(template.id);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "만들지 못했습니다.");
    }
  };

  if (error) return <ErrorState description={error} />;
  if (!list) return <LoadingState />;
  const current = list.find((t) => t.id === sel) ?? null;

  return (
    <PageShell width="wide">
      <PageHeader
        title="연락 서식"
        description="발주처에 보내는 메일의 틀입니다. 발주처 화면 「연락하기」 에서 골라 메일 초안으로 엽니다. {담당자} {발주처} {보내는 사람} 은 보낼 때 채워집니다."
        className="mb-4"
        actions={
          <Button icon={Plus} onClick={add}>
            서식 추가
          </Button>
        }
      />
      {list.length === 0 ? (
        <EmptyState
          icon={MailPlus}
          title="아직 서식이 없습니다"
          description="예: 「회사소개서 + 포트폴리오」 · 「연말 시즌 제안」 · 「작년 행사 감사 + 올해 제안」"
          action={<Button icon={Plus} onClick={add}>첫 서식 만들기</Button>}
        />
      ) : (
        <MasterDetail
          selected={!!current}
          onBack={() => setSel(null)}
          listWidth={320}
          list={
            <Card padding="none">
              <ul className="divide-y divide-nd-line" aria-label="서식">
                {list.map((t) => (
                  <li key={t.id}>
                    <button
                      type="button"
                      onClick={() => setSel(t.id)}
                      className={cn("flex w-full items-start gap-2.5 px-4 py-3 text-left hover:bg-nd-sunken", t.id === sel && "bg-nd-accent-soft/50")}
                    >
                      <Icon icon={FileText} size={16} className="mt-0.5 text-nd-fg-3" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{t.name}</span>
                        <span className="block truncate text-[13px] text-nd-fg-3">
                          {t.files.length ? `첨부 ${t.files.length} · ` : ""}
                          {t.subject}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
          }
          detail={
            current ? (
              <TemplateEditor
                key={current.id}
                template={current}
                onSaved={(t) => setList((l) => (l ?? []).map((x) => (x.id === t.id ? t : x)))}
                onDeleted={() => {
                  setList((l) => (l ?? []).filter((x) => x.id !== current.id));
                  setSel(null);
                }}
              />
            ) : (
              <EmptyState title="서식을 고르세요" />
            )
          }
        />
      )}
    </PageShell>
  );
}

function TemplateEditor({ template, onSaved, onDeleted }: { template: ClientTemplate; onSaved: (t: ClientTemplate) => void; onDeleted: () => void }) {
  const toast = useToast();
  const ask = useConfirm();
  const [form, setForm] = useState(template);
  const [dirty, setDirty] = useState(false);
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [uploading, setUploading] = useState<{ name: string; p: number } | null>(null);
  const latest = useRef(form);
  latest.current = form;

  const save = useCallback(
    async (t: ClientTemplate) => {
      setState("saving");
      try {
        const { template: saved } = await saveTemplate(t);
        onSaved(saved);
        setState("saved");
        if (latest.current === t) setDirty(false);
      } catch (e) {
        setState("error");
        toast.error(e instanceof Error ? e.message : "저장하지 못했습니다.");
      }
    },
    [onSaved, toast],
  );

  useEffect(() => {
    if (!dirty || !form.name.trim()) return;
    const t = window.setTimeout(() => void save(form), AUTOSAVE_MS);
    return () => window.clearTimeout(t);
  }, [form, dirty, save]);

  const edit = (patch: Partial<ClientTemplate>) => {
    setForm((f) => ({ ...f, ...patch }));
    setDirty(true);
  };

  const addFiles = async (files: File[]) => {
    for (const file of files) {
      setUploading({ name: file.name, p: 0 });
      try {
        const tf = await uploadTemplateFile(file, (p) => setUploading({ name: file.name, p }));
        const next = { ...latest.current, files: [...latest.current.files, tf] };
        setForm(next);
        await save(next);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : `${file.name} 을(를) 올리지 못했습니다.`);
      }
    }
    setUploading(null);
  };

  const total = form.files.reduce((a, f) => a + f.size, 0);

  return (
    <Card padding="sm">
      <SectionHeader
        title={form.name || "이름 없는 서식"}
        action={
          <span className={cn("text-[13px]", state === "error" ? "text-nd-danger-text" : "text-nd-fg-3")}>
            {state === "saving" ? "저장하는 중…" : state === "saved" && !dirty ? "저장했습니다" : state === "error" ? "저장하지 못했습니다" : "바로 저장됩니다"}
          </span>
        }
      />
      <div className="flex flex-col gap-3">
        <Field label="서식 이름" error={!form.name.trim() ? "비울 수 없습니다" : undefined}>
          <Input value={form.name} onChange={(e) => edit({ name: e.target.value })} placeholder="예: 회사소개서 + 포트폴리오" />
        </Field>
        <Field label="메일 제목">
          <Input value={form.subject} onChange={(e) => edit({ subject: e.target.value })} />
        </Field>
        <Field label="본문" hint="{담당자} {발주처} {보내는 사람} 을 쓰면 보낼 때 채워집니다. 메일 화면에서 한 번 더 고칠 수 있습니다.">
          <Textarea rows={12} value={form.text} onChange={(e) => edit({ text: e.target.value })} />
        </Field>
        <div>
          <span className="mb-1.5 block text-[13px] font-medium text-nd-fg-2">
            첨부 {form.files.length ? `· ${formatFileSize(total)}` : ""}
          </span>
          {form.files.length > 0 && (
            <ul className="mb-2 flex flex-col gap-1.5">
              {form.files.map((f) => (
                <li key={f.id} className="flex items-center gap-2 rounded-nd-md bg-nd-sunken px-3 py-2 text-[14px]">
                  <Icon icon={Paperclip} size={14} className="text-nd-fg-3" />
                  <span className="min-w-0 flex-1 truncate">{f.name}</span>
                  <span className="text-[13px] text-nd-fg-3">{formatFileSize(f.size)}</span>
                  <IconButton icon={X} size="sm" label={`${f.name} 빼기`} onClick={() => edit({ files: form.files.filter((x) => x.id !== f.id) })} className="text-nd-fg-3 hover:text-nd-danger-text" />
                </li>
              ))}
            </ul>
          )}
          <DropZone
            compact={form.files.length > 0}
            multiple
            busy={!!uploading}
            onFiles={addFiles}
            title={uploading ? `${uploading.name} 올리는 중 ${Math.round(uploading.p * 100)}%` : "파일을 끌어 놓거나 눌러서 고르기"}
            hint="회사소개서 · 포트폴리오는 「메일용」 작은 파일을 넣습니다 — 모두 24MB 까지"
          />
        </div>
        <div className="pt-2">
          <Button
            variant="ghost"
            icon={Trash2}
            className="text-nd-danger-text"
            onClick={async () => {
              if (!(await ask({ title: `「${form.name}」 서식을 지울까요?`, message: "붙인 첨부도 함께 지워집니다. 이미 만든 메일 초안은 그대로입니다.", tone: "danger", confirmLabel: "지우기" }))) return;
              try {
                await deleteTemplate(form.id);
                onDeleted();
              } catch (e) {
                toast.error(e instanceof Error ? e.message : "지우지 못했습니다.");
              }
            }}
          >
            서식 지우기
          </Button>
        </div>
      </div>
    </Card>
  );
}
