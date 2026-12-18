import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { EquipmentFormDialog } from "./equipment-form-dialog";
import { formatDateTime } from "./format";
import { StateBadge } from "./state-badge";
import type { EquipmentView } from "./types";

const CATEGORY_LABELS: Record<EquipmentView["category"], string> = {
  VEHICLE: "Vehicle",
  WEAPON: "Weapon",
  AMMUNITION: "Ammunition",
  OTHER: "Other",
};

const TRACKING_LABELS: Record<EquipmentView["trackingMode"], string> = {
  QUANTITY: "Quantity",
  SERIALIZED: "Serialized",
};

type EquipmentTableProps = {
  equipment: readonly EquipmentView[];
  canManage: boolean;
};

export function EquipmentTable({ equipment, canManage }: EquipmentTableProps) {
  const columns = canManage
    ? ([
        "Name",
        "Category",
        "Tracking",
        "Unit",
        "Status",
        "Updated",
        "Actions",
      ] as const)
    : (["Name", "Category", "Tracking", "Unit", "Status", "Updated"] as const);

  return (
    <Table containerLabel="Equipment catalog">
      <TableCaption className="sr-only">
        Equipment types with category, tracking mode and unit of measure
      </TableCaption>
      <TableHeader className="bg-surface-sunken">
        <TableRow className="border-line hover:bg-transparent">
          {columns.map((column) => (
            <TableHead
              key={column}
              scope="col"
              className="h-10 px-4 text-label font-semibold uppercase text-ink-secondary"
            >
              {column}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {equipment.map((item) => (
          <TableRow key={item.id} className="border-line">
            <TableCell className="px-4 py-3 font-medium text-ink">
              {item.name}
            </TableCell>
            <TableCell className="px-4 py-3 text-ink-secondary">
              {CATEGORY_LABELS[item.category]}
            </TableCell>
            <TableCell className="px-4 py-3 text-ink-secondary">
              {TRACKING_LABELS[item.trackingMode]}
            </TableCell>
            <TableCell className="px-4 py-3 font-mono text-mono text-ink">
              {item.unitOfMeasure}
            </TableCell>
            <TableCell className="px-4 py-3">
              <StateBadge active={item.isActive} />
            </TableCell>
            <TableCell className="px-4 py-3 font-mono text-xs text-ink-muted">
              {formatDateTime(item.updatedAt)}
            </TableCell>
            {canManage ? (
              <TableCell className="px-4 py-3">
                <div className="flex justify-end">
                  <EquipmentFormDialog equipment={item} />
                </div>
              </TableCell>
            ) : null}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
