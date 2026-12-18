import { getSessionCookie } from "better-auth/cookies";
import { type NextRequest, NextResponse } from "next/server";

/** Pages that need a session to be useful; the layout still validates it. */
const PROTECTED_PREFIXES = [
  "/dashboard",
  "/inventory",
  "/purchases",
  "/transfers",
  "/assignments",
  "/expenditures",
  "/admin",
  "/audit",
] as const;

function isProtected(pathname: string): boolean {
  return PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

/**
 * Optimistic route protection (LLD 02 §9.5): cookie presence only.
 * No database call, no role check, no scope check. A stale or forged cookie
 * passes by design; the layout and every `/api/v1` handler still validate the
 * session. `/api/*` is excluded by the matcher, so API routes are protected
 * by guards, never here.
 */
export function proxy(request: NextRequest): NextResponse {
  const hasSessionCookie = Boolean(getSessionCookie(request));
  const { pathname, search } = request.nextUrl;

  if (!hasSessionCookie && isProtected(pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = "/sign-in";
    url.search = "";
    url.searchParams.set("next", `${pathname}${search}`);
    return NextResponse.redirect(url);
  }

  if (hasSessionCookie && pathname === "/sign-in") {
    return NextResponse.redirect(new URL("/dashboard", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico).*)"],
};
