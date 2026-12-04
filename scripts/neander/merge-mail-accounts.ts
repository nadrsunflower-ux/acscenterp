// ============================================================
//  같은 메일 주소를 여러 사람이 따로 연결해 둘로 갈라진 ERP 메일함을 하나로 합친다 (CLI)
// ------------------------------------------------------------
//  예전에는 같은 주소(예: ok@neander.co.kr)를 두 사람이 연결하면 계정 문서가 둘 생겨
//  받은·보낸·임시보관 메일과 읽음 표시가 사람마다 따로 쌓였다. 이제는 두 번째 사람이
//  연결하면 먼저 연결된 메일함에 「함께 쓰는 사람(members)」으로 붙는다
//  (app/api/neander/mail/route.neander.ts connect). 이 스크립트는 그 전에 갈라진 것을 모은다.
//
//    남기는 쪽   먼저 연결한 계정 (connectedAt 이 이른 것)
//    합치는 쪽   메일 문서를 남기는 쪽으로 옮긴다
//                · 받은메일(UIDL 해시 id)이 이미 있으면 새로 넣지 않고 읽음 · 중요만 합친다
//                  (어느 한쪽에서 읽었으면 읽음)
//                · 보낸 메일은 Message-ID 가 같으면 겹친 것으로 본다
//              · 주소록은 횟수를 더하고, 수신확인은 남기는 쪽 키로 옮긴다
//              · 합친 쪽 사람은 남기는 쪽의 members 로, 보내는 이름은 memberNames 로
//              · 합친 쪽 계정 문서는 mergedInto 만 남긴 표지로 바꾼다 — 옛 키로 온 링크가
//                남기는 쪽으로 넘어간다 (store.ts readAccount). 비밀번호 암호문은 지운다.
//              · 합친 쪽의 메일 문서(하위 컬렉션)는 지우지 않는다 — 아무도 읽지 않는 사본
//
//  실행:
//    npx tsx scripts/neander/merge-mail-accounts.ts                    겹친 주소와 할 일을 보여 주기만 한다
//    npx tsx scripts/neander/merge-mail-accounts.ts --apply            실제로 합친다
//    … --address ok@neander.co.kr                                        한 주소만
// ============================================================

import { config } from "dotenv";
config({ path: ".env.local" });

import { initializeApp, cert, getApps } from "firebase-admin/app";
import { FieldValue, getFirestore, type DocumentData, type Firestore } from "firebase-admin/firestore";
import { NEANDER_COL } from "@/lib/neander/collections";

const APPLY = process.argv.includes("--apply");
const ONLY = (() => {
  const i = process.argv.indexOf("--address");
  return i > 0 ? process.argv[i + 1]?.toLowerCase() : undefined;
})();

function init() {
  if (getApps().length > 0) return;
  const b64 = process.env.FIREBASE_SERVICE_ACCOUNT_B64;
  if (!b64) throw new Error("FIREBASE_SERVICE_ACCOUNT_B64 가 없습니다 (.env.local 확인).");
  const sa = JSON.parse(Buffer.from(b64, "base64").toString("utf8"));
  initializeApp({
    credential: cert({ projectId: sa.project_id, clientEmail: sa.client_email, privateKey: sa.private_key }),
  });
}

interface Acc extends DocumentData {
  owner: string;
  user?: string;
  address: string;
  provider?: string;
  name?: string;
  team?: boolean;
  members?: string[];
  memberNames?: Record<string, string>;
  mergedInto?: string;
  connectedAt?: number;
}

interface Contact {
  address: string;
  name?: string;
  count: number;
  last: number;
  manual?: boolean;
}

const userOf = (a: Acc) => a.user ?? a.owner;

/** 읽음 · 중요가 바뀔 때 정렬 키도 같이 (store.ts readPatch · starPatch 와 같은 모양) */
function statePatch(keep: DocumentData, from: DocumentData): DocumentData | null {
  const patch: DocumentData = {};
  if (!keep.read && from.read) {
    patch.read = true;
    patch.byUnread = FieldValue.delete();
    patch.byRead = keep.date ?? 0;
  }
  if (!keep.starred && from.starred) {
    patch.starred = true;
    patch.byStar = keep.date ?? 0;
  }
  return Object.keys(patch).length ? patch : null;
}

