import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { UnauthenticatedError } from "@/lib/errors";
import { newRequestId } from "@/lib/ids";
import { isRole } from "@/server/authorization/permissions";
import { resolveBaseScope } from "@/server/authorization/scope";
import type { AuthContext, SessionUser } from "@/server/authorization/types";

/**
 * Reads the Better Auth session on the server.
 * The auth module is imported lazily so builds never open the database.
 */
export async function getSession() {
  const { auth } = await import("@/server/auth");
  return auth.api.getSession({ headers: await headers() });
}

/** Better Auth user fields this module reads; the rest are ignored. */
interface BetterAuthUserLike {
  id: string;
  email: string;
  name: string;
  role?: string | null;
  isActive?: boolean | null;
}

/**
 * Normalizes a Better Auth user into the authorization identity. Returns
 * `null` when the stored role is not one of the three canonical values, so
 * corrupted state fails closed instead of defaulting to a role.
 */
export function toSessionUser(user: BetterAuthUserLike): SessionUser | null {
  if (!isRole(user.role)) return null;
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    isActive: user.isActive === true,
  };
}

const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{8,128}$/;

function inboundRequestId(request: Request): string {
  const header = request.headers.get("x-request-id");
  return header && REQUEST_ID_PATTERN.test(header) ? header : newRequestId();
}

function requestMetadata(request: Request): {
  ipAddress: string | null;
  userAgent: string | null;
} {
  const forwarded = request.headers.get("x-forwarded-for");
  const ipAddress =
    forwarded?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    null;
  return { ipAddress, userAgent: request.headers.get("user-agent") };
}

/**
 * Authoritative authentication for `/api/v1` handlers (LLD 02 §6.2).
 * Missing, expired or revoked sessions and inactive users all yield the same
 * `401 UNAUTHENTICATED`; no account state is revealed. The request id is
 * passed through so guard errors and the response envelope share it.
 */
export async function requireAuth(
  request: Request,
  requestId?: string,
): Promise<AuthContext> {
  const { auth } = await import("@/server/auth");
  const session = await auth.api.getSession({ headers: request.headers });
  const user = session ? toSessionUser(session.user) : null;
  if (!user?.isActive) throw new UnauthenticatedError();

  return {
    user,
    scope: await resolveBaseScope(user),
    requestId: requestId ?? inboundRequestId(request),
    ...requestMetadata(request),
  };
}

/**
 * Page-render variant: redirects to `/sign-in` instead of throwing.
 * UX only; API handlers stay authoritative (HLD 6.5).
 */
export async function requirePageAuth(): Promise<AuthContext> {
  const session = await getSession();
  const user = session ? toSessionUser(session.user) : null;
  if (!user?.isActive) redirect("/sign-in");

  return {
    user,
    scope: await resolveBaseScope(user),
    requestId: newRequestId(),
  };
}
