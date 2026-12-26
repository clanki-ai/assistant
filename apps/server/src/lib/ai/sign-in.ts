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

import { AiProviders } from "./service.ts";

class SignInFailed extends AppError {
  readonly _tag = "SignInFailed";

  constructor(message: string) {
    super(message, "sign_in_failed", 502);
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
  /** What the user has to do. Null before the vendor gives its page, and when it is over. */
  step: SignInStepInfo | null;
  /** Gives the vendor the code that its page shows. Null unless the vendor waits for it. */
  sendCode: ((code: string) => void) | null;
  readonly ended: Deferred.Deferred<void, SignInFailed>;
};

export class SignIns extends Context.Service<
  SignIns,
  {
    /** The last one of each provider. It can be over before the page asks how it went. */
    readonly last: Map<ProviderName, SignIn>;
    /** Interrupting one cancels the sign-in. */
    readonly fibers: FiberMap.FiberMap<ProviderName>;
  }
>()("@clanki/server/ai/SignIns") {
  static readonly layer = Layer.effect(
    this,
    Effect.map(FiberMap.make<ProviderName>(), (fibers) => ({ last: new Map(), fibers })),
  );
}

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

/** Starts over when a sign-in was already going on. Returns the page that the user has to open. */
export const startSignIn = Effect.fnUntraced(function* (name: ProviderName) {
  const { last, fibers } = yield* SignIns;
  const ai = yield* AiProviders;
  const provider = yield* ai.get(name);
  yield* cancelSignIn(name);

  const page = yield* Deferred.make<SignInStepInfo, SignInFailed>();
  const ended: Deferred.Deferred<void, SignInFailed> = Deferred.makeUnsafe();
  const signIn: SignIn = { step: null, sendCode: null, ended };
  last.set(name, signIn);
  const signingIn = provider.signIn({
    onUrl: (url) => {
      signIn.step = { url: parsePage(url), needsCode: provider.needsSignInCode };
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

/** The sign-in that waits for the user, for a page that was opened again meanwhile. */
export const getSignInStep = (name: ProviderName) =>
  SignIns.useSync(({ last }) => last.get(name)?.step ?? null);

export const submitSignInCode = Effect.fnUntraced(function* (name: ProviderName, code: string) {
  const { last } = yield* SignIns;
  const sendCode =
    last.get(name)?.sendCode ??
    (yield* Effect.fail(new NoSignIn("No sign-in is waiting for a code. Start again.")));
  sendCode(code);
});

/** Succeeds when the user is done, or fails with the reason that it went wrong. */
export const waitForSignIn = Effect.fnUntraced(function* (name: ProviderName) {
  const { last } = yield* SignIns;
  const { ended } =
    last.get(name) ?? (yield* Effect.fail(new NoSignIn("No sign-in was started. Start again.")));
  yield* Deferred.await(ended);
});

export const cancelSignIn = (name: ProviderName) =>
  SignIns.use(({ fibers }) => FiberMap.remove(fibers, name));

/** For the end of the server. */
export const cancelAllSignIns = SignIns.use(({ fibers }) => FiberMap.clear(fibers));
