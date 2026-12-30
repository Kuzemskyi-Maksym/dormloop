import * as webpush from "web-push";
import type { Db } from "./db";
import type { LaundryNotice } from "./service";
import type { Notice } from "./transition";

interface SubRow {
  endpoint: string;
  p256dh: string;
  auth: string;
  lang: "uk" | "en";
}

export function noticeText(n: Notice, lang: "uk" | "en"): { title: string; body: string } {
  const uk = lang === "uk";
  const washer = n.kind === "washer";
  const what = uk ? `${washer ? "Пралка" : "Сушарка"} ${n.label ?? ""}` : `${washer ? "Washer" : "Dryer"} ${n.label ?? ""}`;
  switch (n.type) {
    case "done":
      return uk
        ? { title: "Готово, забери речі", body: `${what.trim()} закінчила. Хтось може чекати.` }
        : { title: "Done, pick up your laundry", body: `${what.trim()} has finished. Someone may be waiting.` };
    case "called":
      return uk
        ? { title: "Твоя черга", body: `${washer ? "Пралка вільна" : "Сушарка вільна"}. Тримаємо її для тебе 10 хвилин.` }
        : { title: "It is your turn", body: `A ${washer ? "washer" : "dryer"} is free. We hold it for you for 10 minutes.` };
    case "moved":
      return uk
        ? { title: "Твої речі переставили", body: `${what.trim()} була потрібна наступному. Речі поруч із машиною.` }
        : { title: "Your laundry was moved", body: `${what.trim()} was needed by the next person. Your things are next to it.` };
  }
}

export async function sendNotices(db: Db, notices: LaundryNotice[]): Promise<void> {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey || notices.length === 0) return;
  const vapidDetails = { subject: process.env.VAPID_SUBJECT || "https://example.com", publicKey, privateKey };

  await Promise.all(
    notices.map(async (n) => {
      const subs = await db.select<SubRow>("push_subs", [["device_id", "eq", n.device]], { limit: 10 });
      await Promise.all(
        subs.map(async (s) => {
          try {
            await webpush.sendNotification(
              { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
              JSON.stringify({ ...noticeText(n, s.lang), url: `/l/${n.code}` }),
              { vapidDetails, TTL: 1800, urgency: "high", timeout: 8000 },
            );
          } catch (e) {
            const status = (e as { statusCode?: number }).statusCode;
            // 404 and 410 mean that the browser has dropped this subscription.
            if (status === 404 || status === 410) await db.remove("push_subs", [["endpoint", "eq", s.endpoint]]);
            else console.error("push failed", status ?? e);
          }
        }),
      );
    }),
  );
}
