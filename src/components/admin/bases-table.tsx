import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { BaseFormDialog } from "./base-form-dialog";
import { formatDateTime } from "./format";
import { StateBadge } from "./state-badge";
import type { BaseView } from "./types";

type BasesTableProps = {
  bases: readonly BaseView[];
  canManage: boolean;
};

export function BasesTable({ bases, canManage }: BasesTableProps) {
  const columns = canManage
    ? (["Code", "Name", "Status", "Updated", "Actions"] as const)
    : (["Code", "Name", "Status", "Updated"] as const);

  return (
    <Table containerLabel="Bases">
      <TableCaption className="sr-only">
        Military bases and their active state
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
        {bases.map((base) => (
          <TableRow key={base.id} className="border-line">
            <TableCell className="px-4 py-3 font-mono text-mono text-ink">
              {base.code}
            </TableCell>
            <TableCell className="px-4 py-3 text-ink">{base.name}</TableCell>
            <TableCell className="px-4 py-3">
              <StateBadge active={base.isActive} />
            </TableCell>
            <TableCell className="px-4 py-3 font-mono text-xs text-ink-muted">
              {formatDateTime(base.updatedAt)}
            </TableCell>
            {canManage ? (
              <TableCell className="px-4 py-3">
                <div className="flex justify-end">
                  <BaseFormDialog base={base} />
                </div>
              </TableCell>
            ) : null}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
