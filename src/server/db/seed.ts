import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { hashPassword } from "better-auth/crypto";
import { and, eq } from "drizzle-orm";
import { systemClock } from "@/lib/clock";
import { getEnv, type NodeEnv } from "@/lib/env";
import { newId } from "@/lib/ids";
import type { Role } from "@/lib/roles";
import type { AuthContext } from "@/server/authorization/types";
import { closeDb, type Database, getDb } from "@/server/db";
import {
  adjustments,
  assets,
  assignments,
  bases,
  equipmentTypes,
  expenditures,
  purchases,
  transfers,
  user,
  userBaseAccess,
} from "@/server/db/schema";
import { type Tx, withTransaction } from "@/server/db/tx";
import { auditService } from "@/server/modules/audit/audit.service";
import { getAssignmentService } from "@/server/modules/assignments/service";
import type {
  AssignmentDto,
  AssignmentItemInput,
} from "@/server/modules/assignments/types";
import { getExpenditureService } from "@/server/modules/expenditures/service";
import type { ExpenditureItemInput } from "@/server/modules/expenditures/types";
import { createInventoryService } from "@/server/modules/inventory/service";
import { addDays, todayBusinessDate } from "@/server/modules/inventory/types";
import { toClientOperationId } from "@/server/modules/platform/idempotency/service";
import { createRuntimePurchaseService } from "@/server/modules/purchases/runtime";
import type { PurchaseLineInput } from "@/server/modules/purchases/types";
import { getTransferService } from "@/server/modules/transfers";
import type {
  TransferItemInput,
  TransferStatus,
} from "@/server/modules/transfers/types";
import { createCredentialUser } from "@/server/modules/users/credential-provisioner";

/**
 * The one development seed (LLD 01 §11, LLD 02 §5.2, LLD 03-07).
 *
 * It refuses to run in production, is idempotent (fixed references and
 * deterministic existence checks; a second run inserts nothing) and never
 * resets the password of an existing user.
 *
 * - master data: two bases, four equipment types and one account per role;
 * - transactional data: purchases, every transfer status, every assignment
 *   status, expenditures from available and assigned stock, and one Admin
 *   adjustment, all posted through the owning module services so the ledger,
 *   balances, assets, documents and audit trail stay consistent.
 *
 * The shared development password is a well-known value documented in
 * README.md. It is never logged.
 */

export const SEED_PASSWORD = "DevPassword!2026";

const SEED_REQUEST_ID = "seed-development";
const SEED_USER_AGENT = "mams-seed";

