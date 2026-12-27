import { randomBytes } from "node:crypto";

import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FiberHandle from "effect/FiberHandle";
import * as Layer from "effect/Layer";
import * as Result from "effect/Result";

import type {
  AddMcpServer,
  McpSignInAnswer,
  McpSignInStep,
} from "@clanki/contracts/integrations/mcp";
import { mcpCatalog } from "@clanki/contracts/integrations/mcp-catalog";

import { type Access, createAccess } from "./access.ts";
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
  requireServer,
  requireStoredServer,
  saveSignedIn,
  type SignInTarget,
} from "./servers.ts";
import { McpSettings } from "./settings.ts";

const SIGN_IN_LIFETIME = "10 minutes";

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
  }
>()("@clanki/mcp/McpSignIns") {
  static readonly layer = Layer.effect(
    this,
    Effect.all({
      current: Effect.sync(() => ({ signIn: null })),
      expiry: FiberHandle.make(),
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

export const cancelSignIn = endSignIn("The sign-in was cancelled.");

/** The user opens it in their browser, so nothing but a web page. */
const isWebPage = (url: string) => /^https?:$/.test(URL.parse(url)?.protocol ?? "");

/** Registers Clanki again every time, because a server that forgot it only says so in the browser. */
const start = Effect.fnUntraced(function* (target: SignInTarget, phone: Phone) {
  const { getRedirectUrl } = yield* McpSettings;
  const { current, expiry } = yield* McpSignIns;
  const state = randomBytes(32).toString("base64url");
  const access = createAccess(getRedirectUrl(phone === null ? "computer" : "phone"), state, null);

  const content = yield* Effect.result(readServer(target.url, access));
  if (Result.isSuccess(content)) {
    const id = yield* saveSignedIn(target, content.success, null);
    const step: McpSignInStep = {
      type: "connected",
      server: yield* requireServer(id, target.userId),
    };
    return step;
  }
  const url = access.getSignInUrl();
  if (!(content.failure instanceof McpSignInNeeded)) {
    return yield* Effect.fail(content.failure);
  }
  if (url === null || !isWebPage(url)) {
    return yield* Effect.fail(new McpSignInFailed("The service has no page to sign in on."));
  }

  yield* endSignIn("Another sign-in took its place.");
  current.signIn = { target, phone, state, access, isOpen: true, ended: Deferred.makeUnsafe() };
  yield* FiberHandle.run(
    expiry,
    Effect.delay(endSignIn("The sign-in took too long. Try again."), SIGN_IN_LIFETIME),
  );
  const step: McpSignInStep = { type: "sign-in", url };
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

const finish = Effect.fnUntraced(function* (
  { target, access }: SignIn,
  { code, iss }: McpSignInAnswer,
) {
  if (!access.isAnswerFrom(iss)) {
    return yield* Effect.fail(
      new McpSignInFailed("The answer did not come from the service that you signed in to."),
    );
  }
  if (code === undefined) {
    return yield* Effect.fail(new McpSignInFailed("The service did not let Clanki in."));
  }
  const content = yield* exchangeCode(target.url, access, code).pipe(
    Effect.andThen(readServer(target.url, access)),
    Effect.catchTag("McpSignInNeeded", () =>
      Effect.fail(new McpSignInFailed("The service refused the sign-in. Try again.")),
    ),
  );
  return yield* saveSignedIn(target, content, access.getNewGrant());
});

/** Whoever knows the state may do this, once, from where the sign-in began. Gives the ID of the server. */
export const completeSignIn = Effect.fnUntraced(function* (answer: McpSignInAnswer, phone: Phone) {
  const { onError } = yield* McpSettings;
  const { signIn } = (yield* McpSignIns).current;
  if (!signIn?.isOpen || signIn.state !== answer.state || signIn.phone !== phone) {
    return yield* Effect.fail(new NoMcpSignIn());
  }
  signIn.isOpen = false;
  const exit = yield* finish(signIn, answer).pipe(
    Effect.catchDefect((error) => {
      onError(error, { source: "mcp_sign_in" });
      return Effect.fail(new McpSignInFailed());
    }),
    Effect.exit,
  );
  yield* Deferred.done(signIn.ended, exit);
  return yield* exit;
});

export const completeOnPhone = Effect.fnUntraced(function* (
  userId: string,
  answer: McpSignInAnswer,
  phone: string,
) {
  return yield* requireServer(yield* completeSignIn(answer, phone), userId);
});

export const waitForSignIn = Effect.fnUntraced(function* (userId: string) {
  const { signIn } = (yield* McpSignIns).current;
  const { ended } = signIn ?? (yield* Effect.fail(new NoMcpSignIn()));
  return yield* requireServer(yield* Deferred.await(ended), userId);
});
