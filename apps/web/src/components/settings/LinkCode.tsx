import { Copy } from "lucide-react";
import { useState } from "react";

import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { copyText } from "#/components/settings/copy-text.ts";
import { QrCode } from "#/components/settings/QrCode.tsx";
import { Button } from "@/components/ui/button";

/** A link that connects a device, to scan or to copy. */
export function LinkCode({
  href,
  label,
  worksUntil,
}: {
  href: string;
  label: string;
  worksUntil: string;
}) {
  const [copied, setCopied] = useState<boolean | null>(null);
  return (
    <>
      <QrCode text={href} label={label} />
      <p className="text-muted-foreground">Works until {worksUntil}.</p>
      <Button variant="outline" size="sm" onClick={() => setCopied(copyText(href))}>
        <Copy aria-hidden />
        {copied ? "Copied" : "Copy link"}
      </Button>
      <ErrorAlert
        title="Could not copy the link"
        error={copied === false ? "Scan the code instead." : null}
      />
    </>
  );
}
