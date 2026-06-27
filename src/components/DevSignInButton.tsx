import { TerminalSquare } from "lucide-react";
import { useState } from "react";

import { resolveOAuthCallbackUrl } from "#/lib/auth-config.ts";
import { authClient } from "#/lib/auth-client.ts";
import { ensureDevUser } from "#/lib/auth.functions.ts";
import { DEV_AUTH_EMAIL, DEV_AUTH_PASSWORD } from "#/lib/dev-auth.ts";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

type DevSignInButtonProps = {
  redirectTo?: string;
};

export default function DevSignInButton({ redirectTo }: DevSignInButtonProps) {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleDevSignIn = async () => {
    setIsLoading(true);
    setError(null);

    try {
      await ensureDevUser();

      const { error: signInError } = await authClient.signIn.email({
        email: DEV_AUTH_EMAIL,
        password: DEV_AUTH_PASSWORD,
      });

      if (signInError) {
        throw new Error(signInError.message ?? "Dev sign-in failed");
      }

      // Full navigation so SSR + auth middleware pick up the fresh session cookie.
      window.location.assign(resolveOAuthCallbackUrl(redirectTo));
    } catch (signInError) {
      setError(signInError instanceof Error ? signInError.message : "Dev sign-in failed");
      setIsLoading(false);
    }
  };

  return (
    <div className="space-y-3">
      <Button
        type="button"
        onClick={() => {
          void handleDevSignIn();
        }}
        disabled={isLoading}
        className="w-full"
        variant="secondary"
      >
        <TerminalSquare aria-hidden />
        {isLoading ? "Signing in…" : "Dev sign-in (local only)"}
      </Button>

      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
    </div>
  );
}