// Fixed IDs keep master data deterministic across runs and environments.
export const SEED_BASES = [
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

export const SEED_EQUIPMENT_TYPES = [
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
  {
    id: "01930000-0000-7000-8000-000000000104",
    name: "Field Radio",
    category: "OTHER",
    trackingMode: "SERIALIZED",
    unitOfMeasure: "UNIT",
  },
] as const;

export interface DemoUser {
  email: string;
  name: string;
  role: Role;
  /** Base codes granted in user_base_access; empty for the global Admin. */
  baseCodes: readonly string[];
}

export const DEMO_USERS: readonly DemoUser[] = [
  {
    email: "admin@mams.local",
    name: "Demo Administrator",
    role: "ADMIN",
    baseCodes: [],
  },
  {
    email: "commander@mams.local",
    name: "Demo Base Commander",
    role: "BASE_COMMANDER",
    baseCodes: ["ALPHA"],
  },
  {
    email: "logistics@mams.local",
    name: "Demo Logistics Officer",
    role: "LOGISTICS_OFFICER",
    baseCodes: ["ALPHA", "BRAVO"],
  },
] as const;

/**
 * Unique markers stored on the documents the dataset creates. Every action
 * checks its marker first, so reruns skip it instead of posting twice.
 */
export const SEED_MARKERS = {
  purchaseAlpha: "SEED-PUR-ALPHA-01",
  purchaseBravo: "SEED-PUR-BRAVO-01",
  transferDraft: "SEED-TRF-DRAFT",
  transferDispatched: "SEED-TRF-DISPATCHED",
  transferReceived: "SEED-TRF-RECEIVED",
  transferCancelled: "SEED-TRF-CANCELLED",
  transferReversed: "SEED-TRF-REVERSED",
  assignmentOpen: "SEED-ASG-OPEN",
  assignmentPartial: "SEED-ASG-PARTIAL",
  assignmentReturned: "SEED-ASG-RETURNED",
  returnPartial: "SEED-RET-PARTIAL",
  returnFull: "SEED-RET-FULL",
  expenditureAvailable: "SEED-EXP-AVAILABLE",
  expenditureAssigned: "SEED-EXP-ASSIGNED",
  adjustment: "SEED-ADJ-01",
} as const;

export const SEED_SERIALS = {
  riflesAlpha: [
    "SEED-RIFLE-A-0001",
    "SEED-RIFLE-A-0002",
    "SEED-RIFLE-A-0003",
    "SEED-RIFLE-A-0004",
  ],
  radiosAlpha: ["SEED-RADIO-A-0001", "SEED-RADIO-A-0002"],
  radiosBravo: ["SEED-RADIO-B-0001"],
} as const;

// Indexes into riflesAlpha, named so the dataset reads as a story.
const RIFLE_ASSIGNED = SEED_SERIALS.riflesAlpha[1];
const RIFLE_EXPENDED = SEED_SERIALS.riflesAlpha[2];
const RIFLE_IN_TRANSIT = SEED_SERIALS.riflesAlpha[3];

const EXPENDITURE_AVAILABLE_REASON = `${SEED_MARKERS.expenditureAvailable}: Range training consumption`;
const EXPENDITURE_ASSIGNED_REASON = `${SEED_MARKERS.expenditureAssigned}: Assigned ammunition consumed on exercise`;
const ADJUSTMENT_REASON = `${SEED_MARKERS.adjustment}: Annual stock count correction`;

/** A seed failure with a safe message (never a credential). */
export class SeedError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "SeedError";
  }
}

export interface ReferenceSeedResult {
  basesInserted: number;
  equipmentTypesInserted: number;
}

export interface UserSeedResult {
  created: string[];
  existing: string[];
  /** The Admin account every dataset section runs as. */
  admin: SeedUserRecord;
}

export interface DatasetSeedResult {
  created: string[];
  skipped: string[];
}

export interface SeedReport {
  reference: ReferenceSeedResult;
  users: UserSeedResult;
  dataset: DatasetSeedResult;
}

export interface SeedOptions {
  /** Overrides the process environment; tests use it to prove the gate. */
  nodeEnv?: NodeEnv;
}

/** The development-only gate. Production refuses before any database work. */
export function assertDevelopmentEnvironment(nodeEnv: NodeEnv): void {
  if (nodeEnv === "production") {
    throw new SeedError(
      "Refusing to seed: NODE_ENV is production. Demo data and development credentials must never reach production.",
    );
  }
}

type ReadExecutor = Database | Tx;

// ---------------------------------------------------------------------------
// Master data
// ---------------------------------------------------------------------------

/**
 * Reference data (LLD 01 §11, LLD 03). Fixed IDs plus
 * `ON CONFLICT DO NOTHING`: a second run inserts nothing, and existing rows
 * are never updated or deleted.
 */
export function seedReferenceData(): ReferenceSeedResult {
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

function findBaseIdByCode(
  executor: ReadExecutor,
  code: string,
): string | undefined {
  return executor
    .select({ id: bases.id })
    .from(bases)
    .where(eq(bases.code, code))
    .get()?.id;
}

function requireBaseId(executor: ReadExecutor, code: string): string {
  const id = findBaseIdByCode(executor, code);
  if (!id) {
    throw new SeedError(
      `Base ${code} is missing. Run the reference-data section first.`,
    );
  }
  return id;
}

function findEquipmentTypeIdByName(
  executor: ReadExecutor,
  name: string,
): string | undefined {
  return executor
    .select({ id: equipmentTypes.id })
    .from(equipmentTypes)
    .where(eq(equipmentTypes.name, name))
    .get()?.id;
}

function requireEquipmentTypeId(executor: ReadExecutor, name: string): string {
  const id = findEquipmentTypeIdByName(executor, name);
  if (!id) {
    throw new SeedError(
      `Equipment type ${name} is missing. Run the reference-data section first.`,
    );
  }
  return id;
}

// ---------------------------------------------------------------------------
// Demo users
// ---------------------------------------------------------------------------

function findUserIdByEmail(
  executor: ReadExecutor,
  email: string,
): string | undefined {
  return executor
    .select({ id: user.id })
    .from(user)
    .where(eq(user.email, email))
    .get()?.id;
}

export interface SeedUserRecord {
  id: string;
  email: string;
  name: string;
  role: Role;
}

export function findSeedUser(email: string): SeedUserRecord | undefined {
  const row = getDb()
    .select({
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    })
    .from(user)
    .where(eq(user.email, email))
    .get();
  if (!row) return undefined;
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: (row.role ?? "LOGISTICS_OFFICER") as Role,
  };
}

