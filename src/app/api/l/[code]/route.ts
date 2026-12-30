import { deviceOf, handle, limit, notifyLater, readBody } from "@/lib/http";
import { actOnLaundry, viewLaundry } from "@/lib/service";

type Ctx = { params: Promise<{ code: string }> };

export const GET = (req: Request, { params }: Ctx) =>
  handle(async (db) => {
    const { view, notices } = await viewLaundry(db, (await params).code, deviceOf(req, false));
    notifyLater(db, notices);
    return view;
  });

export const POST = (req: Request, { params }: Ctx) =>
  handle(async (db) => {
    const device = deviceOf(req);
    limit(`act:${device}`, 40, 60_000);
    const { view, notices } = await actOnLaundry(db, (await params).code, device, await readBody(req));
    notifyLater(db, notices);
    return view;
  });
