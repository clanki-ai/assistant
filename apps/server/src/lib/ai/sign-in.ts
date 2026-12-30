import type { ProviderName } from "@clanki/providers";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FiberMap from "effect/FiberMap";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";

import type { SignInStepInfo } from "@clanki/contracts/api/schemas";
import { AppError, isAppError } from "@clanki/contracts/errors";
import { captureError } from "#/lib/sentry/capture.ts";

import { getProvider } from "./service.ts";

class SignInFailed extends AppError {
  readonly _tag = "SignInFailed";

  constructor(message: string) {
    super(message, "sign_in_failed", 502);
  }
}

class UnknownSignInMethod extends AppError {
  readonly _tag = "UnknownSignInMethod";

  constructor() {
    super("This provider has no such way to sign in.", "unknown_sign_in_method", 400);
  }
}

class NoSignIn extends AppError {
  readonly _tag = "NoSignIn";

  constructor(message: string) {
    super(message, "no_sign_in", 409);
  }
}

/** The user opens it in their browser, so nothing but a web page. */
const parsePage = Schema.decodeUnknownSync(
  Schema.String.check(
    Schema.makeFilter((url) => URL.parse(url)?.protocol === "https:" || "Not a web page"),
  ),
);

type SignIn = {
  step: SignInStepInfo | null;
  sendCode: ((code: string) => void) | null;
  readonly ended: Deferred.Deferred<void, SignInFailed>;
};

export type SignIns = { readonly _: unique symbol };

export const SignIns = Context.Service<
  SignIns,
  {
    /** The last one can be over before the page asks how it went. */
    readonly last: Map<ProviderName, SignIn>;
    readonly fibers: FiberMap.FiberMap<ProviderName>;
  }
>("@clanki/server/ai/SignIns");

export const signInsLayer = Layer.effect(
  SignIns,
  Effect.map(FiberMap.make<ProviderName>(), (fibers) => ({ last: new Map(), fibers })),
);

/** Only our own words: the text of other errors can hold anything. */
function describeFailure(cause: Cause.Cause<AppError>): SignInFailed {
  if (Cause.hasInterrupts(cause)) {
    return new SignInFailed("The sign-in was cancelled.");
  }
  const error = Cause.squash(cause);
  if (isAppError(error) && error.code !== "failed") {
    return new SignInFailed(error.message);
  }
  captureError(error, { source: "ai_sign_in" });
  return new SignInFailed("The sign-in failed. Try again.");
}

export const startSignIn = Effect.fnUntraced(function* (
  name: ProviderName,
  methodId: string | null,
) {
  const { last, fibers } = yield* SignIns;
  const provider = yield* getProvider(name);
  const method = provider.signInMethods.find(({ id }) => id === methodId);
  if (methodId !== null && !method) {
    return yield* Effect.fail(new UnknownSignInMethod());
  }
  yield* cancelSignIn(name);

  const page = yield* Deferred.make<SignInStepInfo, SignInFailed>();
  const ended: Deferred.Deferred<void, SignInFailed> = Deferred.makeUnsafe();
  const signIn: SignIn = { step: null, sendCode: null, ended };
  last.set(name, signIn);
  const signingIn = provider.signIn({
    method,
    onUrl: (url, localUrl) => {
      signIn.step = {
        url: parsePage(url),
        needsCode: provider.needsSignInCode,
        localUrl: localUrl === undefined ? null : parsePage(localUrl),
      };
      Deferred.doneUnsafe(page, Effect.succeed(signIn.step));
    },
    readCode: () => {
      const { promise, resolve } = Promise.withResolvers<string>();
      signIn.sendCode = resolve;
      return promise;
    },
  });
  const work = Effect.gen(function* () {
    const end = yield* signingIn.pipe(
      Effect.timeoutOrElse({
        duration: "10 minutes",
        orElse: () => Effect.fail(new SignInFailed("The sign-in took too long. Try again.")),
      }),
      Effect.interruptible,
      Effect.catchCause((cause) => Effect.fail(describeFailure(cause))),
      Effect.exit,
    );
    signIn.step = null;
    signIn.sendCode = null;
    yield* Deferred.done(ended, end);
    // Does nothing when the user got the page.
    const noPage = Effect.fail(new SignInFailed("The sign-in ended before it showed a page."));
    yield* Deferred.complete(page, Effect.andThen(end, noPage));
  });
  yield* FiberMap.run(fibers, name, Effect.uninterruptible(work));
  return yield* Deferred.await(page);
});

export const getSignInStep = (name: ProviderName) =>
  SignIns.useSync(({ last }) => last.get(name)?.step ?? null);

export const submitSignInCode = Effect.fnUntraced(function* (name: ProviderName, code: string) {
  const { last } = yield* SignIns;
  const sendCode =
    last.get(name)?.sendCode ??
    (yield* Effect.fail(new NoSignIn("No sign-in is waiting for a code. Start again.")));
  sendCode(code);
});

export const waitForSignIn = Effect.fnUntraced(function* (name: ProviderName) {
  const { last } = yield* SignIns;
  const { ended } =
    last.get(name) ?? (yield* Effect.fail(new NoSignIn("No sign-in was started. Start again.")));
  yield* Deferred.await(ended);
});

export const cancelSignIn = (name: ProviderName) =>
  SignIns.use(({ fibers }) => FiberMap.remove(fibers, name));

export const cancelAllSignIns = SignIns.use(({ fibers }) => FiberMap.clear(fibers));
