import { createAuditLogsGet } from "@/server/modules/audit/audit.handler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Read-only audit history. There is no POST, PATCH or DELETE. */
export const GET = createAuditLogsGet();
