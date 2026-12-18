import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function Home() {
  return (
    <main className="mx-auto flex min-h-svh max-w-3xl flex-col justify-center gap-8 px-6">
      <div className="space-y-4">
        <p className="font-mono text-xs uppercase tracking-[0.12em] text-muted-foreground">
          Military Asset Management System
        </p>
        <h1 className="font-heading text-5xl leading-none tracking-tight text-foreground">
          One ledger. Every base.
        </h1>
        <p className="max-w-xl text-sm leading-relaxed text-muted-foreground">
          Auditable inventory for vehicles, weapons, ammunition and equipment
          across bases: on-hand, assigned, available, in transit and expended.
        </p>
      </div>
      <div className="flex gap-3">
        <Button asChild>
          <Link href="/sign-in">Sign in</Link>
        </Button>
        <Button asChild variant="outline">
          <Link href="/dashboard">Dashboard</Link>
        </Button>
      </div>
    </main>
  );
}
