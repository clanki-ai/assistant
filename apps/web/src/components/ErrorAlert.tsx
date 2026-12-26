import { CircleAlert } from "lucide-react";
import type { ReactNode } from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

/**
 * Says next to an action, a form or a section that it failed. The title names what failed, `error`
 * tells why. Shows nothing without an error.
 */
export function ErrorAlert({
  title,
  error,
  action,
}: {
  title: string;
  error: Error | string | null | undefined;
  /** A button or link that helps to solve it. */
  action?: ReactNode;
}) {
  if (error === null || error === undefined) {
    return null;
  }
  return (
    <Alert variant="destructive">
      <CircleAlert aria-hidden />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>
        {typeof error === "string" ? error : error.message}
        <div className="mt-2 empty:hidden">{action}</div>
      </AlertDescription>
    </Alert>
  );
}
