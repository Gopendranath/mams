import { collection, resource } from "@/lib/api";
import { apiRoute } from "@/lib/http";
import { parseBody, parseQuery } from "@/lib/validation";
import { requirePermission } from "@/server/authorization/guards";
import { getBaseService } from "@/server/modules/bases";
import {
  baseCreateSchema,
  baseListQuerySchema,
} from "@/server/modules/bases/schema";
import { requireAuth } from "@/server/session";

export const GET = apiRoute(async (req, ctx) => {
  const authCtx = await requireAuth(req, ctx.requestId);
  requirePermission(authCtx, "base:read");

  const query = parseQuery(req.nextUrl, baseListQuerySchema);
  const page = getBaseService().list(authCtx, query);
  return collection(page.items, page.meta);
});

export const POST = apiRoute(async (req, ctx) => {
  const authCtx = await requireAuth(req, ctx.requestId);
  requirePermission(authCtx, "base:manage");

  const input = await parseBody(req, baseCreateSchema);
  return resource(getBaseService().create(authCtx, input), 201);
});
