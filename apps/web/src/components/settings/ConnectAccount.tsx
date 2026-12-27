import {
  connectAccountQuery,
  disconnectFromAccount,
  signInToConnect,
} from "@clanki/client/data/account";
import { useMutation, useQuery } from "@clanki/client/react";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { Button } from "@/components/ui/button";

type SignIn = { url: string; code: string };

/** For a relay that requires an account, while this computer has none. */
export function ConnectSignIn({ signIn }: { signIn: SignIn | null }) {
  const start = useMutation(signInToConnect);

  return (
    <div className="space-y-3 rounded-2xl bg-muted/50 p-4 text-sm">
      {signIn ? (
        <>
          <p>Sign in on the page in your browser. Continue there only if it shows this code:</p>
          <p className="font-mono text-2xl font-semibold tracking-widest" aria-label="Code">
            {signIn.code}
          </p>
          <p className="text-muted-foreground" role="status">
            Waiting for you to confirm.{" "}
            <a className="underline" href={signIn.url} target="_blank" rel="noopener noreferrer">
              Open the page again
            </a>
          </p>
        </>
      ) : (
        <>
          <p>
            This relay requires an account. It keeps your email address and which computer is
            connected, and nothing of your data.
          </p>
          <Button
            size="sm"
            disabled={start.isPending}
            onClick={() =>
              start.run(undefined, {
                onSuccess: (state) => {
                  if (state.signIn) {
                    window.open(state.signIn.url, "_blank", "noopener");
                  }
                },
              })
            }
          >
            Sign in
          </Button>
        </>
      )}
      <ErrorAlert title="Could not start the sign-in" error={start.error} />
    </div>
  );
}

export function ConnectedAccount() {
  const { data: account, error } = useQuery(connectAccountQuery());
  const leave = useMutation(disconnectFromAccount);

  return (
    <div className="space-y-2 text-sm">
      <div className="flex items-center justify-between gap-4">
        <p className="min-w-0 break-words text-muted-foreground">
          {account?.email ? `Connected to the account of ${account.email}.` : null}
        </p>
        <Button size="sm" variant="outline" disabled={leave.isPending} onClick={() => leave.run()}>
          Disconnect
        </Button>
      </div>
      <ErrorAlert title="Could not load the account" error={error} />
      <ErrorAlert title="Could not disconnect this computer" error={leave.error} />
    </div>
  );
}
