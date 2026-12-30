import { randomBytes } from "node:crypto";

import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as FiberHandle from "effect/FiberHandle";
import * as FiberSet from "effect/FiberSet";
import * as Layer from "effect/Layer";
import * as Result from "effect/Result";

import type {
  AddMcpServer,
  McpSignInAnswer,
  McpSignInStep,
} from "@clanki/contracts/integrations/mcp";
import { mcpCatalog } from "@clanki/contracts/integrations/mcp-catalog";

import { type Access, createAccess } from "./access.ts";
import { askForAccess, requestCode, type SignInCode } from "./code.ts";
import { exchangeCode, readServer, type ServerContent } from "./connection.ts";
import {
  McpAlreadyConnected,
  McpCatalogEntryNotFound,
  type McpError,
  type McpServerNotFound,
  McpSignInFailed,
  McpSignInNeeded,
  NoMcpSignIn,
} from "./errors.ts";
import {
  findCatalogEntry,
  getCatalogId,
  listStoredServers,
  requireServer,
  requireStoredServer,
  saveSignedIn,
  type SignInTarget,
} from "./servers.ts";
import { McpSettings } from "./settings.ts";

const SIGN_IN_LIFETIME = "10 minutes";
/** How much longer to wait between questions when the service says that they come too fast. */
const SLOWER = Duration.seconds(5);

/** The session of the other device that signs in, or null for a browser on this computer. */
type OtherDevice = string | null;
export type SignInPlace = {
  readonly device: OtherDevice;
  /** Where the browser returns to. */
  readonly redirectUrl: string;
};

type SignInStage =
  /** The user is still in the browser. */
  | { readonly type: "open" }
  /** Clanki reads the server and saves it. An interrupt stops the reading, but not the save. */
  | { readonly type: "completing"; readonly work: Fiber.Fiber<unknown> }
  | { readonly type: "ended" };

type SignIn = {
  readonly target: SignInTarget;
  /** Only who began the sign-in can complete it. */
  readonly device: OtherDevice;
  /** Only the page that the user signs in on gets it, and it works once. */
  readonly state: string;
  readonly access: Access;
  stage: SignInStage;
  /** With the id of the server. */
  readonly outcome: Deferred.Deferred<string, McpError | McpServerNotFound>;
};

export type McpSignIns = { readonly _: unique symbol };

export const McpSignIns = Context.Service<
  McpSignIns,
  {
    /** It can be over before Clanki asks how it went. */
    readonly current: { signIn: SignIn | null };
    readonly expiry: FiberHandle.FiberHandle;
    /** Each waits until the user typed a code, and ends by itself after its sign-in. */
    readonly codes: FiberSet.FiberSet;
  }
>("@clanki/mcp/McpSignIns");

export const mcpSignInsLayer = Layer.effect(
  McpSignIns,
  Effect.all({
    current: Effect.sync(() => ({ signIn: null })),
    expiry: FiberHandle.make(),
    codes: FiberSet.make(),
  }),
);

/** Changes nothing about a server that is saved already, or is being saved. */
const endSignIn = Effect.fnUntraced(function* (signIn: SignIn, reason: string) {
  switch (signIn.stage.type) {
    case "open":
      break;
    case "completing": {
      yield* Fiber.interrupt(signIn.stage.work);
      break;
    }
    case "ended":
      return;
  }
  signIn.stage = { type: "ended" };
  yield* Deferred.fail(signIn.outcome, new McpSignInFailed(reason));
});

/** Not while Clanki completes it, because the user did their part in time. */
const expireSignIn = Effect.fnUntraced(function* (signIn: SignIn) {
  if (signIn.stage.type === "open") {
    yield* endSignIn(signIn, "The sign-in took too long. Try again.");
  }
});

/** Fails when the server is connected after all. */
export const cancelSignIn = Effect.fnUntraced(function* (device: OtherDevice) {
  const { signIn } = (yield* McpSignIns).current;
  if (signIn?.device !== device) {
    return;
  }
  yield* endSignIn(signIn, "The sign-in was cancelled.");
  const outcome = yield* Effect.exit(Deferred.await(signIn.outcome));
  if (Exit.isSuccess(outcome)) {
    const { name } = yield* requireServer(outcome.value, signIn.target.userId);
    return yield* Effect.fail(new McpAlreadyConnected(name));
  }
});

/** The user opens it in their browser, so nothing but a web page. */
const isWebPage = (url: string) => /^https?:$/.test(URL.parse(url)?.protocol ?? "");

const complete = Effect.fnUntraced(function* (
  signIn: SignIn,
  reading: Effect.Effect<ServerContent, McpError>,
) {
  const { onError } = yield* McpSettings;
  const { target, access, outcome } = signIn;
  const work = yield* Effect.uninterruptibleMask((restore) =>
    restore(reading).pipe(
      Effect.catchTag("McpSignInNeeded", () =>
        Effect.fail(new McpSignInFailed("The service refused the sign-in. Try again.")),
      ),
      Effect.flatMap((content) => saveSignedIn(target, content, access.getNewGrant())),
      Effect.catchDefect((error) => {
        onError(error, { source: "mcp_sign_in" });
        return Effect.fail(new McpSignInFailed());
      }),
      Effect.matchEffect({
        onSuccess: (id) => Deferred.succeed(outcome, id),
        onFailure: (error) => Deferred.fail(outcome, error),
      }),
    ),
  ).pipe(Effect.forkChild);
  signIn.stage = { type: "completing", work };
  yield* Fiber.await(work);
  signIn.stage = { type: "ended" };
});

