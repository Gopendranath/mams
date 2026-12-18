import { resource } from "@/lib/api";
import { apiRoute } from "@/lib/http";
import { parseBody, parseParams } from "@/lib/validation";
import { requirePermission } from "@/server/authorization/guards";
import { getEquipmentTypeService } from "@/server/modules/equipment-catalog";
import {
  equipmentTypeIdParamsSchema,
  equipmentTypeUpdateSchema,
} from "@/server/modules/equipment-catalog/schema";
import { requireAuth } from "@/server/session";

export const PATCH = apiRoute<{ id: string }>(async (req, ctx, params) => {
  const authCtx = await requireAuth(req, ctx.requestId);
  requirePermission(authCtx, "equipment:manage");

  const { id } = parseParams(params, equipmentTypeIdParamsSchema);
  const input = await parseBody(req, equipmentTypeUpdateSchema);
  return resource(getEquipmentTypeService().update(authCtx, id, input));
});
