import { ExternalLink } from "lucide-react";

import { Button, buttonVariants } from "@/components/ui/button";

export function McpSignInSteps({ url, onCancel }: { url: string; onCancel: () => void }) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-2xl bg-muted/50 p-4 text-sm">
      <p className="m-0">1. Sign in on the page of the server, and allow Clanki.</p>
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className={buttonVariants({ size: "sm" })}
      >
        <ExternalLink aria-hidden />
        Open sign-in page
      </a>
      <p className="m-0" role="status">
        2. Come back here. This page notices when you are done.
      </p>
      <Button size="sm" variant="ghost" onClick={onCancel}>
        Cancel
      </Button>
    </div>
  );
}
