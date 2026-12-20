// 매장 기기 알림 열쇠 정하기 — acscent 사이트(Vercel ERP_DEVICE_ALERT_TOKEN)와 같은 값을 환경변수로 넘긴다. 해시만 남는다.
//   DEVICE_ALERT_TOKEN=<열쇠> npx tsx scripts/neander/device-alert-token.ts
// 받는 사람을 따로 하려면 neander_fin_settings/device-alert 의 recipients(노션 계정 메일) — 없으면 돈 나가는 날의 받는 사람.

import { config } from "dotenv";
config({ path: ".env.local" });

import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { createHash } from "crypto";
import { NEANDER_COL } from "@/lib/neander/collections";

async function main() {
  const token = (process.env.DEVICE_ALERT_TOKEN ?? "").trim();
  if (!token) throw new Error("DEVICE_ALERT_TOKEN 환경변수로 열쇠를 넘겨 주세요.");
  if (!getApps().length) {
    const b64 = process.env.FIREBASE_SERVICE_ACCOUNT_B64;
    if (!b64) throw new Error("FIREBASE_SERVICE_ACCOUNT_B64 가 없습니다 (.env.local 확인).");
    const sa = JSON.parse(Buffer.from(b64, "base64").toString("utf8"));
    initializeApp({ credential: cert({ projectId: sa.project_id, clientEmail: sa.client_email, privateKey: sa.private_key }) });
  }
  if (token.length < 32) throw new Error("열쇠가 너무 짧습니다(32자 이상).");
  // device-alert.ts 의 deviceAlertTokenOk 와 같은 해시(sha256 hex)
  const tokenHash = createHash("sha256").update(token, "utf8").digest("hex");
  await getFirestore().collection(NEANDER_COL.finSettings).doc("device-alert").set({ tokenHash, tokenSetAt: Date.now() }, { merge: true });
  console.log("기기 알림 열쇠를 정했습니다(해시만 저장).");
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