function ensureBaseAccess(
  userId: string,
  baseCodes: readonly string[],
  grantedBy: string | null,
): void {
  for (const code of baseCodes) {
    withTransaction((tx) => {
      const baseId = requireBaseId(tx, code);
      tx.insert(userBaseAccess)
        .values({
          userId,
          baseId,
          grantedBy,
          createdAt: new Date().toISOString(),
        })
        .onConflictDoNothing()
        .run();
    });
  }
}

/**
 * One account per role with the shared development password. Existing
 * accounts are left completely alone (in particular, their password is never
 * reset); only missing base grants are restored. The password is hashed with
 * Better Auth's own hasher before the transaction opens and is never logged.
 */
export async function seedDevelopmentUsers(
  nodeEnv: NodeEnv = getEnv().NODE_ENV,
): Promise<UserSeedResult> {
  assertDevelopmentEnvironment(nodeEnv);

  const created: string[] = [];
  const existing: string[] = [];

  // scrypt is CPU-bound: hash every missing account before its transaction
  // opens (contract §10). The hashes are independent, so they run together and
  // map back by email; account creation below keeps DEMO_USERS order.
  const missingUsers = DEMO_USERS.filter(
    (demo) => findUserIdByEmail(getDb(), demo.email) === undefined,
  );
  const passwordHashes = await Promise.all(
    missingUsers.map(() => hashPassword(SEED_PASSWORD)),
  );
  const passwordHashByEmail = new Map(
    missingUsers.map(
      (demo, index) => [demo.email, passwordHashes[index]] as const,
    ),
  );

  for (const demo of DEMO_USERS) {
    const existingId = findUserIdByEmail(getDb(), demo.email);
    if (existingId) {
      existing.push(demo.email);
      // The Admin is first in DEMO_USERS, so it is resolvable from here on.
      ensureBaseAccess(
        existingId,
        demo.baseCodes,
        findUserIdByEmail(getDb(), "admin@mams.local") ?? null,
      );
      continue;
    }

    const passwordHash = passwordHashByEmail.get(demo.email);
    if (!passwordHash) {
      throw new SeedError(`No password hash prepared for ${demo.email}.`);
    }
    const inserted = withTransaction((tx) => {
      // Re-check under the write lock in case another process raced the seed.
      if (findUserIdByEmail(tx, demo.email)) return false;

      const userId = newId();
      const now = new Date();
      tx.insert(user)
        .values({
          id: userId,
          name: demo.name,
          email: demo.email,
          emailVerified: true,
          role: demo.role,
          isActive: true,
          createdAt: now,
          updatedAt: now,
        })
        .run();
      createCredentialUser(tx, { userId, passwordHash });

      for (const code of demo.baseCodes) {
        const baseId = requireBaseId(tx, code);
        tx.insert(userBaseAccess)
          .values({
            userId,
            baseId,
            grantedBy: findUserIdByEmail(tx, "admin@mams.local") ?? null,
            createdAt: now.toISOString(),
          })
          .run();
      }
      return true;
    });

    if (inserted) created.push(demo.email);
    else existing.push(demo.email);
  }

  const admin = findSeedUser("admin@mams.local");
  if (!admin) {
    throw new SeedError(
      "admin@mams.local was not created. The Admin is first in DEMO_USERS; check seedDevelopmentUsers.",
    );
  }
  return { created, existing, admin };
}

// ---------------------------------------------------------------------------
// Transactional demo dataset
// ---------------------------------------------------------------------------

interface ActionLog {
  created: string[];
  skipped: string[];
}

