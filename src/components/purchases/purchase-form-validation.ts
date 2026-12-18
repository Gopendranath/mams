import type {
  EquipmentOption,
  IssueMap,
  LineDraft,
  PurchaseDraft,
} from "./types";

/**
 * Client-side mirror of the server's purchase rules (LLD 05 §7.1). The
 * server stays authoritative: this only shortens the feedback loop and keeps
 * messages attached to fields.
 */

export const MAX_LINES = 100;
export const MAX_QUANTITY = 1_000_000;
export const MAX_SERIALS = 500;
export const MAX_SERIAL_LENGTH = 64;
export const MAX_REFERENCE = 200;

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

export const controlIds = {
  base: "purchase-base",
  date: "purchase-date",
  reference: "purchase-reference",
  lines: "purchase-lines",
  lineType: (key: string) => `line-${key}-type`,
  lineQuantity: (key: string) => `line-${key}-quantity`,
  lineSerials: (key: string) => `line-${key}-serials`,
};

/** A `YYYY-MM-DD` day that exists on the calendar. */
export function isRealDay(value: string): boolean {
  const match = DAY.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/** One serial per line; blank lines are ignored. */
export function parseSerials(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((serial) => serial.trim())
    .filter((serial) => serial.length > 0);
}

export function validateDraft(
  draft: PurchaseDraft,
  equipmentById: ReadonlyMap<string, EquipmentOption>,
  today: string,
): IssueMap {
  const issues: IssueMap = {};

  if (!draft.baseId) {
    issues[controlIds.base] = "Choose the base receiving this purchase.";
  }

  const purchaseDate = draft.purchaseDate.trim();
  if (!purchaseDate) {
    issues[controlIds.date] = "Enter the purchase date.";
  } else if (!isRealDay(purchaseDate)) {
    issues[controlIds.date] = "Enter a real date as YYYY-MM-DD.";
  } else if (purchaseDate > today) {
    issues[controlIds.date] = "The purchase date cannot be in the future.";
  }

  if (draft.reference.trim().length > MAX_REFERENCE) {
    issues[controlIds.reference] =
      `Keep the reference to ${MAX_REFERENCE} characters or fewer.`;
  }

  if (draft.lines.length === 0) {
    issues[controlIds.lines] = "Add at least one line.";
  }
  if (draft.lines.length > MAX_LINES) {
    issues[controlIds.lines] = `Use at most ${MAX_LINES} lines.`;
  }

  const firstLineByType = new Map<string, number>();
  draft.lines.forEach((line, index) => {
    const type = line.equipmentTypeId
      ? equipmentById.get(line.equipmentTypeId)
      : undefined;
    const typeControl = controlIds.lineType(line.key);

    if (!line.equipmentTypeId) {
      issues[typeControl] = "Choose an equipment type.";
    } else if (!type) {
      issues[typeControl] = "This equipment type is not available.";
    } else {
      const first = firstLineByType.get(line.equipmentTypeId);
      if (first !== undefined) {
        issues[typeControl] =
          `Already on line ${first + 1}. Each equipment type appears once.`;
      } else {
        firstLineByType.set(line.equipmentTypeId, index);
      }
    }

    if (!type) return;

    if (type.trackingMode === "QUANTITY") {
      const control = controlIds.lineQuantity(line.key);
      const raw = line.quantity.trim();
      if (!raw) {
        issues[control] = "Enter a quantity.";
      } else if (!/^\d+$/.test(raw)) {
        issues[control] = "Use a whole number.";
      } else {
        const quantity = Number(raw);
        if (quantity < 1) {
          issues[control] = "Quantity must be at least 1.";
        } else if (quantity > MAX_QUANTITY) {
          issues[control] =
            `Quantity cannot exceed ${MAX_QUANTITY.toLocaleString("en-GB")}.`;
        }
      }
    } else {
      const control = controlIds.lineSerials(line.key);
      const serials = parseSerials(line.serials);
      if (serials.length === 0) {
        issues[control] = "Enter at least one serial number.";
      } else if (serials.length > MAX_SERIALS) {
        issues[control] = `Use at most ${MAX_SERIALS} serial numbers per line.`;
      } else if (serials.some((serial) => serial.length > MAX_SERIAL_LENGTH)) {
        issues[control] =
          `Each serial number must be ${MAX_SERIAL_LENGTH} characters or fewer.`;
      } else if (new Set(serials).size !== serials.length) {
        issues[control] = "Remove duplicate serial numbers.";
      }
    }
  });

  return issues;
}

const DETAIL_MESSAGES: Record<string, string> = {
  unknown: "This equipment type no longer exists. Choose another.",
  inactive: "This equipment type is inactive. Choose another.",
  quantity_required: "Enter a quantity for this quantity-tracked item.",
  serial_numbers_required: "Enter serial numbers for this serialized item.",
  exactly_one_required: "Enter either a quantity or serial numbers.",
};

function describeDetail(value: unknown): string | undefined {
  if (typeof value === "string") {
    return DETAIL_MESSAGES[value] ?? value;
  }
  if (Array.isArray(value)) {
    for (const entry of value) {
      const message = describeDetail(entry);
      if (message) return message;
    }
  }
  return undefined;
}

/**
 * Maps the API's field-level `details` (keyed by request paths such as
 * `items.0.equipmentTypeId`) onto the matching control ids.
 */
export function mapServerIssues(
  details: Record<string, unknown> | undefined,
  lines: LineDraft[],
): IssueMap {
  if (!details) return {};
  const issues: IssueMap = {};

  for (const [path, value] of Object.entries(details)) {
    const message = describeDetail(value);
    if (!message) continue;

    if (path === "baseId") {
      issues[controlIds.base] = message;
      continue;
    }
    if (path === "purchaseDate") {
      issues[controlIds.date] = message;
      continue;
    }
    if (path === "reference") {
      issues[controlIds.reference] = message;
      continue;
    }

    const match = /^items\.(\d+)(?:\.(.+))?$/.exec(path);
    if (!match) {
      if (path === "items") issues[controlIds.lines] = message;
      continue;
    }
    const line = lines[Number(match[1])];
    if (!line) {
      issues[controlIds.lines] = message;
      continue;
    }
    const field = match[2];
    if (field === "quantity") {
      issues[controlIds.lineQuantity(line.key)] = message;
    } else if (field === "assetSerialNumbers") {
      issues[controlIds.lineSerials(line.key)] = message;
    } else {
      issues[controlIds.lineType(line.key)] = message;
    }
  }

  return issues;
}

/** A serial that already exists in the registry is reported on its line. */
export function mapConflictDetails(
  details: Record<string, unknown> | undefined,
  lines: LineDraft[],
): IssueMap {
  const equipmentTypeId =
    typeof details?.equipmentTypeId === "string"
      ? details.equipmentTypeId
      : undefined;
  const serialNumber =
    typeof details?.serialNumber === "string"
      ? details.serialNumber
      : undefined;
  if (!equipmentTypeId || !serialNumber) return {};

  const message = `Serial ${serialNumber} already exists in the asset registry. Check the serial number and try again.`;
  const line = lines.find((entry) => entry.equipmentTypeId === equipmentTypeId);
  if (!line) return { [controlIds.lines]: message };
  return { [controlIds.lineSerials(line.key)]: message };
}
