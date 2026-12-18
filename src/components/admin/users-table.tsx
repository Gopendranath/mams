import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { roleLabel } from "@/lib/roles";
import { BaseAccessDialog } from "./base-access-dialog";
import { EditUserDialog } from "./edit-user-dialog";
import { formatDateTime } from "./format";
import { StateBadge } from "./state-badge";
import type { UserView } from "./types";

type UsersTableProps = {
  users: readonly UserView[];
  currentUserId: string;
};

const COLUMNS = [
  "User",
  "Role",
  "Bases",
  "Status",
  "Created",
  "Actions",
] as const;

export function UsersTable({ users, currentUserId }: UsersTableProps) {
  return (
    <Table containerLabel="Users">
      <TableCaption className="sr-only">
        Users, their roles, base grants and account status
      </TableCaption>
      <TableHeader className="bg-surface-sunken">
        <TableRow className="border-line hover:bg-transparent">
          {COLUMNS.map((column) => (
            <TableHead
              key={column}
              scope="col"
              className={
                column === "Actions"
                  ? "h-10 px-4 text-right text-label font-semibold uppercase text-ink-secondary"
                  : "h-10 px-4 text-label font-semibold uppercase text-ink-secondary"
              }
            >
              {column}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {users.map((user) => (
          <TableRow key={user.id} className="border-line">
            <TableCell className="px-4 py-3">
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="font-medium text-ink">{user.name}</span>
                <span className="text-xs text-ink-muted">{user.email}</span>
              </div>
            </TableCell>
            <TableCell className="px-4 py-3 text-ink-secondary">
              {roleLabel(user.role)}
            </TableCell>
            <TableCell className="px-4 py-3">
              {user.baseIds.length === 0 ? (
                <span className="text-ink-muted">None</span>
              ) : (
                <span className="font-mono text-mono text-ink tabular-nums">
                  {user.baseIds.length}
                </span>
              )}
            </TableCell>
            <TableCell className="px-4 py-3">
              <StateBadge active={user.isActive} />
            </TableCell>
            <TableCell className="px-4 py-3 font-mono text-xs text-ink-muted">
              {formatDateTime(user.createdAt)}
            </TableCell>
            <TableCell className="px-4 py-3">
              <div className="flex justify-end gap-1">
                <EditUserDialog user={user} currentUserId={currentUserId} />
                <BaseAccessDialog user={user} currentUserId={currentUserId} />
              </div>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