function recordAction(log: ActionLog, name: string, changed: boolean): void {
  if (changed) log.created.push(name);
  else log.skipped.push(name);
}

/**
 * Runs `command` once. The marker check is repeated inside the write
 * transaction so a concurrent or previous partial run cannot post twice.
 */
function runGuarded(
  log: ActionLog,
  name: string,
  exists: (executor: ReadExecutor) => boolean,
  command: (tx: Tx) => void,
): void {
  if (exists(getDb())) {
    log.skipped.push(name);
    return;
  }
  const changed = withTransaction((tx) => {
    if (exists(tx)) return false;
    command(tx);
    return true;
  });
  recordAction(log, name, changed);
}

function findPurchaseByReference(
  executor: ReadExecutor,
  reference: string,
): string | undefined {
  return executor
    .select({ id: purchases.id })
    .from(purchases)
    .where(eq(purchases.reference, reference))
    .get()?.id;
}

function findTransferByNotes(
  executor: ReadExecutor,
  notes: string,
): { id: string; status: TransferStatus } | undefined {
  return executor
    .select({ id: transfers.id, status: transfers.status })
    .from(transfers)
    .where(eq(transfers.notes, notes))
    .get();
}

function findAssignmentIdByNotes(
  executor: ReadExecutor,
  notes: string,
): string | undefined {
  return executor
    .select({ id: assignments.id })
    .from(assignments)
    .where(eq(assignments.notes, notes))
    .get()?.id;
}

function findExpenditureByReason(
  executor: ReadExecutor,
  reason: string,
): string | undefined {
  return executor
    .select({ id: expenditures.id })
    .from(expenditures)
    .where(eq(expenditures.reason, reason))
    .get()?.id;
}

function findAdjustmentByReason(
  executor: ReadExecutor,
  reason: string,
): string | undefined {
  return executor
    .select({ id: adjustments.id })
    .from(adjustments)
    .where(eq(adjustments.reason, reason))
    .get()?.id;
}

function findAssetIdBySerial(
  executor: ReadExecutor,
  equipmentTypeId: string,
  serialNumber: string,
): string | undefined {
  return executor
    .select({ id: assets.id })
    .from(assets)
    .where(
      and(
        eq(assets.equipmentTypeId, equipmentTypeId),
        eq(assets.serialNumber, serialNumber),
      ),
    )
    .get()?.id;
}

function requireAssetId(
  executor: ReadExecutor,
  equipmentTypeId: string,
  serialNumber: string,
): string {
  const id = findAssetIdBySerial(executor, equipmentTypeId, serialNumber);
  if (!id) {
    throw new SeedError(
      `Serialized asset ${serialNumber} is missing. The purchase section must run first.`,
    );
  }
  return id;
}

function adminContext(admin: SeedUserRecord): AuthContext {
  return {
    user: {
      id: admin.id,
      email: admin.email,
      name: admin.name,
      role: "ADMIN",
      isActive: true,
    },
    scope: { kind: "all" },
    requestId: SEED_REQUEST_ID,
    ipAddress: null,
    userAgent: SEED_USER_AGENT,
  };
}

interface PurchaseSpec {
  name: string;
  reference: string;
  baseId: string;
  purchaseDate: string;
  items: PurchaseLineInput[];
}

interface TransferSpec {
  name: string;
  marker: string;
  target: TransferStatus;
  sourceBaseId: string;
  destinationBaseId: string;
  items: TransferItemInput[];
}

interface AssignmentReturnSpec {
  equipmentTypeId: string;
  quantity: number;
  marker: string;
}

interface AssignmentSpec {
  name: string;
  marker: string;
  baseId: string;
  assignedAt: string;
  items: AssignmentItemInput[];
  /** Applied once; the item's returned quantity is the existence check. */
  return?: AssignmentReturnSpec;
}

interface DatasetContext {
  log: ActionLog;
  admin: SeedUserRecord;
  auth: AuthContext;
  baseIds: Record<"ALPHA" | "BRAVO", string>;
  equipmentIds: Record<"truck" | "rifle" | "ammo" | "radio", string>;
  today: string;
}

