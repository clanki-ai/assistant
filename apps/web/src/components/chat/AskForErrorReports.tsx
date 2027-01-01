import { ERROR_REPORTS_DESCRIPTION, switchErrorReports } from "@clanki/client/data/error-reports";
import { useMutation } from "@clanki/client/react";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { PageBar } from "#/components/Page.tsx";
import { Button } from "@/components/ui/button";

/** In place of the chat, once. */
export function AskForErrorReports() {
  const choose = useMutation(switchErrorReports);
  return (
    <div className="flex min-h-dvh flex-col">
      <PageBar>
        <h1 className="m-0 truncate font-heading text-base font-medium">Chat</h1>
      </PageBar>
      <div className="m-auto flex w-full max-w-sm flex-col gap-6 p-4 pb-16 text-sm">
        <div className="space-y-2">
          <h2 className="font-heading text-lg font-semibold">Send error reports?</h2>
          <p className="text-muted-foreground">{ERROR_REPORTS_DESCRIPTION}</p>
        </div>
        <div className="flex flex-col gap-2">
          <Button disabled={choose.isPending} onClick={() => choose.run(true)}>
            Send reports
          </Button>
          <Button variant="outline" disabled={choose.isPending} onClick={() => choose.run(false)}>
            Don’t send
          </Button>
        </div>
        <ErrorAlert title="Could not save your choice" error={choose.error} />
      </div>
    </div>
  );
}
