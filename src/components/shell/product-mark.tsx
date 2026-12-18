import { Boxes } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/utils";

type ProductMarkProps = {
  href?: string;
  className?: string;
};

export function ProductMark({ href = "/", className }: ProductMarkProps) {
  return (
    <Link
      href={href}
      aria-label="MAMS home"
      className={cn(
        "flex shrink-0 items-center gap-2.5 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="grid size-8 place-items-center rounded-md bg-field text-primary-foreground"
      >
        <Boxes className="size-4" />
      </span>
      <span className="font-heading text-xl leading-none text-ink">MAMS</span>
    </Link>
  );
}
