import { toNextJsHandler } from "better-auth/next-js";

export const dynamic = "force-dynamic";

type AuthHandler = ReturnType<typeof toNextJsHandler>;

let handler: AuthHandler | undefined;

async function getHandler(): Promise<AuthHandler> {
  if (!handler) {
    // Imported lazily so `next build` never opens the database.
    const { auth } = await import("@/server/auth");
    handler = toNextJsHandler(auth);
  }
  return handler;
}

export async function GET(request: Request): Promise<Response> {
  return (await getHandler()).GET(request);
}

export async function POST(request: Request): Promise<Response> {
  return (await getHandler()).POST(request);
}
