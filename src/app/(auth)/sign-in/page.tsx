import { redirect } from "next/navigation";
import { getSession, toSessionUser } from "@/server/session";
import { SignInForm } from "./sign-in-form";

/**
 * Only app routes are valid post-sign-in targets. Same-origin alone is not
 * enough: an attacker could still chain into privileged UI with any internal
 * path. Keep this in sync with PROTECTED_PREFIXES in src/proxy.ts.
 */
const ALLOWED_NEXT_PREFIXES = [
  "/dashboard",
  "/inventory",
  "/purchases",
  "/transfers",
  "/assignments",
  "/expenditures",
  "/admin",
  "/audit",
] as const;

function safeNext(value: string | string[] | undefined): string | undefined {
  const next = Array.isArray(value) ? value[0] : value;
  if (!next?.startsWith("/") || next.startsWith("//")) return undefined;
  const path = next.split(/[?#]/)[0];
  const allowed = ALLOWED_NEXT_PREFIXES.some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`),
  );
  return allowed ? next : undefined;
}

/**
 * A session cookie alone proves nothing (it can be stale or forged), so the
 * redirect away from sign-in happens here, after the session is validated.
 * The proxy must not bounce `/sign-in` on cookie presence: a stale cookie
 * would loop `/dashboard` -> `/sign-in` -> `/dashboard` forever.
 */
export default async function SignInPage(props: PageProps<"/sign-in">) {
  const [searchParams, session] = await Promise.all([
    props.searchParams,
    getSession(),
  ]);
  const user = session ? toSessionUser(session.user) : null;
  const next = safeNext(searchParams.next);

  if (user?.isActive) redirect(safeNext(next) ?? "/dashboard");

  return <SignInForm next={next} />;
}
