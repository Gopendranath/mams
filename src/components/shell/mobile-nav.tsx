"use client";

import { Menu } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { ContextChip } from "./context-chip";
import { NavList } from "./nav-list";

type MobileNavProps = {
  role?: string | null;
};

export function MobileNav({ role }: MobileNavProps) {
  const [open, setOpen] = useState(false);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" className="size-11 md:hidden">
          <Menu aria-hidden="true" />
          <span className="sr-only">Open navigation</span>
        </Button>
      </SheetTrigger>
      <SheetContent side="left" className="bg-surface">
        <SheetHeader className="gap-3 border-b border-line px-4 pb-4">
          <SheetTitle className="font-heading text-2xl font-normal">
            Navigation
          </SheetTitle>
          <SheetDescription className="sr-only">
            Modules and administration pages available to your account.
          </SheetDescription>
          <ContextChip role={role} className="w-fit" />
        </SheetHeader>
        <div className="flex-1 overflow-y-auto px-3 py-4">
          <NavList role={role} onNavigate={() => setOpen(false)} />
        </div>
      </SheetContent>
    </Sheet>
  );
}
