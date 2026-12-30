import { NextResponse } from "next/server";
import { FieldValue, type DocumentReference } from "firebase-admin/firestore";
import { adminDb } from "@/lib/neander/server/admin";
import { accessErrorResponse, hasFinanceAccess, requireMember } from "@/lib/neander/server/auth";
import { NEANDER_COL } from "@/lib/neander/collections";
import { isClient, isYmd, kstToday, sanitizeClient, shortId, type ClientDoc } from "@/lib/neander/clients/model";
import { indexClientMail } from "@/lib/neander/clients/server/mail-index";
import { readClients } from "@/lib/neander/clients/server/service";
import { publicOrigin } from "@/lib/neander/mail/server/track";
import {
  METHODS, METHOD_LABEL, SEND_STATUSES, applyStatus, copyToNextYear, findSameName, mergeTarget, placeKey, sanitizeBaseUrl, sanitizeCampaignPatch, sanitizeConsent, sanitizeTarget, wasSent,
  type Campaign, type CheckItem, type Method, type SendRecord, type SendStatus, type Target, type TargetInput,
} from "@/lib/neander/outreach/model";
import { RESEARCH_KINDS, researchFromTable, researchId, sanitizeResearch, type DatesData, type ResearchKind } from "@/lib/neander/outreach/research";
import { loadTradeBook, tradeOfAddress } from "@/lib/neander/outreach/server/judge";
import { clean, confirmSent, createCampaignDraft, emailsOf } from "@/lib/neander/outreach/server/mail";
import { buildAll, buildWeek } from "@/lib/neander/outreach/server/service";

// ============================================================
//  시즌 영업 API (/neander/outreach) — 팀원 모두
// ------------------------------------------------------------
//  GET  (없음)              화면 전체 — 메일 색인을 조금 잇고 「보낸 메일 확인」 을 먼저 한다
//       ?view=quick         메일 확인 없이 화면 전체만
//       ?view=week          대시보드 카드 — 7일 안에 보낼 캠페인
//       ?view=options       프로젝트 화면의 캠페인 고르기
//  POST { action, … }       campaign.* · target.* · send.* · consent.add · project.link · check.* · settings.save · research.*
//  금액은 재무 권한자에게만 싣는다. 메일은 초안까지만 — 보내는 동작은 여기에 없다.
//  수신 동의 · 거부 기록은 더하기만 있다. 고치기 · 지우기는 일부러 만들지 않는다.
// ============================================================
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const fail = (e: unknown, where: string) => {
  const denied = accessErrorResponse(e);
  if (denied) return denied;
  console.error(`[outreach] ${where}`, e);
  return NextResponse.json({ error: e instanceof Error ? e.message : "알 수 없는 오류" }, { status: 400 });
};

/** 받는 사람이 열 수 있는 ERP 주소 — 로컬이면 없음(NEANDER_PUBLIC_ORIGIN 을 준 시험만 예외) */
const originOf = (req: Request) => process.env.NEANDER_PUBLIC_ORIGIN || publicOrigin(req);

export async function GET(req: Request) {
  try {
    const user = await requireMember(req);
    const db = adminDb();
    const view = new URL(req.url).searchParams.get("view");
    if (view === "week") return NextResponse.json({ week: await buildWeek(db) });
    if (view === "options") {
      const snap = await db.collection(NEANDER_COL.outreachCampaigns).select("code", "season").get();
      return NextResponse.json({ campaigns: snap.docs.map((d) => ({ id: d.id, code: d.data().code, season: d.data().season })).sort((a, b) => b.code.localeCompare(a.code)) });
    }
    // quick — 저장한 뒤 다시 받을 때. 메일 확인은 화면을 열 때와 「보낸 메일 확인」 을 누를 때만
    if (view !== "quick") {
      await indexClientMail(db, { budgetMs: 4_000 }).catch((e) => console.error("[outreach] 메일 색인", e));
      await confirmSent(db);
    }
    return NextResponse.json(await buildAll(db, user.email, hasFinanceAccess(user.email)));
  } catch (e) {
    return fail(e, "GET");
  }
}

