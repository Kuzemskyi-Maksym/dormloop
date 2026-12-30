import { deviceOf, handle, limit, readBody } from "@/lib/http";
import { saveSubscription } from "@/lib/service";

export const POST = (req: Request) =>
  handle(async (db) => {
    const device = deviceOf(req);
    limit(`push:${device}`, 20, 60_000);
    await saveSubscription(db, device, await readBody(req));
    return { ok: true };
  });
