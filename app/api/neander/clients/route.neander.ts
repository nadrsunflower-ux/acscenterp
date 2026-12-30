import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/neander/server/admin";
import { accessErrorResponse, hasFinanceAccess, requireMember } from "@/lib/neander/server/auth";
import { NEANDER_COL } from "@/lib/neander/collections";
import { mergeHiddenSections } from "@/lib/neander/projects/view";
import { listUserAccounts } from "@/lib/neander/mail/server/store";
import { syncMailbox } from "@/lib/neander/mail/server/sync";
import {
  NO_CLIENT,
  isClient,
  isFreeDomain,
  normEmail,
  normName,
  sanitizeClient,
  sanitizeLog,
  shortId,
  type ClientDoc,
} from "@/lib/neander/clients/model";
import { indexClientMail } from "@/lib/neander/clients/server/mail-index";
import { buildDetail, buildDue, buildList, readClients } from "@/lib/neander/clients/server/service";
import { createDraft, deleteTemplate, listTemplates, mailChoices, saveTemplate } from "@/lib/neander/clients/server/outreach";

// ============================================================
//  발주처 API (/neander/clients) — 팀원 모두
// ------------------------------------------------------------
//  GET  ?view=list            목록 · 영업할 곳 · 연락할 곳 · 연결 대기 프로젝트 · 새 후보 (메일 색인을 먼저 조금 잇는다)
//       ?id=…                 상세 — 소통 기록 · 프로젝트 · 견적 · 보낸 자료 · 연락할 때 · 메일 계정 · 서식
//       ?view=due             대시보드 카드 — 7일 안에 연락할 곳
//       ?view=options         고르기용 — 발주처 id · 이름 (영업할 곳은 뺀다)
//       ?view=templates       연락 서식
//  POST { action, … }         save · delete · lead.promote(영업할 곳 → 발주처) · link · log.add · log.remove · candidate.create · candidate.dismiss
//                             draft · mail.refresh · template.save · template.delete
//  금액은 재무 권한자에게만 싣는다(service.ts). 메모의 「■ 원가」 구역은 재무 권한이 없으면 빼고 보내고
//  저장할 때 제자리에 되넣는다(프로젝트 워크스페이스와 같은 규칙).
// ============================================================
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const fail = (e: unknown, where: string) => {
  const denied = accessErrorResponse(e);
  if (denied) return denied;
  console.error(`[clients] ${where}`, e);
  return NextResponse.json({ error: e instanceof Error ? e.message : "알 수 없는 오류" }, { status: 400 });
};

const plain = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export async function GET(req: Request) {
  try {
    const user = await requireMember(req);
    const finance = hasFinanceAccess(user.email);
    const db = adminDb();
    const url = new URL(req.url);
    const id = url.searchParams.get("id");
    const view = url.searchParams.get("view") ?? "list";

    if (id) {
      const indexing = await indexClientMail(db, { budgetMs: 4_000 }).catch(() => ({ added: 0, more: true }));
      const [detail, accounts, templates] = await Promise.all([buildDetail(db, id, user.email, finance), mailChoices(db, user.email), listTemplates(db)]);
      if (!detail) return NextResponse.json({ error: "발주처가 없습니다." }, { status: 404 });
      return NextResponse.json({ ...detail, accounts, templates, financeAccess: finance, indexing });
    }
    if (view === "due") return NextResponse.json({ due: await buildDue(db, user.email) });
    if (view === "options") {
      const clients = (await readClients(db)).filter(isClient);
      return NextResponse.json({ clients: clients.map((c) => ({ id: c.id, name: c.name, kind: c.kind, aliases: c.aliases })).sort((a, b) => a.name.localeCompare(b.name, "ko")) });
    }
    if (view === "templates") return NextResponse.json({ templates: await listTemplates(db) });
    const indexing = await indexClientMail(db, { budgetMs: 6_000 }).catch(() => ({ added: 0, more: true }));
    return NextResponse.json({ ...(await buildList(db, user.email, finance)), financeAccess: finance, indexing });
  } catch (e) {
    return fail(e, "GET");
  }
}

/** 화면이 고칠 수 있는 칸 — 손 기록(logs)은 log.add · log.remove 로만 */
const EDITABLE = ["name", "aliases", "kind", "domains", "website", "bizNo", "address", "contacts", "note", "noteRich", "cadence", "lead"] as const;

/** 영업할 곳이면 발주처로 옮기는 칸 — 이미 발주처이거나 발주처 문서가 따로 있으면(lead.clientId) 아무것도 안 바꾼다 */
const promote = (c: Pick<ClientDoc, "lead"> | undefined) => (c?.lead && !c.lead.clientId ? { lead: FieldValue.delete() } : {});

