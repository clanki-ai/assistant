import type { AiProvider, ProviderName } from "@clanki/providers";
import { z } from "zod";

import type { SignInStepInfo } from "@clanki/contracts/api/schemas";
import { AppError, isAppError } from "@clanki/contracts/errors";
import { captureError } from "#/lib/sentry/capture.ts";
import { runEffect } from "#/lib/services.ts";

const SIGN_IN_LIMIT_MS = 10 * 60_000;

/** The user opens it in their browser, so nothing but a web page. */
const pageSchema = z.url({ protocol: /^https$/ });

type SignIn = {
  controller: AbortController;
  needsCode: boolean;
  page: PromiseWithResolvers<string>;
  /** Exists while the vendor waits for the code that its page shows. */
  code: PromiseWithResolvers<string> | undefined;
  url: string | undefined;
  /** Why it failed. Never rejects. */
  ended: Promise<string | null>;
};

const holder = globalThis as typeof globalThis & {
  clankiSignIns?: Map<ProviderName, SignIn>;
  clankiSignInOutcomes?: Map<ProviderName, string | null>;
};
holder.clankiSignIns ??= new Map();
holder.clankiSignInOutcomes ??= new Map();
/** The sign-ins that wait for the user. */
const signIns = holder.clankiSignIns;
/** Why the last one failed, or null. A sign-in can be over before the page asks how it went. */
const outcomes = holder.clankiSignInOutcomes;

/** Starts over when a sign-in was already going on. Returns the page that the user has to open. */
export async function startSignIn(
  name: ProviderName,
  provider: AiProvider,
): Promise<SignInStepInfo> {
  await cancelSignIn(name);
  outcomes.delete(name);

  const controller = new AbortController();
  const signIn: SignIn = {
    controller,
    needsCode: provider.needsSignInCode,
    page: Promise.withResolvers(),
    code: undefined,
    url: undefined,
    ended: Promise.resolve(null),
  };
  signIns.set(name, signIn);
  const timer = setTimeout(
    () => controller.abort(new Error("The sign-in took too long. Try again.")),
    SIGN_IN_LIMIT_MS,
  );
  const signingIn = provider.signIn({
    onUrl: (url) => signIn.page.resolve(pageSchema.parse(url)),
    readCode: () => {
      signIn.code = Promise.withResolvers();
      return signIn.code.promise;
    },
  });
  signIn.ended = runEffect(signingIn, { signal: controller.signal })
    .then(
      () => null,
      (error: unknown) =>
        controller.signal.aborted ? toMessage(controller.signal.reason) : describeFailure(error),
    )
    .then((error) => {
      if (signIns.get(name) === signIn) {
        outcomes.set(name, error);
      }
      return error;
    })
    .finally(() => {
      clearTimeout(timer);
      if (signIns.get(name) === signIn) {
        signIns.delete(name);
      }
    });

  const outcome = await Promise.race([
    signIn.page.promise.then((url) => ({ url })),
    signIn.ended.then((error) => ({ error })),
  ]);
  if ("error" in outcome) {
    throw signInError(outcome.error ?? "The sign-in ended before it showed a page.");
  }
  signIn.url = outcome.url;
  return { url: outcome.url, needsCode: signIn.needsCode };
}

/** The sign-in that waits for the user, for a page that was opened again meanwhile. */
export function getSignInStep(name: ProviderName): SignInStepInfo | null {
  const signIn = signIns.get(name);
  return signIn?.url ? { url: signIn.url, needsCode: signIn.needsCode } : null;
}

export function submitSignInCode(name: ProviderName, code: string): void {
  const signIn = signIns.get(name);
  if (!signIn?.code) {
    throw new AppError("No sign-in is waiting for a code. Start again.", "no_sign_in", 409);
  }
  signIn.code.resolve(code);
}

/** Settles when the user is done, or rejects with the reason that it failed. */
export async function waitForSignIn(name: ProviderName): Promise<void> {
  const signIn = signIns.get(name);
  const error = signIn ? await signIn.ended : outcomes.get(name);
  if (error === undefined) {
    throw new AppError("No sign-in was started. Start again.", "no_sign_in", 409);
  }
  if (error) {
    throw signInError(error);
  }
}

export async function cancelSignIn(name: ProviderName): Promise<void> {
  const signIn = signIns.get(name);
  signIn?.controller.abort(new Error("The sign-in was cancelled."));
  await signIn?.ended;
}

export async function cancelAllSignIns(): Promise<void> {
  await Promise.all([...signIns.keys()].map((name) => cancelSignIn(name)));
}

/** Only our own words: the text of other errors can hold anything. */
function describeFailure(error: unknown) {
  if (isAppError(error) && error.code !== "failed") {
    return error.message;
  }
  captureError(error, { source: "ai_sign_in" });
  return "The sign-in failed. Try again.";
}

function toMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function signInError(message: string) {
  return new AppError(message, "sign_in_failed", 502);
}
