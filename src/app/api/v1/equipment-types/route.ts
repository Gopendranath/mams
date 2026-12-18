import { collection, resource } from "@/lib/api";
import { apiRoute } from "@/lib/http";
import { parseBody, parseQuery } from "@/lib/validation";
import { requirePermission } from "@/server/authorization/guards";
import { getEquipmentTypeService } from "@/server/modules/equipment-catalog";
import {
  equipmentTypeCreateSchema,
  equipmentTypeListQuerySchema,
} from "@/server/modules/equipment-catalog/schema";
import { requireAuth } from "@/server/session";

export const GET = apiRoute(async (req, ctx) => {
  const authCtx = await requireAuth(req, ctx.requestId);
  requirePermission(authCtx, "equipment:read");

  const query = parseQuery(req.nextUrl, equipmentTypeListQuerySchema);
  const page = getEquipmentTypeService().list(query);
  return collection(page.items, page.meta);
});

export const POST = apiRoute(async (req, ctx) => {
  const authCtx = await requireAuth(req, ctx.requestId);
  requirePermission(authCtx, "equipment:manage");

  const input = await parseBody(req, equipmentTypeCreateSchema);
  return resource(getEquipmentTypeService().create(authCtx, input), 201);
});