function seedPurchases(context: DatasetContext): void {
  const { log, auth, baseIds, equipmentIds } = context;
  const purchaseService = createRuntimePurchaseService();
  const meta = {
    requestId: SEED_REQUEST_ID,
    ipAddress: null,
    userAgent: SEED_USER_AGENT,
  };
  const startDate = addDays(context.today, -30);

  const specs: PurchaseSpec[] = [
    {
      name: "purchase:ALPHA",
      reference: SEED_MARKERS.purchaseAlpha,
      baseId: baseIds.ALPHA,
      purchaseDate: startDate,
      items: [
        {
          equipmentTypeId: equipmentIds.rifle,
          assetSerialNumbers: [...SEED_SERIALS.riflesAlpha],
        },
        { equipmentTypeId: equipmentIds.truck, quantity: 6 },
        { equipmentTypeId: equipmentIds.ammo, quantity: 1000 },
        {
          equipmentTypeId: equipmentIds.radio,
          assetSerialNumbers: [...SEED_SERIALS.radiosAlpha],
        },
      ],
    },
    {
      name: "purchase:BRAVO",
      reference: SEED_MARKERS.purchaseBravo,
      baseId: baseIds.BRAVO,
      purchaseDate: addDays(startDate, 5),
      items: [
        { equipmentTypeId: equipmentIds.truck, quantity: 2 },
        { equipmentTypeId: equipmentIds.ammo, quantity: 200 },
        {
          equipmentTypeId: equipmentIds.radio,
          assetSerialNumbers: [...SEED_SERIALS.radiosBravo],
        },
      ],
    },
  ];

  for (const spec of specs) {
    runGuarded(
      log,
      spec.name,
      (executor) =>
        findPurchaseByReference(executor, spec.reference) !== undefined,
      (tx) => {
        purchaseService.create(
          tx,
          {
            baseId: spec.baseId,
            purchaseDate: spec.purchaseDate,
            reference: spec.reference,
            items: spec.items,
          },
          auth,
          spec.reference,
          meta,
        );
      },
    );
  }
}

/** Drives one transfer from its current state to `spec.target`. */
function seedTransfer(context: DatasetContext, spec: TransferSpec): void {
  const { log, auth } = context;
  const service = getTransferService();
  const ctx = {
    ...auth,
    ipAddress: null,
    userAgent: SEED_USER_AGENT,
  };

  let changed = false;
  let row = findTransferByNotes(getDb(), spec.marker);
  if (!row) {
    withTransaction((tx) => {
      service.create(
        tx,
        {
          sourceBaseId: spec.sourceBaseId,
          destinationBaseId: spec.destinationBaseId,
          notes: spec.marker,
          items: spec.items,
          clientOperationId: toClientOperationId(auth.user.id, spec.marker),
        },
        ctx,
      );
    });
    changed = true;
    row = findTransferByNotes(getDb(), spec.marker);
  }
  if (!row) {
    throw new SeedError(`Transfer ${spec.marker} was not created.`);
  }

  while (row.status !== spec.target) {
    const transferId = row.id;
    const status = row.status;
    if (spec.target === "DRAFT") {
      throw new SeedError(
        `Transfer ${spec.marker} is ${status}, expected DRAFT.`,
      );
    }
    if (spec.target === "CANCELLED") {
      if (status !== "DRAFT") {
        throw new SeedError(
          `Transfer ${spec.marker} is ${status}; only a draft can be cancelled.`,
        );
      }
      withTransaction((tx) => {
        service.cancel(
          tx,
          transferId,
          { reason: "Seed demo cancellation" },
          ctx,
        );
      });
    } else if (spec.target === "DISPATCHED") {
      if (status !== "DRAFT") {
        throw new SeedError(
          `Transfer ${spec.marker} is ${status}, expected DRAFT to dispatch.`,
        );
      }
      withTransaction((tx) => {
        service.dispatch(tx, transferId, {}, ctx);
      });
    } else if (spec.target === "RECEIVED") {
      if (status === "DRAFT") {
        withTransaction((tx) => {
          service.dispatch(tx, transferId, {}, ctx);
        });
      } else if (status === "DISPATCHED") {
        withTransaction((tx) => {
          service.receive(tx, transferId, {}, ctx);
        });
      } else {
        throw new SeedError(
          `Transfer ${spec.marker} is ${status}; cannot reach RECEIVED.`,
        );
      }
    } else if (spec.target === "REVERSED") {
      if (status === "DRAFT") {
        withTransaction((tx) => {
          service.dispatch(tx, transferId, {}, ctx);
        });
      } else if (status === "DISPATCHED") {
        withTransaction((tx) => {
          service.reverse(
            tx,
            transferId,
            { reason: "Seed demo reversal" },
            ctx,
          );
        });
      } else {
        throw new SeedError(
          `Transfer ${spec.marker} is ${status}; cannot reach REVERSED.`,
        );
      }
    } else {
      throw new SeedError(`Unsupported transfer target ${spec.target}.`);
    }

    changed = true;
    row = findTransferByNotes(getDb(), spec.marker);
    if (!row) {
      throw new SeedError(`Transfer ${spec.marker} disappeared.`);
    }
  }

  recordAction(log, spec.name, changed);
}

