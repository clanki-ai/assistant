import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FiberHandle from "effect/FiberHandle";
import * as Layer from "effect/Layer";
import * as Semaphore from "effect/Semaphore";

import { captureUnexpectedError } from "#/lib/sentry/capture.ts";

import { isConnectOn, saveConnect } from "./devices.ts";
import { holdRelaySocket, type AnswerDevice } from "./relay-socket.ts";

const FIRST_PAUSE_MS = 1_000;
const LONGEST_PAUSE_MS = 60_000;

/** The connection of this server to the relay, through which its devices reach it. */
export class Connect extends Context.Service<
  Connect,
  {
    readonly turn: Semaphore.Semaphore;
    readonly connection: FiberHandle.FiberHandle;
    readonly answer: Deferred.Deferred<AnswerDevice>;
    readonly state: { isConnected: boolean };
  }
>()("@clanki/server/connect/Connect") {
  static readonly layer = Layer.effect(
    this,
    Effect.all({
      turn: Semaphore.make(1),
      connection: FiberHandle.make(),
      answer: Deferred.make<AnswerDevice>(),
      state: Effect.sync(() => ({ isConnected: false })),
    }),
  );
}

const stayConnected = Effect.gen(function* () {
  const { answer, state } = yield* Connect;
  const answerDevice = yield* Deferred.await(answer);
  let pauseMs = FIRST_PAUSE_MS;
  const onConnected = Effect.sync(() => {
    state.isConnected = true;
  });
  for (;;) {
    const startedAt = yield* Clock.currentTimeMillis;
    yield* holdRelaySocket(answerDevice, onConnected).pipe(
      Effect.catchDefect((error) =>
        Effect.sync(() => captureUnexpectedError(error, { source: "connect" })),
      ),
      Effect.ensuring(
        Effect.sync(() => {
          state.isConnected = false;
        }),
      ),
    );
    // Not once it is connected, because the relay can refuse the server right after that.
    if ((yield* Clock.currentTimeMillis) - startedAt > LONGEST_PAUSE_MS) {
      pauseMs = FIRST_PAUSE_MS;
    }
    yield* Effect.sleep(pauseMs);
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

export const getConnectState = Effect.gen(function* () {
  const { state } = yield* Connect;
  return { isOn: yield* isConnectOn, isConnected: state.isConnected };
});

export const switchConnect = Effect.fnUntraced(function* (isOn: boolean) {
  const { turn, connection } = yield* Connect;
  yield* Semaphore.withPermit(
    turn,
    Effect.gen(function* () {
      yield* saveConnect(isOn);
      yield* isOn
        ? FiberHandle.run(connection, stayConnected, { onlyIfMissing: true })
        : stopConnect;
    }),
  );
  return yield* getConnectState;
});
