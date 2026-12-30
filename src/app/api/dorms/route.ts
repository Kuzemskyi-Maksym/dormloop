import { handle, ipOf, limit, readBody } from "@/lib/http";
import { createDorm } from "@/lib/service";

export const POST = (req: Request) =>
  handle(async (db) => {
    limit(`dorm:${ipOf(req)}`, 20, 60 * 60_000);
    return createDorm(db, await readBody(req));
  });
