import { Link, useRouter } from "@tanstack/react-router";
import { Database } from "lucide-react";

import { cn } from "@/lib/utils";

type OntologyEntityButtonProps = {
  name: string;
  className?: string;
  size?: "xs" | "sm";
  /** Use when rendered inside another link (e.g. automation list rows). */
  nested?: boolean;
};

const buttonClassName = (size: "xs" | "sm", className?: string) =>
  cn(
    "inline-flex max-w-full shrink-0 items-center gap-1 rounded-2xl border border-border bg-muted/50 align-middle font-mono font-medium text-foreground no-underline transition-colors hover:bg-muted",
    size === "xs" ? "h-5 px-2 text-xs" : "h-6 px-2.5 text-xs",
    className,
  );

export function OntologyEntityButton({
  name,
  className,
  size = "xs",
  nested = false,
}: OntologyEntityButtonProps) {
  const router = useRouter();
  const content = (
    <>
      <Database
        className={cn("shrink-0 text-muted-foreground", size === "xs" ? "size-3" : "size-3.5")}
        aria-hidden
      />
      <span className="truncate">{name}</span>
    </>
  );

  if (nested) {
    return (
      <button
        type="button"
        aria-label={`View ${name} entity`}
        className={buttonClassName(size, className)}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          void router.navigate({ to: "/entities/$entity", params: { entity: name } });
        }}
      >
        {content}
      </button>
    );
  }

  return (
    <Link
      to="/entities/$entity"
      params={{ entity: name }}
      aria-label={`View ${name} entity`}
      className={buttonClassName(size, className)}
    >
      {content}
    </Link>
  );
}
