import { collection, resource } from "@/lib/api";
import { apiRoute } from "@/lib/http";
import { parseBody, parseQuery } from "@/lib/validation";
import { getUserAdminService } from "@/server/modules/users";
import {
  createUserSchema,
  listUsersQuerySchema,
} from "@/server/modules/users/schema";
import { requirePermission } from "@/server/authorization/guards";
import { requireAuth } from "@/server/session";

export const GET = apiRoute(async (req, ctx) => {
  const authCtx = await requireAuth(req, ctx.requestId);
  requirePermission(authCtx, "user:manage");
  const query = parseQuery(new URL(req.url), listUsersQuerySchema);
  const page = await getUserAdminService().listUsers(authCtx, query);
  return collection(page.items, page.meta);
});

export const POST = apiRoute(async (req, ctx) => {
  const authCtx = await requireAuth(req, ctx.requestId);
  requirePermission(authCtx, "user:manage");
  const input = await parseBody(req, createUserSchema);
  const created = await getUserAdminService().createUser(authCtx, input);
  return resource(created, 201);
});
