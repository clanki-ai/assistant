import { useState, type SyntheticEvent } from "react";

import { authClient } from "#/lib/auth-client.ts";
import { resolvePostLoginPath } from "#/lib/auth-config.ts";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const MIN_PASSWORD_LENGTH = 8;

type EmailPasswordFormProps = {
  mode: "sign-in" | "create-account";
  redirectTo?: string;
};

export default function EmailPasswordForm({ mode, redirectTo }: EmailPasswordFormProps) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isCreating = mode === "create-account";

  const handleSubmit = async (event: SyntheticEvent) => {
    event.preventDefault();
    setIsLoading(true);
    setError(null);

    try {
      const { error: authError } = isCreating
        ? await authClient.signUp.email({ name, email, password })
        : await authClient.signIn.email({ email, password });

      if (authError) {
        throw new Error(authError.message ?? "Sign in failed");
      }

      // Full navigation so SSR + auth middleware pick up the fresh session cookie.
      window.location.assign(resolvePostLoginPath(redirectTo));
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Sign in failed");
      setIsLoading(false);
    }
  };

  return (
    <form
      // Keeps the password out of the URL if the form is submitted before the page has loaded.
      method="post"
      className="space-y-3"
      onSubmit={(event) => {
        void handleSubmit(event);
      }}
    >
      {isCreating ? (
        <label className="block space-y-1 text-sm font-medium">
          <span>Name</span>
          <Input
            name="name"
            autoComplete="name"
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
      ) : null}
      <label className="block space-y-1 text-sm font-medium">
        <span>Email</span>
        <Input
          name="email"
          type="email"
          autoComplete="username"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </label>
      <label className="block space-y-1 text-sm font-medium">
        <span>Password</span>
        <Input
          name="password"
          type="password"
          autoComplete={isCreating ? "new-password" : "current-password"}
          minLength={isCreating ? MIN_PASSWORD_LENGTH : undefined}
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      </label>

      <Button type="submit" disabled={isLoading} className="w-full">
        {isCreating
          ? isLoading
            ? "Creating account…"
            : "Create account"
          : isLoading
            ? "Signing in…"
            : "Sign in"}
      </Button>

      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
    </form>
  );
}