export async function POST(req: Request) {
  try {
    const user = await requireMember(req);
    const finance = hasFinanceAccess(user.email);
    const db = adminDb();
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const col = db.collection(NEANDER_COL.clients);
    const now = Date.now();

    switch (body.action) {
      // ---- 발주처 만들기 · 고치기 (바뀐 칸만) ----
      case "save": {
        const id = typeof body.id === "string" ? body.id : "";
        const patch = (body.patch ?? {}) as Record<string, unknown>;
        const picked: Record<string, unknown> = {};
        for (const k of EDITABLE) if (k in patch) picked[k] = patch[k];
        if (!id) {
          const checked = sanitizeClient(picked);
          if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 400 });
          const all = await readClients(db);
          const dup = all.find((c) => c.name.trim() === checked.value.name.trim() && (isClient(c) || checked.value.lead));
          if (dup) return NextResponse.json({ error: `「${dup.name}」 ${isClient(dup) ? "발주처가" : "영업할 곳이"} 이미 있습니다.`, id: dup.id }, { status: 409 });
          // 영업하던 회사를 발주처로 만들면 새 문서를 또 만들지 않고 그 회사를 옮긴다 (적어 둔 통화 기록 · 메모가 그대로 남는다)
          const lead = checked.value.lead ? undefined : all.find((c) => !isClient(c) && normName(c.name) === normName(checked.value.name));
          if (lead?.lead?.clientId) return NextResponse.json({ id: lead.lead.clientId });
          if (lead) {
            await col.doc(lead.id).update({ ...promote(lead), updatedAt: now, updatedBy: user.email });
            return NextResponse.json({ id: lead.id });
          }
          const ref = await col.add(plain({ ...checked.value, createdAt: now, createdBy: user.email, updatedAt: now, updatedBy: user.email }));
          return NextResponse.json({ id: ref.id });
        }
        const out = await db.runTransaction(async (tx) => {
          const ref = col.doc(id);
          const snap = await tx.get(ref);
          if (!snap.exists) return { error: "발주처가 없습니다.", status: 404 } as const;
          const stored = { id: snap.id, ...snap.data() } as ClientDoc;
          const next: Record<string, unknown> = { ...stored, ...picked };
          if (("note" in picked || "noteRich" in picked) && !finance) {
            const merged = mergeHiddenSections({ note: picked.note as string | undefined, noteRich: picked.noteRich as ClientDoc["noteRich"] }, { note: stored.note, noteRich: stored.noteRich });
            next.note = merged.note;
            next.noteRich = merged.noteRich;
          }
          const checked = sanitizeClient(next);
          if (!checked.ok) return { error: checked.error, status: 400 } as const;
          const update: Record<string, unknown> = {};
          for (const k of EDITABLE) {
            const v = (checked.value as Record<string, unknown>)[k];
            update[k] = v === undefined ? FieldValue.delete() : plain(v);
          }
          tx.update(ref, { ...update, updatedAt: now, updatedBy: user.email });
          return { ok: true } as const;
        });
        if ("error" in out) return NextResponse.json({ error: out.error }, { status: out.status });
        return NextResponse.json({ ok: true, updatedAt: now });
      }

      case "delete": {
        const id = String(body.id ?? "");
        const linked = await db.collection(NEANDER_COL.finProjects).where("clientId", "==", id).get();
        const batch = db.batch();
        linked.docs.forEach((d) => batch.update(d.ref, { clientId: FieldValue.delete() }));
        batch.delete(col.doc(id));
        await batch.commit();
        return NextResponse.json({ ok: true, unlinked: linked.size });
      }

      case "lead.promote": {
        const ref = col.doc(String(body.id ?? ""));
        const doc = (await ref.get()).data() as ClientDoc | undefined;
        if (!doc) throw new Error("회사가 없습니다.");
        if (doc.lead?.clientId) throw new Error("이미 발주처에 있는 회사입니다.");
        await ref.update({ ...promote(doc), updatedAt: now, updatedBy: user.email });
        return NextResponse.json({ ok: true });
      }

      // ---- 프로젝트 연결 — clientId 는 이 길과 프로젝트 워크스페이스만 고친다 ----
      case "link": {
        const projectIds = (Array.isArray(body.projectIds) ? body.projectIds : [body.projectId]).map(String).filter(Boolean);
        const clientId = body.clientId === null || body.clientId === "" ? null : String(body.clientId);
        if (!projectIds.length) throw new Error("프로젝트를 골라 주세요.");
        const target = clientId && clientId !== NO_CLIENT ? await col.doc(clientId).get() : null;
        if (target && !target.exists) throw new Error("발주처가 없습니다.");
        const doc = target?.data() as ClientDoc | undefined;
        if (doc?.lead?.clientId) throw new Error("이미 발주처에 있는 회사입니다. 「거래한 기록 보기」 에서 연결해 주세요.");
        const batch = db.batch();
        const moved = promote(doc);
        if (target && Object.keys(moved).length) batch.update(target.ref, { ...moved, updatedAt: now, updatedBy: user.email });
        for (const pid of projectIds) {
          batch.update(db.collection(NEANDER_COL.finProjects).doc(pid), { clientId: clientId ?? FieldValue.delete(), updatedAt: now, updatedBy: user.email });
        }
        await batch.commit();
        return NextResponse.json({ ok: true });
      }

      // ---- 손 기록 ----
      case "log.add": {
        const id = String(body.id ?? "");
        const log = sanitizeLog(body.log, user.email);
        if (!log) throw new Error("내용을 적어 주세요.");
        await col.doc(id).update({ logs: FieldValue.arrayUnion(plain({ ...log, by: user.email, at: now })), updatedAt: now, updatedBy: user.email });
        return NextResponse.json({ ok: true, log: { ...log, by: user.email, at: now } });
      }
      case "log.remove": {
        const id = String(body.id ?? "");
        const logId = String(body.logId ?? "");
        await db.runTransaction(async (tx) => {
          const ref = col.doc(id);
          const snap = await tx.get(ref);
          const logs = ((snap.data()?.logs ?? []) as ClientDoc["logs"])!.filter((l) => l.id !== logId);
          tx.update(ref, { logs, updatedAt: now, updatedBy: user.email });
        });
        return NextResponse.json({ ok: true });
      }

      // ---- 홈페이지로 들어온 새 후보 ----
      case "candidate.create": {
        const email = normEmail(String(body.email ?? ""));
        const name = String(body.name ?? "").trim();
        const company = String(body.company ?? "").trim();
        const phone = String(body.phone ?? "").trim();
        const into = typeof body.clientId === "string" ? body.clientId : "";
        const contact = { id: shortId(), name: name || email.split("@")[0], email, phone: phone || undefined };
        if (into) {
          // 같은 회사 발주처에 담당자로 넣기
          const owner = (await col.doc(into).get()).data() as ClientDoc | undefined;
          await col.doc(into).update({ ...promote(owner), contacts: FieldValue.arrayUnion(plain(contact)), updatedAt: now, updatedBy: user.email });
          return NextResponse.json({ id: into });
        }
        const domain = email.split("@")[1] ?? "";
        const checked = sanitizeClient({
          name: company || name || email,
          kind: company ? "company" : "person",
          domains: company && domain && !isFreeDomain(domain) ? [domain] : [],
          contacts: [contact],
        });
        if (!checked.ok) throw new Error(checked.error);
        const all = await readClients(db);
        const dup = [...all.filter(isClient), ...all].find((c) => c.name.trim() === checked.value.name.trim());
        if (dup) {
          const owner = dup.lead?.clientId ?? dup.id;
          await col.doc(owner).update({ ...promote(dup), contacts: FieldValue.arrayUnion(plain(contact)), updatedAt: now, updatedBy: user.email });
          return NextResponse.json({ id: owner });
        }
        const ref = await col.add(plain({ ...checked.value, createdAt: now, createdBy: user.email, updatedAt: now, updatedBy: user.email }));
        return NextResponse.json({ id: ref.id });
      }
      case "candidate.dismiss": {
        const email = normEmail(String(body.email ?? ""));
        if (!email) throw new Error("주소가 없습니다.");
        await db.collection(NEANDER_COL.clientMeta).doc("dismissed").set({ emails: FieldValue.arrayUnion(email), updatedAt: now }, { merge: true });
        return NextResponse.json({ ok: true });
      }

      // ---- 연락하기 ----
      case "draft": {
        const out = await createDraft(db, user.email, {
          clientId: String(body.clientId ?? ""),
          contactIds: Array.isArray(body.contactIds) ? body.contactIds.map(String) : undefined,
          templateId: typeof body.templateId === "string" && body.templateId ? body.templateId : undefined,
          acct: String(body.acct ?? ""),
        });
        return NextResponse.json(out);
      }
      case "mail.refresh": {
        // 내 메일 계정(팀 공용 포함)에서 새 메일을 받아 온 뒤 색인을 잇는다
        const started = Date.now();
        const errors: string[] = [];
        for (const a of await listUserAccounts(db, user.email)) {
          if (Date.now() - started > 35_000) break;
          try {
            await syncMailbox(db, a.owner, { force: true });
          } catch (e) {
            errors.push(`${a.address}: ${e instanceof Error ? e.message : "확인 실패"}`);
          }
        }
        const indexing = await indexClientMail(db, { budgetMs: 15_000 });
        return NextResponse.json({ ok: true, indexing, errors });
      }

      // ---- 연락 서식 ----
      case "template.save":
        return NextResponse.json({ template: await saveTemplate(db, user.email, (body.template ?? {}) as never) });
      case "template.delete":
        await deleteTemplate(db, String(body.id ?? ""));
        return NextResponse.json({ ok: true });

      default:
        return NextResponse.json({ error: "알 수 없는 동작입니다." }, { status: 400 });
    }
  } catch (e) {
    return fail(e, "POST");
  }
}
