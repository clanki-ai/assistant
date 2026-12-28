import { ExternalLink } from "lucide-react";

import { getAccessUrl } from "@clanki/client/server-offer";
import type { McpServerRecord } from "@clanki/contracts/integrations/mcp";
import { buttonVariants } from "@/components/ui/button";

/** For a service where signing in alone gives access to only what is public. */
export function McpAccess({ server }: { server: McpServerRecord }) {
  const url = getAccessUrl(server);
  return url === null || server.status !== "connected" ? null : (
    <section className="flex flex-col items-start gap-3 text-sm" aria-label="What it can read">
      <div>
        <h4 className="font-medium">What it can read</h4>
        <p className="m-0 text-muted-foreground">
          Clanki sees only what is public, until you choose what else it can read.
        </p>
      </div>
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className={buttonVariants({ size: "sm", variant: "outline" })}
      >
        <ExternalLink aria-hidden />
        Choose on {server.name}
      </a>
    </section>
  );
}
