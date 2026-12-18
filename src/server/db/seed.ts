import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { closeDb } from "@/server/db";
import { bases, equipmentTypes } from "@/server/db/schema";
import { withTransaction } from "@/server/db/tx";

/**
 * Reference-data seed (LLD 01 §11, LLD 03). Idempotent: fixed IDs plus
 * `ON CONFLICT DO NOTHING` mean a second run inserts nothing. Safe to run
 * against an existing database; it never updates or deletes rows.
 */

// Fixed IDs keep the seed deterministic across runs and environments.
const SEED_BASES = [
  {
    id: "01930000-0000-7000-8000-000000000001",
    code: "ALPHA",
    name: "Alpha Base",
  },
  {
    id: "01930000-0000-7000-8000-000000000002",
    code: "BRAVO",
    name: "Bravo Base",
  },
] as const;

const SEED_EQUIPMENT_TYPES = [
  {
    id: "01930000-0000-7000-8000-000000000101",
    name: "Utility Truck",
    category: "VEHICLE",
    trackingMode: "QUANTITY",
    unitOfMeasure: "UNIT",
  },
  {
    id: "01930000-0000-7000-8000-000000000102",
    name: "Service Rifle",
    category: "WEAPON",
    trackingMode: "SERIALIZED",
    unitOfMeasure: "UNIT",
  },
  {
    id: "01930000-0000-7000-8000-000000000103",
    name: "Training Ammunition",
    category: "AMMUNITION",
    trackingMode: "QUANTITY",
    unitOfMeasure: "ROUND",
  },
] as const;

export interface SeedResult {
  basesInserted: number;
  equipmentTypesInserted: number;
}

export function seedReferenceData(): SeedResult {
  return withTransaction((tx) => {
    const now = new Date().toISOString();
    let basesInserted = 0;
    let equipmentTypesInserted = 0;

    for (const base of SEED_BASES) {
      basesInserted += tx
        .insert(bases)
        .values({ ...base, isActive: true, createdAt: now, updatedAt: now })
        .onConflictDoNothing()
        .run().changes;
    }

    for (const equipmentType of SEED_EQUIPMENT_TYPES) {
      equipmentTypesInserted += tx
        .insert(equipmentTypes)
        .values({
          ...equipmentType,
          isActive: true,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing()
        .run().changes;
    }

    return { basesInserted, equipmentTypesInserted };
  });
}

function isMain(): boolean {
  const entry = process.argv[1];
  return (
    entry !== undefined &&
    import.meta.url === pathToFileURL(resolve(entry)).href
  );
}

if (isMain()) {
  try {
    const result = seedReferenceData();
    console.log(
      `Reference data seeded: ${result.basesInserted} base(s), ${result.equipmentTypesInserted} equipment type(s) inserted.`,
    );
  } finally {
    closeDb();
  }
}
