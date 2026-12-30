import { handle, ipOf, limit, notifyLater, readBody } from "@/lib/http";
import { changeAdmin, viewAdmin } from "@/lib/service";

type Ctx = { params: Promise<{ dormId: string }> };
const secretOf = (req: Request) => req.headers.get("x-admin-secret") ?? "";

export const GET = (req: Request, { params }: Ctx) =>
  handle(async (db) => {
    limit(`admin:${ipOf(req)}`, 240, 60_000);
    return viewAdmin(db, (await params).dormId, secretOf(req));
  });

export const POST = (req: Request, { params }: Ctx) =>
  handle(async (db) => {
    limit(`admin:${ipOf(req)}`, 240, 60_000);
    const { view, notices } = await changeAdmin(db, (await params).dormId, secretOf(req), await readBody(req));
    notifyLater(db, notices);
    return view;
  });
