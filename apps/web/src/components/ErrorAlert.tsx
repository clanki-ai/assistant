import { CircleAlert } from "lucide-react";
import type { ReactNode } from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

export function ErrorAlert({
  title,
  error,
  action,
}: {
  title: string;
  error: Error | string | null | undefined;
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
