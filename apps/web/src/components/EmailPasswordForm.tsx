import { useRef, useState, type SyntheticEvent } from "react";
import { useHydrated } from "@tanstack/react-router";

import GoogleSignInButton from "#/components/GoogleSignInButton.tsx";
import { authClient } from "#/lib/auth-client.ts";
import { resolvePostLoginPath } from "#/lib/auth-config.ts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

const MIN_PASSWORD_LENGTH = 8;
const ERROR_ID = "login-error";

type Field = "email" | "password";
/** Messages fit on the one line that the form keeps free for them, also in a narrow window. */
type FormError = { message: string; field?: Field };

type EmailPasswordFormProps = {
  mode: "sign-in" | "create-account";
  google: boolean;
  redirectTo?: string;
};

function checkInput(email: HTMLInputElement, password: HTMLInputElement, isCreating: boolean) {
  if (!email.value) {
    return { message: "Enter your email address.", field: "email" } as const;
  }
  if (!email.validity.valid) {
    return { message: "That is not an email address.", field: "email" } as const;
  }
  if (!password.value) {
    return { message: "Enter a password.", field: "password" } as const;
  }
  if (isCreating && password.value.length < MIN_PASSWORD_LENGTH) {
    return {
      message: `Use at least ${MIN_PASSWORD_LENGTH} characters.`,
      field: "password",
    } as const;
  }
  return null;
}

function describeAuthError({ code, status }: { code?: string; status: number }): FormError {
  switch (code) {
    case "INVALID_EMAIL_OR_PASSWORD":
      return { message: "Wrong email or password.", field: "password" };
    case "INVALID_EMAIL":
      return { message: "That is not an email address.", field: "email" };
    case "PASSWORD_TOO_LONG":
      return { message: "That password is too long.", field: "password" };
    case "SIGN_UP_CLOSED":
      return { message: "Clanki already has an account." };
    default:
      return {
        message:
          status === 429 ? "Too many attempts. Wait a moment." : "Something went wrong. Try again.",
      };
  }
}

export default function EmailPasswordForm({ mode, google, redirectTo }: EmailPasswordFormProps) {
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<FormError | null>(null);
  const isHydrated = useHydrated();
  const isCreating = mode === "create-account";

  const showError = (formError: FormError) => {
    setError(formError);
    setIsPending(false);
    if (formError.field) {
      (formError.field === "email" ? emailRef : passwordRef).current?.select();
    }
  };

  const handleSubmit = async (event: SyntheticEvent) => {
    event.preventDefault();
    if (!emailRef.current || !passwordRef.current) {
      return;
    }
    const inputError = checkInput(emailRef.current, passwordRef.current, isCreating);
    if (inputError) {
      showError(inputError);
      return;
    }

    const email = emailRef.current.value;
    const password = passwordRef.current.value;
    setIsPending(true);
    setError(null);
    try {
      const { error: authError } = isCreating
        ? // Better Auth requires a name, but the app shows none.
          await authClient.signUp.email({ name: "", email, password })
        : await authClient.signIn.email({ email, password });

      if (authError) {
        showError(describeAuthError(authError));
        return;
      }

      // A full navigation, so that nothing from before signing in stays in memory.
      window.location.assign(resolvePostLoginPath(redirectTo));
    } catch {
      showError({ message: "Cannot reach Clanki. Try again." });
    }
  };

  const getFieldProps = (field: Field) => ({
    id: field,
    name: field,
    type: field,
    required: true,
    className: "h-9 px-3",
    "aria-invalid": error?.field === field || undefined,
    "aria-describedby": error?.field === field ? ERROR_ID : undefined,
    onChange: () => setError(null),
  });

  return (
    <form
      // Keeps the password out of the URL if the form is submitted before the page has loaded.
      method="post"
      noValidate
      onSubmit={(event) => {
        void handleSubmit(event);
      }}
    >
      <div className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input {...getFieldProps("email")} ref={emailRef} autoComplete="email" autoFocus />
        </div>
        <div className="space-y-2">
          <Label htmlFor="password">Password</Label>
          <Input
            {...getFieldProps("password")}
            ref={passwordRef}
            autoComplete={isCreating ? "new-password" : "current-password"}
          />
        </div>
      </div>

      {/* Always there, so that nothing moves when it gets a message. */}
      <p id={ERROR_ID} role="alert" className="my-2 h-5 text-sm text-destructive">
        {error?.message}
      </p>

      <div className="space-y-3">
        <Button
          type="submit"
          size="lg"
          disabled={!isHydrated || isPending}
          className={cn("w-full", !isPending && "disabled:opacity-100")}
        >
          {isCreating
            ? isPending
              ? "Creating account…"
              : "Create account"
            : isPending
              ? "Signing in…"
              : "Sign in"}
        </Button>
        {google ? (
          <GoogleSignInButton
            redirectTo={redirectTo}
            onStart={() => setError(null)}
            onError={() => showError({ message: "Cannot sign in with Google. Try again." })}
          />
        ) : null}
      </div>
    </form>
  );
}
