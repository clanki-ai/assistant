import { ExternalLink } from "lucide-react";

import { checkTailscale, switchTailscale, tailscaleQuery } from "@clanki/client/data/account";
import { useMutation, useQuery } from "@clanki/client/react";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { SwitchItem } from "#/components/settings/SwitchItem.tsx";
import type { TailscaleProblem } from "@clanki/contracts/api/tailscale";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Advice = { text: string; link?: { label: string; href: string } };

const ADVICE: Record<TailscaleProblem, Advice> = {
  "not-installed": {
    text: "Install Tailscale on this computer and on your phone, with the same account.",
    link: { label: "Download Tailscale", href: "https://tailscale.com/download" },
  },
  "signed-out": {
    text: "Open Tailscale on this computer and sign in.",
  },
  stopped: {
    text: "Open Tailscale on this computer and connect it.",
  },
  "https-off": {
    text: "Turn on MagicDNS and HTTPS Certificates in Tailscale.",
    link: { label: "Open Tailscale settings", href: "https://login.tailscale.com/admin/dns" },
  },
  "port-taken": {
    text: "Another program on this computer uses Tailscale in the same way. Turn that off, or use Connect instead.",
    link: {
      label: "Read how to turn it off",
      href: "https://tailscale.com/docs/features/tailscale-serve",
    },
  },
  public: {
    text: "Turn off Funnel in Tailscale, because it lets anyone on the internet open Clanki.",
    link: {
      label: "Read about Funnel",
      href: "https://tailscale.com/docs/features/tailscale-funnel",
    },
  },
  "not-permitted": {
    text: "Make your user the operator of Tailscale, so that Clanki can change this.",
    link: {
      label: "Read how to do this",
      href: "https://tailscale.com/docs/reference/tailscale-cli#set",
    },
  },
  "left-behind": {
    text: "Tailscale still lets your devices reach this computer. Check again to stop that.",
  },
  failed: {
    text: "Check that Tailscale is up to date and connected.",
  },
};

export function TailscaleSwitch() {
  const { data: state, error, isLoading } = useQuery(tailscaleQuery());
  const check = useMutation(checkTailscale);
  const flip = useMutation(switchTailscale);
  const advice = state?.problem && !flip.isPending && !flip.error ? ADVICE[state.problem] : null;

  return (
    <SwitchItem
      title="Reach Clanki from your phone over Tailscale"
      description={
        <>
          This makes the name of this computer public, but not your data.
          {state?.address ? (
            <span className="block break-words">Phones open {state.address}.</span>
          ) : null}
        </>
      }
      isOn={state?.isOn}
      isChanging={flip.isPending}
      onChange={flip.run}
    >
      {flip.isPending ? (
        <p className="text-sm text-muted-foreground" role="status">
          Asking Tailscale…
        </p>
      ) : null}
      <ErrorAlert title="Could not check Tailscale" error={error} />
      <ErrorAlert title="Could not change this" error={flip.error} />
      {advice ? (
        <Alert>
          <AlertDescription className="min-w-0 space-y-2">
            <p>{advice.text}</p>
            <div className="flex flex-wrap items-center gap-2 empty:hidden">
              {advice.link ? (
                <a
                  href={advice.link.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={cn(
                    buttonVariants({ variant: "outline", size: "sm" }),
                    "no-underline!",
                  )}
                >
                  <ExternalLink aria-hidden />
                  {advice.link.label}
                </a>
              ) : null}
              {state?.isOn || state?.problem === "left-behind" ? (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={isLoading}
                  onClick={() => check.run()}
                >
                  Check again
                </Button>
              ) : null}
            </div>
          </AlertDescription>
        </Alert>
      ) : null}
    </SwitchItem>
  );
}