const idOf = (v: unknown, what: string): string => {
  if (typeof v !== "string" || !/^[\w가-힣.-]{1,120}$/.test(v)) throw new Error(`${what}을(를) 지정해 주세요.`);
  return v;
};
const optional = (v: unknown, max = 2000) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);
/** undefined 는 그 칸을 지운다 */
const forUpdate = (o: object) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v === undefined ? FieldValue.delete() : clean(v)]));

export async function POST(req: Request) {
  try {
    const user = await requireMember(req);
    const finance = hasFinanceAccess(user.email);
    const db = adminDb();
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const now = Date.now();
    const today = kstToday();
    const me = user.email;
    const stamp = { updatedAt: now, updatedBy: me };
    const campaigns = db.collection(NEANDER_COL.outreachCampaigns);
    const targets = db.collection(NEANDER_COL.outreachTargets);
    const sends = db.collection(NEANDER_COL.outreachSends);
    const consents = db.collection(NEANDER_COL.outreachConsents);
    const research = db.collection(NEANDER_COL.outreachResearch);
    const meta = db.collection(NEANDER_COL.outreachMeta);
    const projects = db.collection(NEANDER_COL.finProjects);

    const read = async <T>(ref: DocumentReference, what: string): Promise<T> => {
      const s = await ref.get();
      if (!s.exists) throw new Error(`${what}이(가) 없습니다.`);
      return { id: s.id, ...s.data() } as T;
    };
    /** 받는 곳 열쇠 「c:발주처」 · 「t:후보」 → 실제로 있는 곳 */
    const placeOf = async (key: string): Promise<{ clientId?: string; targetId?: string }> => {
      const id = key.slice(2);
      if (key.startsWith("c:")) {
        await read(db.collection(NEANDER_COL.clients).doc(idOf(id, "발주처")), "발주처");
        return { clientId: id };
      }
      const t = await read<Target>(targets.doc(idOf(id, "후보")), "후보");
      return { targetId: id, clientId: t.clientId };
    };
    /** 캠페인에 받는 곳 넣기 — 이미 있으면 그대로 둔다 */
    const addSends = async (campaign: Campaign, keys: string[], step: 1 | 2, method: Method): Promise<{ added: number; skipped: number }> => {
      const have = (await sends.where("campaignId", "==", campaign.id).get()).docs.map((d) => ({ id: d.id, ...d.data() }) as SendRecord);
      const batch = db.batch();
      let added = 0;
      for (const key of [...new Set(keys)]) {
        const place = await placeOf(key);
        const k = placeKey(place);
        const mine = have.filter((s) => placeKey(s) === k);
        if (mine.some((s) => s.step === step)) continue;
        if (step === 2 && !mine.some((s) => s.step === 1 && wasSent(s))) throw new Error("1차를 보낸 곳에만 2차를 만들 수 있습니다.");
        const id = `${campaign.id}-${k.replace(":", "-")}-${step}`;
        batch.create(sends.doc(id), clean({ campaignId: campaign.id, ...place, step, method, status: "planned", assigneeId: campaign.assigneeId, createdAt: now, createdBy: me }));
        added++;
      }
      await batch.commit();
      return { added, skipped: new Set(keys).size - added };
    };

    switch (body.action) {
      // ---- 캠페인 ----
      case "campaign.save": {
        const checked = sanitizeCampaignPatch(body.patch);
        if (!checked.ok) throw new Error(checked.error);
        if (!Object.keys(checked.value).length) throw new Error("고칠 칸이 없습니다.");
        await campaigns.doc(idOf(body.id, "캠페인")).update({ ...forUpdate(checked.value), ...stamp });
        return NextResponse.json({ ok: true });
      }
      case "campaign.add": {
        const year = Number(body.year);
        if (!Number.isInteger(year) || year < 2026 || year > 2100) throw new Error("연도를 확인해 주세요.");
        const checked = sanitizeCampaignPatch({ season: body.season });
        if (!checked.ok) throw new Error(checked.error);
        const id = await db.runTransaction(async (tx) => {
          const same = await tx.get(campaigns.where("year", "==", year));
          const no = Math.max(0, ...same.docs.map((d) => Number(d.data().no) || 0)) + 1;
          const code = `${year}-${String(no).padStart(2, "0")}`;
          tx.create(campaigns.doc(code), { code, year, no, priority: "C", status: "planned", eventMonths: [], methods: ["post"], ...clean(checked.value), createdAt: now, createdBy: me, ...stamp });
          return code;
        });
        return NextResponse.json({ id });
      }
      case "campaign.copy": {
        const ids = (Array.isArray(body.ids) ? body.ids : []).map((x) => idOf(x, "캠페인")).slice(0, 100);
        if (!ids.length) throw new Error("복사할 캠페인이 없습니다.");
        const made: string[] = [];
        const skipped: string[] = [];
        await db.runTransaction(async (tx) => {
          made.length = skipped.length = 0;
          const from = (await tx.getAll(...ids.map((i) => campaigns.doc(i)))).filter((d) => d.exists).map((d) => copyToNextYear({ id: d.id, ...d.data() } as Campaign, now, me));
          const there = from.length ? await tx.getAll(...from.map((c) => campaigns.doc(c.id))) : [];
          from.forEach((c, i) => {
            // 이미 있는 내년 캠페인은 덮지 않는다
            if (there[i].exists) return void skipped.push(c.code);
            const { id, ...doc } = c;
            tx.create(campaigns.doc(id), clean(doc));
            made.push(c.code);
          });
        });
        return NextResponse.json({ made, skipped });
      }
      case "campaign.delete": {
        const id = idOf(body.id, "캠페인");
        const mine = await sends.where("campaignId", "==", id).get();
        if (mine.docs.some((d) => wasSent(d.data() as SendRecord))) throw new Error("보낸 기록이 있는 캠페인은 지울 수 없습니다. 상태를 「건너뜀」 이나 「끝」 으로 바꿔 주세요.");
        const batch = db.batch();
        mine.docs.forEach((d) => batch.delete(d.ref));
        batch.delete(campaigns.doc(id));
        await batch.commit();
        return NextResponse.json({ ok: true });
      }

      // ---- 후보 ----
      case "target.save": {
        const patch = (body.patch ?? {}) as Partial<TargetInput>;
        if (!body.id) {
          const checked = sanitizeTarget(patch);
          if (!checked.ok) throw new Error(checked.error);
          const all = (await targets.get()).docs.map((d) => ({ id: d.id, ...d.data() }) as Target);
          const dup = findSameName(checked.value.name, all) ?? findSameName(checked.value.name, await readClients(db));
          if (dup) return NextResponse.json({ error: `「${dup.name}」 이(가) 이미 있습니다.` }, { status: 409 });
          const ref = await targets.add(clean({ ...checked.value, createdAt: now, createdBy: me, ...stamp }));
          return NextResponse.json({ id: ref.id });
        }
        const ref = targets.doc(idOf(body.id, "후보"));
        await db.runTransaction(async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists) throw new Error("후보가 없습니다.");
          const cur = snap.data() as Target;
          const checked = sanitizeTarget({ ...cur, ...patch });
          if (!checked.ok) throw new Error(checked.error);
          // 재무 권한이 없는 사람에게는 금액을 안 보냈다 — 저장할 때 원래 금액을 지킨다
          if (!finance && patch.jobs) {
            checked.value.jobs = checked.value.jobs.map((j, i) => ({ ...j, budgetWon: cur.jobs.find((x) => x.event === j.event)?.budgetWon ?? cur.jobs[i]?.budgetWon }));
          }
          tx.update(ref, { ...forUpdate(checked.value), ...stamp });
        });
        return NextResponse.json({ ok: true });
      }
      case "target.delete": {
        const id = idOf(body.id, "후보");
        const mine = await sends.where("targetId", "==", id).get();
        if (mine.docs.some((d) => wasSent(d.data() as SendRecord))) throw new Error("보낸 기록이 있는 후보는 지울 수 없습니다.");
        const batch = db.batch();
        mine.docs.forEach((d) => batch.delete(d.ref));
        batch.delete(targets.doc(id));
        await batch.commit();
        return NextResponse.json({ ok: true });
      }
      case "target.import": {
        // 붙여 넣은 표 — 줄마다 새로 · 후보에 합치기 · 발주처에 합치기를 사람이 골라 보낸다
        const rows = (Array.isArray(body.rows) ? body.rows : []).slice(0, 300) as { input?: unknown; into?: string }[];
        if (!rows.length) throw new Error("넣을 줄이 없습니다.");
        const campaign = body.campaignId ? await read<Campaign>(campaigns.doc(idOf(body.campaignId, "캠페인")), "캠페인") : null;
        const all = (await targets.get()).docs.map((d) => ({ id: d.id, ...d.data() }) as Target);
        const clients = await readClients(db);
        const keys: string[] = [];
        let made = 0;
        let merged = 0;
        for (const r of rows) {
          const checked = sanitizeTarget(r.input);
          if (!checked.ok) throw new Error(checked.error);
          const into = typeof r.into === "string" ? r.into : "";
          let dest: Target | undefined;
          if (into.startsWith("t:")) dest = all.find((t) => t.id === into.slice(2));
          else if (into.startsWith("c:")) dest = all.find((t) => t.clientId === into.slice(2));
          // 화면을 연 뒤 같은 이름이 생겼으면 새로 만들지 않고 멈춘다
          else if (into !== "new" && (findSameName(checked.value.name, all) || findSameName(checked.value.name, clients))) throw new Error(`「${checked.value.name}」 과(와) 이름이 같은 곳이 있습니다. 합칠지 골라 주세요.`);
          if (into.startsWith("t:") && !dest) throw new Error(`「${checked.value.name}」 을(를) 합칠 후보가 없습니다.`);
          if (dest) {
            const next = mergeTarget(dest, checked.value);
            const { id, ...doc } = { ...dest, ...next };
            await targets.doc(id).set(clean({ ...doc, ...stamp }));
            Object.assign(dest, next);
            merged++;
            keys.push(placeKey({ clientId: dest.clientId, targetId: dest.id }));
          } else {
            const clientId = into.startsWith("c:") ? into.slice(2) : undefined;
            if (clientId && !clients.some((c) => c.id === clientId)) throw new Error("합칠 발주처가 없습니다.");
            const doc = clean({ ...checked.value, clientId, createdAt: now, createdBy: me, ...stamp });
            const ref = await targets.add(doc);
            all.push({ id: ref.id, ...doc } as Target);
            if (clientId) merged++;
            else made++;
            keys.push(placeKey({ clientId, targetId: ref.id }));
          }
        }
        const added = campaign ? await addSends(campaign, keys, 1, campaign.methods.find((m) => m !== "mail") ?? "post") : null;
        return NextResponse.json({ made, merged, added: added?.added ?? 0 });
      }
      case "target.promote": {
        // 후보 → 발주처. 답이 왔거나 견적이 나간 곳만 새로 만든다. 이미 있는 발주처에 합치는 것은 언제나 된다
        const id = idOf(body.id, "후보");
        const t = await read<Target>(targets.doc(id), "후보");
        if (t.clientId) return NextResponse.json({ clientId: t.clientId });
        const mine = await sends.where("targetId", "==", id).get();
        let clientId = body.clientId ? idOf(body.clientId, "발주처") : "";
        const batch = db.batch();
        if (clientId) await read<ClientDoc>(db.collection(NEANDER_COL.clients).doc(clientId), "발주처");
        else {
          if (!mine.docs.some((d) => (d.data() as SendRecord).repliedDate)) throw new Error("답이 오거나 견적이 나간 뒤에 발주처로 옮깁니다. 먼저 보낸 기록의 상태를 「답장」 이나 「견적」 으로 바꿔 주세요.");
          const all = await readClients(db);
          const dup = findSameName(t.name, all.filter(isClient)) ?? all.find((c) => c.id === findSameName(t.name, all)?.lead?.clientId);
          if (dup) return NextResponse.json({ error: `「${dup.name}」 발주처가 이미 있습니다. 합칠까요?`, same: { id: dup.id, name: dup.name } }, { status: 409 });
          const contacts = t.contact || t.email || t.phone ? [{ id: shortId(), name: t.contact ?? "", email: t.email, phone: t.phone }] : [];
          // 「영업할 곳」에 같은 회사가 있으면 새로 만들지 않고 그 회사를 발주처로 옮긴다 (통화 기록 · 메모가 그대로 남는다)
          const lead = findSameName(t.name, all);
          if (lead) {
            const ref = db.collection(NEANDER_COL.clients).doc(lead.id);
            const cur = await read<ClientDoc>(ref, "영업할 곳");
            batch.update(ref, { lead: FieldValue.delete(), ...clean({ address: cur.address ? undefined : t.address, contacts: cur.contacts?.length ? undefined : contacts.length ? contacts : undefined }), ...stamp });
            batch.update(targets.doc(id), { clientId: lead.id, ...stamp });
            mine.docs.forEach((d) => batch.update(d.ref, { clientId: lead.id, ...stamp }));
            await batch.commit();
            return NextResponse.json({ clientId: lead.id });
          }
          const checked = sanitizeClient({
            name: t.name,
            kind: t.kind,
            address: t.address,
            contacts,
            note: ["■ 지금 상태", "시즌 영업 후보에서 옮김", ...t.jobs.map((j) => `- ${[j.event, j.when].filter(Boolean).join(" · ")}`), ...(t.note ? ["", t.note] : [])].join("\n"),
          });
          if (!checked.ok) throw new Error(checked.error);
          const ref = db.collection(NEANDER_COL.clients).doc();
          batch.create(ref, clean({ ...checked.value, createdAt: now, createdBy: me, ...stamp }));
          clientId = ref.id;
        }
        batch.update(targets.doc(id), { clientId, ...stamp });
        mine.docs.forEach((d) => batch.update(d.ref, { clientId, ...stamp }));
        await batch.commit();
        return NextResponse.json({ clientId });
      }

      // ---- 보낸 기록 ----
      case "send.add": {
        const campaign = await read<Campaign>(campaigns.doc(idOf(body.campaignId, "캠페인")), "캠페인");
        const keys = (Array.isArray(body.places) ? body.places : []).map(String).filter((k) => /^[ct]:/.test(k)).slice(0, 300);
        if (!keys.length) throw new Error("받는 곳을 골라 주세요.");
        const method = (METHODS as readonly unknown[]).includes(body.method) ? (body.method as Method) : campaign.methods[0] ?? "post";
        return NextResponse.json(await addSends(campaign, keys, body.step === 2 ? 2 : 1, method));
      }
      case "send.save": {
        const ref = sends.doc(idOf(body.id, "보낸 기록"));
        const patch = (body.patch ?? {}) as Record<string, unknown>;
        const projectId = "projectId" in patch ? optional(patch.projectId, 60) : undefined;
        await db.runTransaction(async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists) throw new Error("보낸 기록이 없습니다.");
          const cur = snap.data() as SendRecord;
          const psnap = projectId ? await tx.get(projects.doc(projectId)) : null;
          if (projectId && !psnap?.exists) throw new Error("프로젝트가 없습니다.");
          const out: Record<string, unknown> = {};
          if ("method" in patch) {
            if (!(METHODS as readonly unknown[]).includes(patch.method)) throw new Error("모르는 방법입니다.");
            // 나간 기록을 메일로 바꾸면 확인 없이 「메일 보냄」 이 된다 — 양쪽 다 막는다
            if (wasSent(cur) && patch.method !== cur.method && (patch.method === "mail" || cur.method === "mail")) throw new Error("보낸 뒤에는 메일과 다른 방법을 서로 바꿀 수 없습니다.");
            out.method = patch.method;
          }
          if ("assigneeId" in patch) out.assigneeId = optional(patch.assigneeId, 60);
          if ("memo" in patch) out.memo = optional(patch.memo);
          if ("sentDate" in patch) {
            if (!wasSent(cur) || cur.mail) throw new Error("보낸 날은 보낸 뒤에, 메일이 아닌 기록만 고칠 수 있습니다.");
            if (!isYmd(patch.sentDate) || patch.sentDate > today) throw new Error("보낸 날은 오늘이거나 지난 날이어야 합니다.");
            out.sentDate = patch.sentDate;
          }
          if ("projectId" in patch) {
            out.projectId = projectId;
            // 프로젝트에도 어느 캠페인에서 왔는지 남긴다
            if (projectId) tx.update(projects.doc(projectId), { outreachId: cur.campaignId, ...stamp });
          }
          if (!Object.keys(out).length) throw new Error("고칠 칸이 없습니다.");
          tx.update(ref, { ...forUpdate(out), ...stamp });
        });
        return NextResponse.json({ ok: true });
      }
      case "send.status": {
        const ref = sends.doc(idOf(body.id, "보낸 기록"));
        if (!(SEND_STATUSES as readonly unknown[]).includes(body.status)) throw new Error("모르는 상태입니다.");
        await db.runTransaction(async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists) throw new Error("보낸 기록이 없습니다.");
          const next = applyStatus({ id: snap.id, ...snap.data() } as SendRecord, body.status as SendStatus, { today, date: optional(body.date, 10) });
          if (!next.ok) throw new Error(next.error);
          const { id: _id, ...doc } = next.value;
          if (body.status === "refused") {
            // 수신거부는 이 캠페인만의 일이 아니다 — 메일을 보낸 주소(없으면 이 곳에 적힌 주소 전부)를 모든 캠페인에서 막는다
            const [t, c] = await Promise.all([doc.targetId ? tx.get(targets.doc(doc.targetId)) : null, doc.clientId ? tx.get(db.collection(NEANDER_COL.clients).doc(doc.clientId)) : null]);
            const list = doc.mail ? [doc.mail.address] : emailsOf(t?.data() as Target | undefined, c?.data() as ClientDoc | undefined).map((e) => e.address);
            const had = list.length ? new Set((await tx.get(consents.where("kind", "==", "refuse"))).docs.map((d) => d.data().address)) : new Set();
            for (const address of list.filter((a) => !had.has(a))) {
              tx.create(consents.doc(), clean({ address, kind: "refuse", date: optional(body.date, 10) ?? today, at: now, by: me, via: `보낸 기록에서 수신거부로 바꿈 (${METHOD_LABEL[doc.method]})`, sendId: snap.id, campaignId: doc.campaignId }));
            }
          }
          tx.set(ref, clean({ ...doc, ...stamp }));
        });
        return NextResponse.json({ ok: true });
      }
      case "send.remove": {
        const ref = sends.doc(idOf(body.id, "보낸 기록"));
        const s = await read<SendRecord>(ref, "보낸 기록");
        if (wasSent(s)) throw new Error("보낸 기록은 지울 수 없습니다. 잘못 눌렀으면 상태를 「보낼 예정」 으로 되돌린 뒤 빼 주세요.");
        await ref.delete();
        return NextResponse.json({ ok: true });
      }
      case "send.draft":
        return NextResponse.json(await createCampaignDraft(db, me, { sendId: idOf(body.id, "보낸 기록"), address: String(body.address ?? ""), acct: String(body.acct ?? ""), origin: originOf(req) }));

      // ---- 수신 동의 · 거부 (더하기만) ----
      case "consent.add": {
        const checked = sanitizeConsent(body.event, today);
        if (!checked.ok) throw new Error(checked.error);
        const e = checked.value;
        if (e.kind === "trade-check") {
          // 지금 끝난 지 6개월 안인 그 거래에만 확인을 남긴다
          const trade = tradeOfAddress(await loadTradeBook(db), e.address, optional((body.event as Record<string, unknown>).clientId, 60));
          if (trade.kind !== "ended" || trade.project.id !== e.projectId) throw new Error("이 거래는 지금 확인할 수 있는 상태가 아닙니다. 화면을 새로 고쳐 주세요.");
        }
        const ref = await consents.add(clean({ ...e, at: now, by: me }));
        return NextResponse.json({ id: ref.id });
      }

      // ---- 프로젝트가 어느 캠페인에서 왔는가 ----
      case "project.link": {
        const outreachId = body.outreachId ? idOf(body.outreachId, "캠페인") : null;
        if (outreachId) await read(campaigns.doc(outreachId), "캠페인");
        await projects.doc(idOf(body.projectId, "프로젝트")).update({ outreachId: outreachId ?? FieldValue.delete(), ...stamp });
        return NextResponse.json({ ok: true });
      }

      // ---- 준비할 일 · 설정 ----
      case "check.save": {
        const patch = (body.patch ?? {}) as Partial<CheckItem>;
        const out: Record<string, unknown> = {};
        if ("text" in patch) {
          out.text = optional(patch.text, 1000);
          if (!out.text) throw new Error("할 일을 적어 주세요.");
        }
        if ("due" in patch) {
          if (patch.due && !isYmd(patch.due)) throw new Error("날짜 형식이 아닙니다.");
          out.due = patch.due || undefined;
        }
        if ("done" in patch) Object.assign(out, { done: patch.done === true, doneAt: patch.done ? now : undefined, doneBy: patch.done ? me : undefined });
        if (body.id) {
          const id = idOf(body.id, "할 일");
          if (!id.startsWith("check-")) throw new Error("할 일을 지정해 주세요.");
          await meta.doc(id).update({ ...forUpdate(out), ...stamp });
          return NextResponse.json({ ok: true });
        }
        if (!out.text) throw new Error("할 일을 적어 주세요.");
        const year = Number(body.year) || Number(today.slice(0, 4));
        const key = shortId();
        await meta.doc(`check-${year}-${key}`).create(clean({ year, key, done: false, ...out, createdAt: now, ...stamp }));
        return NextResponse.json({ ok: true });
      }
      case "check.delete": {
        const id = idOf(body.id, "할 일");
        if (!id.startsWith("check-")) throw new Error("할 일을 지정해 주세요.");
        await meta.doc(id).delete();
        return NextResponse.json({ ok: true });
      }
      case "settings.save": {
        const patch = (body.patch ?? {}) as Record<string, unknown>;
        const out: Record<string, unknown> = {};
        if ("postBase" in patch) {
          const url = sanitizeBaseUrl(patch.postBase);
          if (!url) throw new Error("https:// 로 시작하는 주소를 넣어 주세요.");
          out.postBase = url;
        }
        if ("sender" in patch) {
          const s = (patch.sender ?? {}) as Record<string, unknown>;
          out.sender = clean({ name: optional(s.name, 100), email: optional(s.email, 200), phone: optional(s.phone, 40), address: optional(s.address, 200) });
        }
        await meta.doc("settings").set({ ...out, ...stamp }, { mergeFields: [...Object.keys(out), "updatedAt", "updatedBy"] });
        return NextResponse.json({ ok: true });
      }

      // ---- 조사 자료 ----
      case "research.add": {
        const kind = body.kind as ResearchKind;
        if (!RESEARCH_KINDS.includes(kind)) throw new Error("자료 종류를 골라 주세요.");
        const year = Number(body.year);
        if (!Number.isInteger(year) || year < 2020 || year > 2100) throw new Error("연도를 확인해 주세요.");
        if (!isYmd(body.surveyedAt) || body.surveyedAt > today) throw new Error("조사일을 확인해 주세요.");
        const checked = typeof body.table === "string" ? researchFromTable(kind, body.table) : sanitizeResearch(kind, body.data);
        if (!checked.ok) throw new Error(checked.error);
        const id = researchId(kind, year, body.surveyedAt);
        // create 는 이미 있으면 실패한다 — 지난 자료를 덮지 않는다
        try {
          await research.doc(id).create(clean({ kind, year, surveyedAt: body.surveyedAt, data: checked.value, createdAt: now, createdBy: me }));
        } catch (e) {
          if ((e as { code?: number }).code === 6) return NextResponse.json({ error: "같은 연도 · 조사일의 자료가 이미 있습니다. 조사일을 바꿔 주세요. 지난 자료는 덮지 않습니다." }, { status: 409 });
          throw e;
        }
        return NextResponse.json({ id });
      }
      case "research.confirmDate": {
        const ref = research.doc(idOf(body.id, "자료"));
        const date = isYmd(body.date) && body.date <= today ? body.date : today;
        const url = optional(body.url, 500);
        if (body.confirmed === true && (!url || !/^https?:\/\//.test(url))) throw new Error("어디서 확인했는지 주소를 넣어 주세요.");
        await db.runTransaction(async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists || snap.data()?.kind !== "dates") throw new Error("일정 자료가 없습니다.");
          const data = snap.data()!.data as DatesData;
          const row = data.rows.find((r) => r.id === body.rowId);
          if (!row) throw new Error("일정이 없습니다.");
          if (body.confirmed === true) Object.assign(row, { confirmed: true, confirmedDate: date, confirmedUrl: url, confirmedBy: me });
          else Object.assign(row, { confirmed: false, confirmedDate: undefined, confirmedUrl: undefined, confirmedBy: undefined });
          if (isYmd(body.start) && isYmd(body.end) && body.start <= body.end) Object.assign(row, { start: body.start, end: body.end });
          tx.update(ref, { data: clean(data), ...stamp });
        });
        return NextResponse.json({ ok: true });
      }

      default:
        return NextResponse.json({ error: "알 수 없는 동작입니다." }, { status: 400 });
    }
  } catch (e) {
    return fail(e, `POST`);
  }
}
