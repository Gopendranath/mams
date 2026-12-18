import { resource } from "@/lib/api";
import { apiRoute } from "@/lib/http";
import { parseBody, parseParams } from "@/lib/validation";
import { requirePermission } from "@/server/authorization/guards";
import { getUserAdminService } from "@/server/modules/users";
import {
  updateUserSchema,
  userIdParamsSchema,
} from "@/server/modules/users/schema";
import { requireAuth } from "@/server/session";

export const PATCH = apiRoute<{ id: string }>(async (req, ctx, params) => {
  const authCtx = await requireAuth(req, ctx.requestId);
  requirePermission(authCtx, "user:manage");
  const { id } = parseParams(params, userIdParamsSchema);
  const input = await parseBody(req, updateUserSchema);
  const updated = await getUserAdminService().updateUser(authCtx, id, input);
  return resource(updated);
});
