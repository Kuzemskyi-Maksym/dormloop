import { deviceOf, handle, ipOf, limit, readBody } from "@/lib/http";
import { changeItems, listItems } from "@/lib/service";

type Ctx = { params: Promise<{ code: string }> };

export const GET = (req: Request, { params }: Ctx) =>
  handle(async (db) => listItems(db, (await params).code, deviceOf(req, false)));

export const POST = (req: Request, { params }: Ctx) =>
  handle(async (db) => {
    const device = deviceOf(req);
    limit(`items:${device}`, 20, 60_000);
    limit(`items-ip:${ipOf(req)}`, 200, 60 * 60_000);
    return changeItems(db, (await params).code, device, await readBody(req));
  });
