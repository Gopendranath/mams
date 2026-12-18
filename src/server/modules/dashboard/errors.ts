import { NotFoundError } from "@/lib/errors";

/** One 404 shape for both dashboard resources (LLD 08 §10). */
export function baseNotFound(): NotFoundError {
  return new NotFoundError("Base not found.", { resource: "base" });
}

export function equipmentTypeNotFound(equipmentTypeId: string): NotFoundError {
  return new NotFoundError("Equipment type not found.", {
    resource: "equipmentType",
    equipmentTypeId,
  });
}
