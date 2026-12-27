import { useId, useState } from "react";

import { addMcpServer } from "@clanki/client/data/mcp-servers";
import { useMutation } from "@clanki/client/react";
import type { McpServerRecord } from "@clanki/contracts/integrations/mcp";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { McpSignInSteps } from "#/components/settings/McpSignInSteps.tsx";
import { useMcpSignIn } from "#/lib/mcp-sign-in.ts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function McpConnectForm({
  onConnected,
}: {
  onConnected: (server: McpServerRecord) => void;
}) {
  const inputId = useId();
  const [url, setUrl] = useState("");
  const add = useMutation(addMcpServer);
  const signIn = useMcpSignIn(onConnected);

  return (
    <div className="flex flex-col gap-4 text-sm" role="group" aria-label="Custom server">
      <div>
        <h3 className="font-heading text-base font-medium">Custom server</h3>
        <p className="m-0 text-muted-foreground">Only add MCP servers that you trust.</p>
      </div>
      {signIn.url === null ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            signIn.reset();
            add.run(url, { onSuccess: (step) => signIn.follow(step) });
          }}
        >
          <label htmlFor={inputId} className="font-medium">
            Address of the server
          </label>
          <div className="flex gap-2">
            <Input
              id={inputId}
              type="url"
              required
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              placeholder="https://mcp.example.com/mcp"
              autoComplete="off"
              spellCheck={false}
            />
            <Button type="submit" disabled={add.isPending || !url.trim()}>
              {add.isPending ? "Connecting…" : "Connect"}
            </Button>
          </div>
          <ErrorAlert title="Could not connect the server" error={add.error ?? signIn.error} />
        </form>
      ) : (
        <McpSignInSteps url={signIn.url} onCancel={signIn.cancel} />
      )}
      <ErrorAlert title="Could not cancel the sign-in" error={signIn.cancelError} />
    </div>
  );
}