function seedTransfers(context: DatasetContext): void {
  const { baseIds, equipmentIds } = context;

  const specs: TransferSpec[] = [
    {
      name: "transfer:DRAFT",
      marker: SEED_MARKERS.transferDraft,
      target: "DRAFT",
      sourceBaseId: baseIds.ALPHA,
      destinationBaseId: baseIds.BRAVO,
      items: [{ equipmentTypeId: equipmentIds.truck, quantity: 1 }],
    },
    {
      name: "transfer:DISPATCHED",
      marker: SEED_MARKERS.transferDispatched,
      target: "DISPATCHED",
      sourceBaseId: baseIds.ALPHA,
      destinationBaseId: baseIds.BRAVO,
      items: [
        { equipmentTypeId: equipmentIds.ammo, quantity: 100 },
        {
          equipmentTypeId: equipmentIds.rifle,
          assetIds: [
            requireAssetId(getDb(), equipmentIds.rifle, RIFLE_IN_TRANSIT),
          ],
        },
      ],
    },
    {
      name: "transfer:RECEIVED",
      marker: SEED_MARKERS.transferReceived,
      target: "RECEIVED",
      sourceBaseId: baseIds.ALPHA,
      destinationBaseId: baseIds.BRAVO,
      items: [{ equipmentTypeId: equipmentIds.truck, quantity: 2 }],
    },
    {
      name: "transfer:CANCELLED",
      marker: SEED_MARKERS.transferCancelled,
      target: "CANCELLED",
      sourceBaseId: baseIds.BRAVO,
      destinationBaseId: baseIds.ALPHA,
      items: [{ equipmentTypeId: equipmentIds.ammo, quantity: 10 }],
    },
    {
      name: "transfer:REVERSED",
      marker: SEED_MARKERS.transferReversed,
      target: "REVERSED",
      sourceBaseId: baseIds.ALPHA,
      destinationBaseId: baseIds.BRAVO,
      items: [{ equipmentTypeId: equipmentIds.ammo, quantity: 50 }],
    },
  ];

  for (const spec of specs) seedTransfer(context, spec);
}

/**
 * Ensures one assignment exists, then applies its optional return exactly
 * once. Returns the current DTO so later actions can consume its items.
 */
async function seedAssignment(
  context: DatasetContext,
  spec: AssignmentSpec,
): Promise<AssignmentDto> {
  const { log, auth } = context;
  const service = getAssignmentService();

  let changed = false;
  let assignmentId = findAssignmentIdByNotes(getDb(), spec.marker);
  if (!assignmentId) {
    const result = withTransaction((tx) =>
      service.create(
        tx,
        auth,
        {
          baseId: spec.baseId,
          assignee: {
            name: `Seed Assignee ${spec.marker}`,
            serviceNumber: `SN-${spec.marker}`,
            rank: "Captain",
            unit: "Demo Training Unit",
          },
          assignedAt: spec.assignedAt,
          notes: spec.marker,
          items: spec.items,
        },
        { idempotencyKey: spec.marker },
      ),
    );
    if (!result.body) {
      throw new SeedError(`Assignment ${spec.marker} returned no body.`);
    }
    assignmentId = result.body.id;
    changed = true;
  }

  const targetAssignmentId = assignmentId;
  let dto = await service.getById(auth, targetAssignmentId);
  const returnSpec = spec.return;
  if (returnSpec) {
    const item = dto.items.find(
      (entry) => entry.equipmentTypeId === returnSpec.equipmentTypeId,
    );
    if (!item) {
      throw new SeedError(
        `Assignment ${spec.marker} has no item to return for its return spec.`,
      );
    }
    if (item.returnedQty === 0) {
      const returnMarker = returnSpec.marker;
      const returnedItemId = item.id;
      withTransaction((tx) => {
        service.returnItems(
          tx,
          auth,
          targetAssignmentId,
          {
            notes: returnMarker,
            items: [
              {
                assignmentItemId: returnedItemId,
                quantity: returnSpec.quantity,
              },
            ],
          },
          { idempotencyKey: returnMarker },
        );
      });
      changed = true;
      dto = await service.getById(auth, targetAssignmentId);
    }
  }

  recordAction(log, spec.name, changed);
  return dto;
}

