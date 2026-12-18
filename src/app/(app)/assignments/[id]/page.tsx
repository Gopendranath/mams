import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AssignmentDetail } from "@/components/allocations/assignment-detail";
import {
  indexBases,
  indexEquipment,
  loadBaseOptions,
  loadEquipmentOptions,
} from "@/components/allocations/server-data";
import { NotFoundError } from "@/lib/errors";
import { hasPermission } from "@/server/authorization/permissions";
import { getAssignmentService } from "@/server/modules/assignments/service";
import { requirePageAuth } from "@/server/session";

export const metadata: Metadata = { title: "Assignment" };

/**
 * One assignment with its settlement table, return history and return
 * command. A missing or out-of-scope id is indistinguishable: both are 404.
 */
export default async function AssignmentDetailPage(
  props: PageProps<"/assignments/[id]">,
) {
  const ctx = await requirePageAuth();
  const { id } = await props.params;

  const assignment = await getAssignmentService()
    .getById(ctx, id)
    .catch((error: unknown) => {
      if (error instanceof NotFoundError) notFound();
      throw error;
    });

  const bases = indexBases(loadBaseOptions(ctx));
  const equipment = indexEquipment(loadEquipmentOptions());

  return (
    <AssignmentDetail
      assignment={assignment}
      base={bases.get(assignment.baseId)}
      equipment={equipment}
      canReturn={hasPermission(ctx.user.role, "assignment:return")}
    />
  );
}