async function mergePair(db: Firestore, keep: Acc, from: Acc) {
  const accounts = db.collection(NEANDER_COL.mailAccounts);
  const keepRef = accounts.doc(keep.owner);
  const fromRef = accounts.doc(from.owner);
  console.log(`\n■ ${keep.address}`);
  console.log(`  남기는 쪽  ${keep.owner} (${userOf(keep)} · ${keep.name ?? ""})`);
  console.log(`  합치는 쪽  ${from.owner} (${userOf(from)} · ${from.name ?? ""})`);

  // 남기는 쪽이 이미 본 UIDL — 그런데 받은메일함에 없으면 남기는 쪽이 일부러 안 넣은 것이다
  // (내가 보낸 메일의 사본이라 보낸 메일에 이었거나, 영구 삭제했다). 옮기지 않는다.
  const keepMeta = (await keepRef.collection("meta").doc("uidls").get()).data() ?? {};
  const keepSeen = new Set<string>(keepMeta.seen ?? []);

  const counts = { copied: 0, merged: 0, same: 0 };
  const copiedHashes: string[] = [];
  const copiedSent: DocumentData[] = [];
  for (const col of await fromRef.listCollections()) {
    if (col.id === "meta") continue;
    const snap = await col.get();
    const target = keepRef.collection(col.id);
    let copied = 0;
    let merged = 0;
    let same = 0;
    let skipped = 0;
    for (const d of snap.docs) {
      const v = d.data();
      // 같은 문서 id (받은 메일 = UIDL 해시) 또는 같은 Message-ID
      let hit = await target.doc(d.id).get();
      if (!hit.exists && v.messageId) {
        const q = await target.where("messageId", "==", v.messageId).limit(1).get();
        if (!q.empty) hit = q.docs[0];
      }
      if (hit.exists) {
        const patch = statePatch(hit.data()!, v);
        if (patch) {
          merged++;
          if (APPLY) await hit.ref.update(patch);
        } else same++;
        continue;
      }
      if (col.id !== "sent" && v.uidlHash && keepSeen.has(v.uidlHash)) {
        skipped++;
        console.log(`    건너뜀 (남기는 쪽이 이미 처리): ${v.subject}`);
        continue;
      }
      copied++;
      if (v.uidlHash) copiedHashes.push(v.uidlHash);
      if (col.id === "sent") copiedSent.push(v);
      if (APPLY) await target.doc(d.id).create(v);
    }
    counts.copied += copied;
    counts.merged += merged;
    counts.same += same;
    console.log(`  ${col.id.padEnd(8)} ${snap.size}통 → 새로 ${copied} · 읽음/중요 합침 ${merged} · 이미 같음 ${same} · 건너뜀 ${skipped}`);
  }

  // 합치는 쪽에서 보낸 메일의 사본이 남기는 쪽 받은메일함에 「받은 메일」로 들어와 있다 —
  // 보낸 메일과 한 통이어야 한다 (sync.ts importOne 이 하는 것과 같다). 받은메일함 쪽을 뺀다.
  const dupCopies: FirebaseFirestore.DocumentReference[] = [];
  for (const v of copiedSent) {
    if (!v.messageId) continue;
    const q = await keepRef.collection("inbox").where("messageId", "==", v.messageId).get();
    for (const d of q.docs) {
      if (String(d.get("from")?.address ?? "").toLowerCase() !== keep.address.toLowerCase()) continue;
      dupCopies.push(d.ref);
      console.log(`    받은메일함의 내 사본 빼기: ${d.get("subject")}`);
    }
  }

  // 이미 본 UIDL — 옮긴 받은 메일을 남기는 쪽이 다시 가져오거나 「예전 메일」로 미뤄 두지 않게
  const seen = new Set(keepSeen);
  for (const h of copiedHashes) seen.add(h);
  const copiedSet = new Set(copiedHashes);
  const older = ((keepMeta.older ?? []) as string[]).filter((h) => !copiedSet.has(h));
  console.log(`  예전 메일 목록 ${(keepMeta.older ?? []).length} → ${older.length}`);

  // 주소록 — 횟수는 더하고 최근은 늦은 쪽
  const keepContacts = ((await keepRef.collection("meta").doc("contacts").get()).data()?.list ?? []) as Contact[];
  const fromContacts = ((await fromRef.collection("meta").doc("contacts").get()).data()?.list ?? []) as Contact[];
  const contacts = keepContacts.map((c) => ({ ...c }));
  for (const c of fromContacts) {
    const hit = contacts.find((x) => x.address.toLowerCase() === c.address.toLowerCase());
    if (hit) {
      hit.count += c.count;
      hit.last = Math.max(hit.last, c.last);
      if (!hit.name && c.name) hit.name = c.name;
      if (c.manual) hit.manual = true;
    } else contacts.push({ ...c });
  }
  console.log(`  주소록 ${keepContacts.length} + ${fromContacts.length} → ${contacts.length}`);

  // 서명 — 남기는 쪽에 없을 때만 가져온다
  const keepSig = await keepRef.collection("meta").doc("signatures").get();
  const fromSig = await fromRef.collection("meta").doc("signatures").get();
  const takeSig = !keepSig.exists && fromSig.exists;
  if (takeSig) console.log("  서명: 합치는 쪽 서명을 가져온다");

  const tracks = await db.collection(NEANDER_COL.mailTrack).where("owner", "==", from.owner).get();
  console.log(`  수신확인 ${tracks.size}건 → 남기는 쪽 키로`);

  const person = userOf(from);
  const members = [...new Set([...(keep.members ?? []), person])].filter((m) => m !== userOf(keep));
  const memberNames = { ...(keep.memberNames ?? {}), ...(from.name ? { [person]: from.name } : {}) };
  console.log(`  함께 쓰는 사람: ${[userOf(keep), ...members].join(" · ")} (보내는 이름 ${JSON.stringify(memberNames)})`);

  if (!APPLY) return;
  for (const ref of dupCopies) await ref.delete();
  await keepRef.collection("meta").doc("uidls").set({ seen: [...seen], older });
  await keepRef.collection("meta").doc("contacts").set({ list: contacts.slice(0, 800) });
  if (takeSig) await keepRef.collection("meta").doc("signatures").set(fromSig.data()!);
  for (const t of tracks.docs) await t.ref.update({ owner: keep.owner });
  await keepRef.update({ members, memberNames, olderCount: older.length, stat: null });
  // 합친 쪽은 표지만 — 암호문 · 확인 상태를 버리고 어디로 갔는지만 남긴다
  await fromRef.set({
    owner: from.owner,
    user: person,
    address: from.address,
    provider: from.provider ?? "cafe24",
    connectedAt: from.connectedAt ?? Date.now(),
    mergedInto: keep.owner,
    mergedAt: Date.now(),
  });
  console.log(`  ✔ 합쳤습니다 (새로 ${counts.copied} · 합침 ${counts.merged})`);
}