function seedExpenditures(
  context: DatasetContext,
  partialAssignment: AssignmentDto,
): void {
  const { log, auth, baseIds, equipmentIds, today } = context;
  const service = getExpenditureService();
  const expendedAt = addDays(today, -3);

  runGuarded(
    log,
    "expenditure:AVAILABLE",
    (executor) =>
      findExpenditureByReason(executor, EXPENDITURE_AVAILABLE_REASON) !==
      undefined,
    (tx) => {
      const items: ExpenditureItemInput[] = [
        { equipmentTypeId: equipmentIds.ammo, quantity: 50 },
        {
          equipmentTypeId: equipmentIds.rifle,
          quantity: 1,
          assetId: requireAssetId(tx, equipmentIds.rifle, RIFLE_EXPENDED),
        },
      ];
      service.create(
        tx,
        auth,
        {
          baseId: baseIds.ALPHA,
          expendedAt,
          reason: EXPENDITURE_AVAILABLE_REASON,
          notes: "Available stock consumed by a range detail.",
          items,
        },
        { idempotencyKey: SEED_MARKERS.expenditureAvailable },
      );
    },
  );

  runGuarded(
    log,
    "expenditure:ASSIGNED",
    (executor) =>
      findExpenditureByReason(executor, EXPENDITURE_ASSIGNED_REASON) !==
      undefined,
    (tx) => {
      const item = partialAssignment.items.find(
        (entry) => entry.equipmentTypeId === equipmentIds.ammo,
      );
      if (!item) {
        throw new SeedError(
          `Assignment ${SEED_MARKERS.assignmentPartial} has no ammunition item.`,
        );
      }
      service.create(
        tx,
        auth,
        {
          baseId: baseIds.ALPHA,
          expendedAt,
          reason: EXPENDITURE_ASSIGNED_REASON,
          notes: "Assigned stock consumed before the member returned it.",
          items: [
            {
              equipmentTypeId: equipmentIds.ammo,
              quantity: 30,
              assignmentItemId: item.id,
            },
          ],
        },
        { idempotencyKey: SEED_MARKERS.expenditureAssigned },
      );
    },
  );
}

function seedAdjustment(context: DatasetContext): void {
  const { log, admin, baseIds, equipmentIds, today } = context;
  const inventory = createInventoryService({
    clock: systemClock,
    audit: auditService,
    auditContext: {
      actorId: admin.id,
      correlationId: SEED_REQUEST_ID,
      ipAddress: null,
      userAgent: SEED_USER_AGENT,
    },
  });

  runGuarded(
    log,
    "adjustment:AMMO:+25",
    (executor) =>
      findAdjustmentByReason(executor, ADJUSTMENT_REASON) !== undefined,
    (tx) => {
      inventory.postAdjustment(tx, {
        baseId: baseIds.ALPHA,
        equipmentTypeId: equipmentIds.ammo,
        quantityDelta: 25,
        reason: ADJUSTMENT_REASON,
        occurredAt: today,
        actorId: admin.id,
      });
    },
  );
}

/**
 * The representative transactional dataset. Every write goes through the
 * owning module service; existence checks read the marker column directly.
 */