/** Stops once the sign-in was cancelled or took too long. */
const waitForCode = Effect.fnUntraced(function* (signIn: SignIn, code: SignInCode) {
  const isOver = () => signIn.stage.type !== "open";
  let { interval } = code;
  while (!isOver()) {
    yield* Effect.sleep(interval);
    const answer = yield* Effect.result(askForAccess(signIn.target.url, code));
    if (isOver()) {
      return;
    }
    if (Result.isFailure(answer)) {
      yield* complete(signIn, Effect.fail(answer.failure));
    } else if (answer.success.type === "tokens") {
      signIn.access.saveTokens(answer.success.tokens);
      yield* complete(signIn, readServer(signIn.target.url, signIn.access));
    } else if (answer.success.type === "slower") {
      interval = Duration.sum(interval, SLOWER);
    }
  }
});

/** Registers Clanki again every time, because a server that forgot it only says so in the browser. */
const start = Effect.fnUntraced(function* (
  target: SignInTarget,
  { device, redirectUrl }: SignInPlace,
) {
  const { current, expiry, codes } = yield* McpSignIns;
  const app = findCatalogEntry(target.url)?.app;
  const state = randomBytes(32).toString("base64url");
  const access = createAccess(redirectUrl, state, null, app?.clientId);

  const content = yield* Effect.result(readServer(target.url, access));
  if (Result.isSuccess(content)) {
    const id = yield* saveSignedIn(target, content.success, null);
    const step: McpSignInStep = {
      type: "connected",
      server: yield* requireServer(id, target.userId),
    };
    return step;
  }
  if (!(content.failure instanceof McpSignInNeeded)) {
    return yield* Effect.fail(content.failure);
  }
  const code = app ? yield* requestCode(target.url, access, app.clientId) : null;
  const url = code ? code.url : access.getSignInUrl();
  if (url === null || !isWebPage(url)) {
    return yield* Effect.fail(new McpSignInFailed("The service has no page to sign in on."));
  }

  const previous = current.signIn;
  const signIn: SignIn = {
    target,
    device,
    state,
    access,
    stage: { type: "open" },
    outcome: Deferred.makeUnsafe(),
  };
  current.signIn = signIn;
  yield* FiberHandle.run(expiry, Effect.delay(expireSignIn(signIn), SIGN_IN_LIFETIME));
  if (previous) {
    yield* endSignIn(previous, "Another sign-in took its place.");
  }
  if (code) {
    yield* FiberSet.run(codes, waitForCode(signIn, code));
  }
  const step: McpSignInStep = code
    ? { type: "code", url, code: code.userCode }
    : { type: "sign-in", url };
  return step;
});

export const addServer = Effect.fnUntraced(function* (
  userId: string,
  wanted: AddMcpServer,
  place: SignInPlace,
) {
  const entry =
    "catalogId" in wanted
      ? mcpCatalog.find(({ id }) => id === wanted.catalogId)
      : findCatalogEntry(wanted.url);
  if (!entry) {
    return yield* "url" in wanted
      ? start({ id: null, userId, url: wanted.url, entry: null }, place)
      : Effect.fail(new McpCatalogEntryNotFound());
  }
  const servers = yield* listStoredServers(userId);
  if (servers.some((server) => getCatalogId(server) === entry.id)) {
    return yield* Effect.fail(new McpAlreadyConnected(entry.name));
  }
  return yield* start({ id: null, userId, url: entry.url, entry }, place);
});

export const signInAgain = Effect.fnUntraced(function* (
  id: string,
  userId: string,
  place: SignInPlace,
) {
  const { url } = yield* requireStoredServer(id, userId);
  return yield* start({ id, userId, url, entry: null }, place);
});

const readAnswer = Effect.fnUntraced(function* (signIn: SignIn, { code, iss }: McpSignInAnswer) {
  const { target, access } = signIn;
  if (!access.isAnswerFrom(iss)) {
    return yield* Effect.fail(
      new McpSignInFailed("The answer did not come from the service that you signed in to."),
    );
  }
  if (code === undefined) {
    return yield* Effect.fail(new McpSignInFailed("The service did not let Clanki in."));
  }
  yield* exchangeCode(target.url, access, code, iss);
  return yield* readServer(target.url, access);
});

/** Whoever knows the state may do this, once, from where the sign-in began. Gives the ID of the server. */
export const completeSignIn = Effect.fnUntraced(function* (
  answer: McpSignInAnswer,
  device: OtherDevice,
) {
  const { signIn } = (yield* McpSignIns).current;
  if (signIn?.stage.type !== "open" || signIn.state !== answer.state || signIn.device !== device) {
    return yield* Effect.fail(new NoMcpSignIn());
  }
  yield* complete(signIn, readAnswer(signIn, answer));
  return yield* Deferred.await(signIn.outcome);
});

export const completeFromDevice = Effect.fnUntraced(function* (
  userId: string,
  answer: McpSignInAnswer,
  device: string,
) {
  return yield* requireServer(yield* completeSignIn(answer, device), userId);
});

export const waitForSignIn = Effect.fnUntraced(function* (userId: string, device: OtherDevice) {
  const { signIn } = (yield* McpSignIns).current;
  if (signIn?.device !== device) {
    return yield* Effect.fail(new NoMcpSignIn());
  }
  return yield* requireServer(yield* Deferred.await(signIn.outcome), userId);
});
