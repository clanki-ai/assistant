import { Copy, ExternalLink } from "lucide-react";
import { useState } from "react";

import type { McpSignInPage } from "@clanki/contracts/integrations/mcp";
import { copyText } from "#/components/settings/copy-text.ts";
import { Button, buttonVariants } from "@/components/ui/button";

export function McpSignInSteps({ page, onCancel }: { page: McpSignInPage; onCancel: () => void }) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-2xl bg-muted/50 p-4 text-sm">
      {page.type === "code" ? (
        <>
          <p className="m-0">1. Copy this code.</p>
          <CodeToCopy code={page.code} />
          <p className="m-0">2. Open the sign-in page, enter the code, and allow Clanki.</p>
        </>
      ) : (
        <p className="m-0">1. Open the sign-in page, sign in, and allow Clanki.</p>
      )}
      <a
        href={page.url}
        target="_blank"
        rel="noopener noreferrer"
        className={buttonVariants({ size: "sm" })}
      >
        <ExternalLink aria-hidden />
        Open sign-in page
      </a>
      <p className="m-0" role="status">
        {page.type === "code" ? 3 : 2}. Come back here. This page notices when you are done.
      </p>
      {page.type === "code" ? (
        <p className="m-0 text-muted-foreground">
          Never enter a code that someone else sent you. It would give them your access.
        </p>
      ) : null}
      <Button size="sm" variant="ghost" onClick={onCancel}>
        Cancel
      </Button>
    </div>
  );
}

function CodeToCopy({ code }: { code: string }) {
  const [hasCopied, setHasCopied] = useState(false);
  return (
    <div className="flex items-center gap-3">
      <code className="font-mono text-xl font-medium tracking-widest select-all">{code}</code>
      <Button size="sm" variant="outline" onClick={() => setHasCopied(copyText(code))}>
        <Copy aria-hidden />
        {hasCopied ? "Copied" : "Copy"}
      </Button>
    </div>
  );
}
