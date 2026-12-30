import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as FiberHandle from "effect/FiberHandle";
import * as Layer from "effect/Layer";
import * as Semaphore from "effect/Semaphore";

import { AppError } from "@clanki/contracts/errors";
import type { accountRequestSchema } from "@clanki/contracts/connect/account";
import { topics } from "@clanki/contracts/topics";
import { announce } from "@clanki/db/changes";

import { captureUnexpectedError } from "#/lib/sentry/capture.ts";

import { disconnectAccount, requestAccount } from "./account.ts";
import { isConnectOn, saveConnect } from "./devices.ts";
import { holdRelaySocket, type AnswerDevice } from "./relay-socket.ts";

const FIRST_PAUSE_MS = 1_000;
const LONGEST_PAUSE_MS = 60_000;
/** While someone signs in, because the relay accepting the server is how it learns that they did. */
const SIGN_IN_PAUSE_MS = 3_000;

type State = {
  isConnected: boolean;
  account: "missing" | "connected" | null;
  signIn: typeof accountRequestSchema.Type | null;
};
const NOT_CONNECTED: State = { isConnected: false, account: null, signIn: null };

export type Connect = { readonly _: unique symbol };

/** The connection of this server to the relay, through which its devices reach it. */
export const Connect = Context.Service<
  Connect,
  {
    readonly turn: Semaphore.Semaphore;
    readonly connection: FiberHandle.FiberHandle;
    readonly answer: Deferred.Deferred<AnswerDevice>;
    readonly state: State;
  }
>("@clanki/server/connect/Connect");

export const connectLayer = Layer.effect(
  Connect,
  Effect.all({
    turn: Semaphore.make(1),
    connection: FiberHandle.make(),
    answer: Deferred.make<AnswerDevice>(),
    state: Effect.sync(() => ({ ...NOT_CONNECTED })),
  }),
);

/** Most of what the relay says, it said before. */
function changeState(state: State, changes: Partial<State>) {
  const before = { ...state };
  Object.assign(state, changes);
  // With a copy, because `Equal` remembers what it said about an object.
  if (!Equal.equals(before, { ...state })) {
    announce([topics.connect]);
  }
}

/** Null once it has expired. */
const findSignIn = Effect.gen(function* () {
  const { signIn } = (yield* Connect).state;
  return signIn && signIn.expiresAt.getTime() > (yield* Clock.currentTimeMillis) ? signIn : null;
});

const stayConnected = Effect.gen(function* () {
  const { answer, state } = yield* Connect;
  const answerDevice = yield* Deferred.await(answer);
  let pauseMs = FIRST_PAUSE_MS;
  const news = {
    onConnected: (needsAccount: boolean) => {
      changeState(state, {
        isConnected: true,
        account: needsAccount ? "connected" : null,
        signIn: null,
      });
    },
    onNoAccount: () => {
      changeState(state, { account: "missing" });
    },
  };
  for (;;) {
    const startedAt = yield* Clock.currentTimeMillis;
    yield* holdRelaySocket(answerDevice, news).pipe(
      Effect.catchDefect((error) =>
        Effect.sync(() => captureUnexpectedError(error, { source: "connect" })),
      ),
      Effect.ensuring(
        Effect.sync(() => {
          changeState(state, { isConnected: false });
        }),
      ),
    );
    // Not once it is connected, because the relay can refuse the server right after that.
    if ((yield* Clock.currentTimeMillis) - startedAt > LONGEST_PAUSE_MS) {
      pauseMs = FIRST_PAUSE_MS;
    }
    const signIn = yield* findSignIn;
    changeState(state, { signIn });
    yield* Effect.sleep(signIn ? SIGN_IN_PAUSE_MS : pauseMs);
    pauseMs = Math.min(pauseMs * 2, LONGEST_PAUSE_MS);
  }
});

export const startConnect = Effect.fnUntraced(function* (answerDevice: AnswerDevice) {
  const { answer, connection } = yield* Connect;
  yield* Deferred.succeed(answer, answerDevice);
  if (yield* isConnectOn) {
    yield* FiberHandle.run(connection, stayConnected, { onlyIfMissing: true });
  }
});

export const stopConnect = Connect.use(({ connection }) => FiberHandle.clear(connection));

/** At once, instead of after the pause. */
const connectAgain = Connect.use(({ connection }) => FiberHandle.run(connection, stayConnected));

export const getConnectState = Effect.gen(function* () {
  const { isConnected, account } = (yield* Connect).state;
  const signIn = yield* findSignIn;
  const isOn = yield* isConnectOn;
  return {
    isOn,
    isConnected,
    // The relay can still have refused the server while Connect was being turned off.
    account: isOn ? account : null,
    signIn: signIn && { url: signIn.url, code: signIn.code },
  };
});

export const switchConnect = Effect.fnUntraced(function* (isOn: boolean) {
  const { turn, state } = yield* Connect;
  yield* Semaphore.withPermit(
    turn,
    Effect.gen(function* () {
      yield* saveConnect(isOn);
      if (isOn && state.isConnected) {
        return;
      }
      yield* isOn
        ? connectAgain
        : Effect.andThen(
            stopConnect,
            Effect.sync(() => changeState(state, NOT_CONNECTED)),
          );
    }),
  );
  return yield* getConnectState;
});

class ConnectIsOff extends AppError {
  readonly _tag = "ConnectIsOff";

  constructor() {
    super("Turn on Connect first", "connect_off", 409);
  }
}

/** The state then has the address and the code, until someone confirmed it or it expired. */
export const signInToConnect = Effect.gen(function* () {
  const { turn, state } = yield* Connect;
  yield* Semaphore.withPermit(
    turn,
    Effect.gen(function* () {
      if (!(yield* isConnectOn)) {
        return yield* Effect.fail(new ConnectIsOff());
      }
      changeState(state, { signIn: yield* requestAccount });
      yield* connectAgain;
    }),
  );
  return yield* getConnectState;
});

/** The relay then refuses this server. */
export const disconnectFromAccount = Effect.gen(function* () {
  const { turn, state } = yield* Connect;
  yield* Semaphore.withPermit(
    turn,
    Effect.gen(function* () {
      yield* disconnectAccount;
      changeState(state, { account: "missing" });
      if (yield* isConnectOn) {
        yield* connectAgain;
      }
    }),
  );
  return yield* getConnectState;
});
