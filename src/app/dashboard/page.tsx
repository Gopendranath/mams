import { redirect } from "next/navigation";
import { SignOutButton } from "@/components/sign-out-button";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { getSession } from "@/server/session";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const session = await getSession();
  if (!session) {
    redirect("/sign-in");
  }

  return (
    <main className="mx-auto flex min-h-svh w-full max-w-5xl flex-col gap-8 px-6 py-12">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-6">
        <div className="space-y-1">
          <p className="font-mono text-xs uppercase tracking-[0.12em] text-muted-foreground">
            Dashboard
          </p>
          <h1 className="font-heading text-4xl leading-none">
            Welcome, {session.user.name}
          </h1>
        </div>
        <SignOutButton />
      </header>

      <Card>
        <CardHeader>
          <CardTitle>Foundation ready</CardTitle>
          <CardDescription>
            Authentication, SQLite and the design system are wired. Inventory
            modules follow the LLD set.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-3 text-sm">
          <span className="text-muted-foreground">Signed in as</span>
          <span className="font-medium">{session.user.email}</span>
          <Badge variant="secondary">
            {session.user.role ?? "LOGISTICS_OFFICER"}
          </Badge>
        </CardContent>
      </Card>
    </main>
  );
}
