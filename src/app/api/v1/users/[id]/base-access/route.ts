import { resource } from "@/lib/api";
import { apiRoute } from "@/lib/http";
import { parseBody, parseParams } from "@/lib/validation";
import { requirePermission } from "@/server/authorization/guards";
import { getUserAdminService } from "@/server/modules/users";
import {
  replaceBaseAccessSchema,
  userIdParamsSchema,
} from "@/server/modules/users/schema";
import { requireAuth } from "@/server/session";

export const PUT = apiRoute<{ id: string }>(async (req, ctx, params) => {
  const authCtx = await requireAuth(req, ctx.requestId);
  requirePermission(authCtx, "user:manage");
  const { id } = parseParams(params, userIdParamsSchema);
  const input = await parseBody(req, replaceBaseAccessSchema);
  const updated = await getUserAdminService().replaceBaseAccess(
    authCtx,
    id,
    input,
  );
  return resource(updated);
});
