import { getSqlite } from "@/server/db";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const timestamp = new Date().toISOString();
  try {
    getSqlite().prepare("select 1").get();
    return Response.json({ status: "ok", timestamp });
  } catch {
    return Response.json({ status: "error", timestamp }, { status: 503 });
  }
}
