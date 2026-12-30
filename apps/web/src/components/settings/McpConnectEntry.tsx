import type { McpCatalogEntry } from "@clanki/contracts/integrations/mcp-catalog";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { McpSignInSteps } from "#/components/settings/McpSignInSteps.tsx";
import { ServiceIcon } from "#/components/settings/ServiceIcon.tsx";
import type { McpConnect } from "#/lib/mcp-sign-in.ts";
import { Button } from "@/components/ui/button";

export function McpConnectEntry({
  entry: { id, name, description },
  connect,
}: {
  entry: McpCatalogEntry;
  /** From the page, because the item in the list has started it already. */
  connect: McpConnect;
}) {
  return (
    <div className="flex flex-col gap-4 text-sm" role="group" aria-label={name}>
      <div className="flex items-center gap-3">
        <ServiceIcon id={id} name={name} />
        <div className="min-w-0 flex-1">
          <h3 className="font-heading text-base font-medium">{name}</h3>
          <p className="m-0 text-muted-foreground">{description}</p>
        </div>
      </div>
      <ErrorAlert title={`Could not connect ${name}`} error={connect.error} />
      {connect.page === null ? (
        <Button
          size="sm"
          className="self-start"
          disabled={connect.isStarting}
          onClick={() => connect.start({ catalogId: id })}
        >
          {connect.isStarting ? "Connecting…" : "Connect"}
        </Button>
      ) : (
        <McpSignInSteps page={connect.page} onCancel={connect.cancel} />
      )}
      <ErrorAlert title="Could not cancel the sign-in" error={connect.cancelError} />
    </div>
  );
}