async function main() {
  init();
  const db = getFirestore();
  const snap = await db.collection(NEANDER_COL.mailAccounts).get();
  const groups = new Map<string, Acc[]>();
  for (const d of snap.docs) {
    const a = { ...(d.data() as Acc), owner: d.id };
    if (a.mergedInto) continue;
    const addr = String(a.address ?? "").toLowerCase();
    if (!addr || (ONLY && addr !== ONLY)) continue;
    const k = `${a.provider ?? "cafe24"} ${addr}`;
    groups.set(k, [...(groups.get(k) ?? []), a]);
  }
  const dups = [...groups.values()].filter((g) => g.length > 1);
  if (!dups.length) {
    console.log("따로 연결돼 갈라진 메일함이 없습니다.");
    return;
  }
  for (const g of dups) {
    g.sort((a, b) => (a.connectedAt ?? 0) - (b.connectedAt ?? 0));
    const [keep, ...rest] = g;
    for (const from of rest) {
      // 합치는 동안 앞의 결과(members)를 다시 읽는다
      const fresh = { ...((await db.collection(NEANDER_COL.mailAccounts).doc(keep.owner).get()).data() as Acc), owner: keep.owner };
      await mergePair(db, fresh, from);
    }
  }
  if (!APPLY) console.log("\n(보여 주기만 했습니다 — 합치려면 --apply)");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
