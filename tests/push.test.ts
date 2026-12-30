import { createECDH, randomBytes } from "node:crypto";
import { beforeEach, expect, it, vi } from "vitest";
import * as webpush from "web-push";
import type { Db } from "@/lib/db";
import { noticeText, sendNotices } from "@/lib/push";

vi.mock("web-push", async (original) => ({ ...(await original<typeof webpush>()), sendNotification: vi.fn() }));
const send = vi.mocked(webpush.sendNotification);

const browser = createECDH("prime256v1");
const notice = { device: "anna", type: "done", kind: "washer", label: "2", code: "abc2345" } as const;
const sub = {
  endpoint: "https://fcm.googleapis.com/x",
  p256dh: browser.generateKeys("base64url"),
  auth: randomBytes(16).toString("base64url"),
  lang: "en",
};
const remove = vi.fn(async () => {});
const db = { select: async () => [sub], remove } as unknown as Db;

beforeEach(() => {
  send.mockReset();
  remove.mockClear();
  const keys = webpush.generateVAPIDKeys();
  vi.stubEnv("NEXT_PUBLIC_VAPID_PUBLIC_KEY", keys.publicKey);
  vi.stubEnv("VAPID_PRIVATE_KEY", keys.privateKey);
});

it("sends the text in the subscriber's language with a link to the laundry", async () => {
  send.mockResolvedValue({ statusCode: 201, body: "", headers: {} });
  await sendNotices(db, [notice]);
  const [target, payload, options] = send.mock.calls[0]!;
  expect(JSON.parse(payload as string)).toEqual({ ...noticeText(notice, "en"), url: "/l/abc2345" });
  expect(noticeText(notice, "uk").body).toContain("Пралка 2");
  // The real library accepts our arguments: it signs and encrypts the message.
  const request = webpush.generateRequestDetails(target, payload as string, options) as { headers: object };
  expect(request.headers).toMatchObject({ "Content-Encoding": "aes128gcm", TTL: 1800, Urgency: "high" });
});

it("forgets a subscription the browser has dropped, and keeps it after a temporary failure", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  send.mockRejectedValueOnce({ statusCode: 503 });
  await sendNotices(db, [notice]);
  expect(remove).not.toHaveBeenCalled();
  send.mockRejectedValueOnce({ statusCode: 410 });
  await sendNotices(db, [notice]);
  expect(remove).toHaveBeenCalledWith("push_subs", [["endpoint", "eq", sub.endpoint]]);
});
