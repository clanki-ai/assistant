import { type ReactNode, useId } from "react";

import { ItemGroup } from "@/components/ui/item";

/** Settings that belong together: a title, and below it one card with an `Item` for each setting. */
export function SettingsGroup({
  title,
  description,
  action,
  problem,
  role,
  children,
}: {
  title: string;
  description?: string;
  /** Does something with the whole group. */
  action?: ReactNode;
  /** An `ErrorAlert` about the whole group. */
  problem?: ReactNode;
  role?: "list";
  /** Without any, there is no card. */
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className="flex flex-col gap-3" aria-labelledby={id}>
      <div className="flex min-h-8 items-center justify-between gap-3">
        <div className="space-y-1">
          <h3 id={id} className="font-heading font-medium">
            {title}
          </h3>
          {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
        </div>
        {action}
      </div>
      {problem}
      <ItemGroup role={role} className="empty:hidden">
        {children}
      </ItemGroup>
    </section>
  );
}