export async function seedDemoDataset(
  admin: SeedUserRecord,
): Promise<DatasetSeedResult> {
  const log: ActionLog = { created: [], skipped: [] };
  const context: DatasetContext = {
    log,
    admin,
    auth: adminContext(admin),
    baseIds: {
      ALPHA: requireBaseId(getDb(), "ALPHA"),
      BRAVO: requireBaseId(getDb(), "BRAVO"),
    },
    equipmentIds: {
      truck: requireEquipmentTypeId(getDb(), "Utility Truck"),
      rifle: requireEquipmentTypeId(getDb(), "Service Rifle"),
      ammo: requireEquipmentTypeId(getDb(), "Training Ammunition"),
      radio: requireEquipmentTypeId(getDb(), "Field Radio"),
    },
    today: todayBusinessDate(systemClock),
  };

  seedPurchases(context);
  seedTransfers(context);

  const assignedAt = addDays(context.today, -10);
  await seedAssignment(context, {
    name: "assignment:OPEN",
    marker: SEED_MARKERS.assignmentOpen,
    baseId: context.baseIds.ALPHA,
    assignedAt,
    items: [
      { equipmentTypeId: context.equipmentIds.truck, quantity: 2 },
      {
        equipmentTypeId: context.equipmentIds.rifle,
        assetIds: [
          requireAssetId(getDb(), context.equipmentIds.rifle, RIFLE_ASSIGNED),
        ],
      },
    ],
  });
  const partial = await seedAssignment(context, {
    name: "assignment:PARTIALLY_RETURNED",
    marker: SEED_MARKERS.assignmentPartial,
    baseId: context.baseIds.ALPHA,
    assignedAt,
    items: [{ equipmentTypeId: context.equipmentIds.ammo, quantity: 100 }],
    return: {
      equipmentTypeId: context.equipmentIds.ammo,
      quantity: 40,
      marker: SEED_MARKERS.returnPartial,
    },
  });
  await seedAssignment(context, {
    name: "assignment:RETURNED",
    marker: SEED_MARKERS.assignmentReturned,
    baseId: context.baseIds.ALPHA,
    assignedAt,
    items: [{ equipmentTypeId: context.equipmentIds.truck, quantity: 1 }],
    return: {
      equipmentTypeId: context.equipmentIds.truck,
      quantity: 1,
      marker: SEED_MARKERS.returnFull,
    },
  });

  seedExpenditures(context, partial);
  seedAdjustment(context);

  return { created: log.created, skipped: log.skipped };
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

/**
 * Runs every section in order. A second run inserts nothing: reference rows
 * conflict, users exist and every dataset action is marker-guarded.
 */
export async function seedDevelopmentDatabase(
  options: SeedOptions = {},
): Promise<SeedReport> {
  const nodeEnv = options.nodeEnv ?? getEnv().NODE_ENV;
  assertDevelopmentEnvironment(nodeEnv);

  const reference = seedReferenceData();
  const users = await seedDevelopmentUsers(nodeEnv);
  const dataset = await seedDemoDataset(users.admin);
  return { reference, users, dataset };
}

function printReport(report: SeedReport): void {
  console.log("Development seed complete.");
  console.log(
    `  Reference data: ${report.reference.basesInserted} base(s), ${report.reference.equipmentTypesInserted} equipment type(s) inserted.`,
  );
  console.log(
    `  Users: ${report.users.created.length} created, ${report.users.existing.length} existing.`,
  );
  console.log(
    `  Demo dataset: ${report.dataset.created.length} action(s) created, ${report.dataset.skipped.length} skipped.`,
  );
  for (const name of report.dataset.created)
    console.log(`    created: ${name}`);
  console.log("  Demo accounts (development only):");
  for (const demo of DEMO_USERS) {
    console.log(`    ${demo.role}: ${demo.email}`);
  }
}

function isMain(): boolean {
  const entry = process.argv[1];
  return (
    entry !== undefined &&
    import.meta.url === pathToFileURL(resolve(entry)).href
  );
}

if (isMain()) {
  seedDevelopmentDatabase()
    .then((report) => {
      printReport(report);
    })
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : "Seed failed.");
      if (
        error instanceof SeedError &&
        error.cause instanceof Error &&
        error.cause.message !== error.message
      ) {
        console.error(error.cause.message);
      }
      process.exitCode = 1;
    })
    .finally(() => {
      closeDb();
    });
}
