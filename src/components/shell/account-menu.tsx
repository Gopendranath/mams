"use client";

import { ChevronDown, LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { authClient } from "@/lib/auth-client";
import { roleLabel } from "@/lib/roles";

type AccountMenuProps = {
  user: {
    name: string;
    email: string;
    role?: string | null;
  };
};

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

export function AccountMenu({ user }: AccountMenuProps) {
  const router = useRouter();

  async function handleSignOut() {
    await authClient.signOut();
    router.push("/sign-in");
    router.refresh();
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="h-11 gap-2 px-1.5 md:h-9">
          <span
            aria-hidden="true"
            className="grid size-7 place-items-center rounded-full bg-field-soft font-mono text-[11px] font-medium text-field-deep"
          >
            {initialsOf(user.name)}
          </span>
          <span className="hidden text-left md:block">
            <span className="block max-w-40 truncate text-xs font-medium leading-tight text-ink">
              {user.name}
            </span>
            <span className="block text-[11px] leading-tight text-ink-muted">
              {roleLabel(user.role)}
            </span>
          </span>
          <ChevronDown
            className="hidden size-3.5 text-ink-muted md:block"
            aria-hidden="true"
          />
          <span className="sr-only">Open account menu</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8} className="min-w-56">
        <DropdownMenuLabel className="flex flex-col gap-0.5">
          <span className="text-sm font-medium text-ink">{user.name}</span>
          <span className="truncate text-xs font-normal text-ink-muted">
            {user.email}
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="flex items-center justify-between gap-3">
          <span className="text-label uppercase text-ink-muted">Role</span>
          <span className="font-mono text-[11px] text-ink-secondary">
            {roleLabel(user.role)}
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={handleSignOut}>
          <LogOut aria-hidden="true" />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
