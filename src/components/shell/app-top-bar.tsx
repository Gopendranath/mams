import { AccountMenu } from "./account-menu";
import { ContextChip } from "./context-chip";
import { MobileNav } from "./mobile-nav";
import { ProductMark } from "./product-mark";
import { ThemeToggle } from "./theme-toggle";

type AppTopBarProps = {
  user: {
    name: string;
    email: string;
    role?: string | null;
  };
};

export function AppTopBar({ user }: AppTopBarProps) {
  return (
    <header className="sticky top-0 z-40 flex h-16 items-center gap-2 border-b border-line bg-surface px-2 md:px-4">
      <MobileNav role={user.role} />
      <ProductMark href="/dashboard" />
      <div className="ml-auto flex items-center gap-2 md:gap-3">
        <ThemeToggle />
        <ContextChip role={user.role} className="hidden sm:flex" />
        <AccountMenu user={user} />
      </div>
    </header>
  );
}
