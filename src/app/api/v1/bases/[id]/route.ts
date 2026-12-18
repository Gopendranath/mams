import { resource } from "@/lib/api";
import { apiRoute } from "@/lib/http";
import { parseBody, parseParams } from "@/lib/validation";
import { requirePermission } from "@/server/authorization/guards";
import { getBaseService } from "@/server/modules/bases";
import {
  baseIdParamsSchema,
  baseUpdateSchema,
} from "@/server/modules/bases/schema";
import { requireAuth } from "@/server/session";

export const PATCH = apiRoute<{ id: string }>(async (req, ctx, params) => {
  const authCtx = await requireAuth(req, ctx.requestId);
  requirePermission(authCtx, "base:manage");

  const { id } = parseParams(params, baseIdParamsSchema);
  const input = await parseBody(req, baseUpdateSchema);
  return resource(getBaseService().update(authCtx, id, input));
});
