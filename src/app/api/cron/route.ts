import { timingSafeEqual } from "node:crypto";
import { handle } from "@/lib/http";
import { sendNotices } from "@/lib/push";
import { AppError, sha256, sweep } from "@/lib/service";

export const POST = (req: Request) =>
  handle(async (db) => {
    const secret = process.env.CRON_SECRET;
    const given = req.headers.get("authorization") ?? "";
    if (!secret || !timingSafeEqual(Buffer.from(sha256(given)), Buffer.from(sha256(`Bearer ${secret}`)))) {
      throw new AppError("forbidden");
    }
    const notices = await sweep(db);
    await sendNotices(db, notices);
    return { notices: notices.length };
  });
