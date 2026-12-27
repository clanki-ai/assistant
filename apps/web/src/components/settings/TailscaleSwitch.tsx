import { checkTailscale, switchTailscale, tailscaleQuery } from "@clanki/client/data/account";
import { useMutation, useQuery } from "@clanki/client/react";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { SwitchItem } from "#/components/settings/SwitchItem.tsx";
import type { TailscaleProblem } from "@clanki/contracts/api/tailscale";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

type Advice = { text: string; link?: { label: string; href: string } };

const ADVICE: Record<TailscaleProblem, Advice> = {
  "not-installed": {
    text: "Tailscale is not installed on this computer. Install it here and on your phone, and sign in to both with the same account.",
    link: { label: "Download Tailscale", href: "https://tailscale.com/download" },
  },
  "signed-out": {
    text: "Tailscale is not signed in on this computer. Open Tailscale and sign in.",
  },
  stopped: {
    text: "Tailscale is not running on this computer. Open Tailscale and connect it.",
  },
  "https-off": {
    text: "Your Tailscale network has HTTPS turned off. Turn on MagicDNS and HTTPS Certificates on the DNS page of Tailscale.",
    link: { label: "Open the DNS page", href: "https://login.tailscale.com/admin/dns" },
  },
  "port-taken": {
    text: "Something else on this computer already uses its Tailscale address. Free the address in Tailscale, or use Connect instead.",
  },
  public: {
    text: "Tailscale Funnel makes the address of this computer public, so Clanki does not use it. Turn off Funnel in Tailscale.",
  },
  "not-permitted": {
    text: "Tailscale does not let Clanki change this. On Linux, this command allows it for your user.",
  },
  "left-behind": {
    text: "Tailscale still leads its address to this computer. Check again to have Clanki remove that.",
  },
  failed: {
    text: "Tailscale did not do what Clanki asked. Check that Tailscale is up to date and connected.",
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
          This puts the name of this computer in a public list of certificates.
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
            {state?.problem === "not-permitted" ? (
              <pre className="overflow-x-auto rounded-lg bg-muted px-3 py-2 font-mono select-all">
                sudo tailscale set --operator=$USER
              </pre>
            ) : null}
            {advice.link ? (
              <a href={advice.link.href} target="_blank" rel="noopener noreferrer">
                {advice.link.label}
              </a>
            ) : null}
            {state?.isOn || state?.problem === "left-behind" ? (
              <Button variant="outline" size="sm" disabled={isLoading} onClick={() => check.run()}>
                Check again
              </Button>
            ) : null}
          </AlertDescription>
        </Alert>
      ) : null}
    </SwitchItem>
  );
}
