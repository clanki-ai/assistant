import { randomBytes } from "node:crypto";

import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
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
import type { Db } from "@clanki/db/service";

import { type Access, createAccess } from "./access.ts";
import { askForAccess, requestCode, type SignInCode } from "./code.ts";
import { exchangeCode, readServer } from "./connection.ts";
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
  type McpServers,
  requireServer,
  requireStoredServer,
  saveSignedIn,
  type SignInTarget,
} from "./servers.ts";
import { McpSettings } from "./settings.ts";

const SIGN_IN_LIFETIME = "10 minutes";
/** How much longer to wait between questions when the service says that they come too fast. */
const SLOWER = Duration.seconds(5);

/** The session of the phone that signs in, or null for a browser on this computer. */
type Phone = string | null;

type SignIn = {
  readonly target: SignInTarget;
  /** Only who began the sign-in can complete it. */
  readonly phone: Phone;
  /** Only the page that the user signs in on gets it, and it works once. */
  readonly state: string;
  readonly access: Access;
  /** Whether the browser can still come back. */
  isOpen: boolean;
  /** With the id of the server. */
  readonly ended: Deferred.Deferred<string, McpError | McpServerNotFound>;
};

export class McpSignIns extends Context.Service<
  McpSignIns,
  {
    /** It can be over before Clanki asks how it went. */
    readonly current: { signIn: SignIn | null };
    readonly expiry: FiberHandle.FiberHandle;
    /** Each waits until the user typed a code, and ends by itself after its sign-in. */
    readonly codes: FiberSet.FiberSet;
  }
>()("@clanki/mcp/McpSignIns") {
  static readonly layer = Layer.effect(
    this,
    Effect.all({
      current: Effect.sync(() => ({ signIn: null })),
      expiry: FiberHandle.make(),
      codes: FiberSet.make(),
    }),
  );
}

const endSignIn = Effect.fnUntraced(function* (reason: string) {
  const { signIn } = (yield* McpSignIns).current;
  if (signIn?.isOpen) {
    signIn.isOpen = false;
    yield* Deferred.fail(signIn.ended, new McpSignInFailed(reason));
  }
});

export const cancelSignIn = Effect.fnUntraced(function* (phone: Phone) {
  if ((yield* McpSignIns).current.signIn?.phone === phone) {
    yield* endSignIn("The sign-in was cancelled.");
  }
});

/** The user opens it in their browser, so nothing but a web page. */
const isWebPage = (url: string) => /^https?:$/.test(URL.parse(url)?.protocol ?? "");

const complete = Effect.fnUntraced(function* (
  signIn: SignIn,
  finishing: Effect.Effect<string, McpError | McpServerNotFound, McpServers | McpSettings | Db>,
) {
  const { onError } = yield* McpSettings;
  signIn.isOpen = false;
  const exit = yield* finishing.pipe(
    Effect.catchDefect((error) => {
      onError(error, { source: "mcp_sign_in" });
      return Effect.fail(new McpSignInFailed());
    }),
    Effect.exit,
  );
  yield* Deferred.done(signIn.ended, exit);
  return exit;
});

const saveAccess = Effect.fnUntraced(function* ({ target, access }: SignIn) {
  const content = yield* readServer(target.url, access).pipe(
    Effect.catchTag("McpSignInNeeded", () =>
      Effect.fail(new McpSignInFailed("The service refused the sign-in. Try again.")),
    ),
  );
  return yield* saveSignedIn(target, content, access.getNewGrant());
});

/** Stops once the sign-in was cancelled or took too long. */
const waitForCode = Effect.fnUntraced(function* (signIn: SignIn, code: SignInCode) {
  const isOver = () => !signIn.isOpen;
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
      yield* complete(signIn, saveAccess(signIn));
    } else if (answer.success.type === "slower") {
      interval = Duration.sum(interval, SLOWER);
    }
  }
});

/** Registers Clanki again every time, because a server that forgot it only says so in the browser. */
const start = Effect.fnUntraced(function* (target: SignInTarget, phone: Phone) {
  const { getRedirectUrl } = yield* McpSettings;
  const { current, expiry, codes } = yield* McpSignIns;
  const app = findCatalogEntry(target.url)?.app;
  const state = randomBytes(32).toString("base64url");
  const access = createAccess(
    getRedirectUrl(phone === null ? "computer" : "phone"),
    state,
    null,
    app?.clientId,
  );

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

  yield* endSignIn("Another sign-in took its place.");
  const signIn: SignIn = {
    target,
    phone,
    state,
    access,
    isOpen: true,
    ended: Deferred.makeUnsafe(),
  };
  current.signIn = signIn;
  yield* FiberHandle.run(
    expiry,
    Effect.delay(endSignIn("The sign-in took too long. Try again."), SIGN_IN_LIFETIME),
  );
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
  phone: Phone,
) {
  const entry =
    "catalogId" in wanted
      ? mcpCatalog.find(({ id }) => id === wanted.catalogId)
      : findCatalogEntry(wanted.url);
  if (!entry) {
    return yield* "url" in wanted
      ? start({ id: null, userId, url: wanted.url, entry: null }, phone)
      : Effect.fail(new McpCatalogEntryNotFound());
  }
  const servers = yield* listStoredServers(userId);
  if (servers.some((server) => getCatalogId(server) === entry.id)) {
    return yield* Effect.fail(new McpAlreadyConnected(entry.name));
  }
  return yield* start({ id: null, userId, url: entry.url, entry }, phone);
});

export const signInAgain = Effect.fnUntraced(function* (id: string, userId: string, phone: Phone) {
  const { url } = yield* requireStoredServer(id, userId);
  return yield* start({ id, userId, url, entry: null }, phone);
});

const finish = Effect.fnUntraced(function* (signIn: SignIn, { code, iss }: McpSignInAnswer) {
  const { target, access } = signIn;
  if (!access.isAnswerFrom(iss)) {
    return yield* Effect.fail(
      new McpSignInFailed("The answer did not come from the service that you signed in to."),
    );
  }
  if (code === undefined) {
    return yield* Effect.fail(new McpSignInFailed("The service did not let Clanki in."));
  }
  yield* exchangeCode(target.url, access, code).pipe(
    Effect.catchTag("McpSignInNeeded", () =>
      Effect.fail(new McpSignInFailed("The service refused the sign-in. Try again.")),
    ),
  );
  return yield* saveAccess(signIn);
});

/** Whoever knows the state may do this, once, from where the sign-in began. Gives the ID of the server. */
export const completeSignIn = Effect.fnUntraced(function* (answer: McpSignInAnswer, phone: Phone) {
  const { signIn } = (yield* McpSignIns).current;
  if (!signIn?.isOpen || signIn.state !== answer.state || signIn.phone !== phone) {
    return yield* Effect.fail(new NoMcpSignIn());
  }
  return yield* yield* complete(signIn, finish(signIn, answer));
});

export const completeOnPhone = Effect.fnUntraced(function* (
  userId: string,
  answer: McpSignInAnswer,
  phone: string,
) {
  return yield* requireServer(yield* completeSignIn(answer, phone), userId);
});

export const waitForSignIn = Effect.fnUntraced(function* (userId: string, phone: Phone) {
  const { signIn } = (yield* McpSignIns).current;
  if (signIn?.phone !== phone) {
    return yield* Effect.fail(new NoMcpSignIn());
  }
  return yield* requireServer(yield* Deferred.await(signIn.ended), userId);
});
