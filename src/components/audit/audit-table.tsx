import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDateTime, humanizeEnum } from "@/components/admin/format";
import type { AuditEntryView } from "@/components/admin/types";
import { AuditDetailDialog } from "./audit-detail-dialog";

type AuditTableProps = {
  entries: readonly AuditEntryView[];
  baseNames: Readonly<Record<string, string>>;
};

const COLUMNS = [
  "Time",
  "Actor",
  "Action",
  "Entity",
  "Base",
  "Details",
] as const;

export function AuditTable({ entries, baseNames }: AuditTableProps) {
  return (
    <Table containerLabel="Audit log">
      <TableCaption className="sr-only">
        Append-only audit entries with actor, action, entity and base
      </TableCaption>
      <TableHeader className="bg-surface-sunken">
        <TableRow className="border-line hover:bg-transparent">
          {COLUMNS.map((column) => (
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
        {entries.map((entry) => {
          const baseName = entry.baseId
            ? (baseNames[entry.baseId] ?? "Unknown base")
            : null;
          return (
            <TableRow key={entry.id} className="border-line">
              <TableCell className="px-4 py-3 font-mono text-xs text-ink-muted">
                {formatDateTime(entry.createdAt)}
              </TableCell>
              <TableCell className="px-4 py-3 text-ink">
                {entry.actorName}
              </TableCell>
              <TableCell className="px-4 py-3 font-mono text-xs text-ink">
                {entry.action}
              </TableCell>
              <TableCell className="px-4 py-3 text-ink-secondary">
                {humanizeEnum(entry.entityType)}
              </TableCell>
              <TableCell className="px-4 py-3 text-ink-secondary">
                {baseName ?? <span className="text-ink-muted">Global</span>}
              </TableCell>
              <TableCell className="px-4 py-3">
                <div className="flex justify-end">
                  <AuditDetailDialog entry={entry} baseName={baseName} />
                </div>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
