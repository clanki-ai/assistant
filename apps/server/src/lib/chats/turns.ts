import type { AgentSession } from "@clanki/providers";
import { Browsers } from "@clanki/vm/browser";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FiberHandle from "effect/FiberHandle";
import * as FiberMap from "effect/FiberMap";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import * as Semaphore from "effect/Semaphore";

import type { ServerTool } from "#/lib/agent-tools/define.ts";
import type { ToolServices } from "#/lib/ai/tools/server.ts";
import type { KnownNotes } from "#/lib/notes.ts";
import type { ChatMessage, ChatStreamEvent } from "@clanki/contracts/chats/types";
import { AppError } from "@clanki/contracts/errors";

import { type ChatRow, endInterruptedAnswers } from "./store.ts";

type EndedBy =
  /** Nothing stopped it: it is done, or it failed. */
  | "itself"
  /** The assistant stopped its task, or the user started over. */
  | "stop"
  /** Another answer takes its place at once, so nobody hears that this one ended. */
  | "replacement"
  /** The server stops. */
  | "server";

export type Turn = {
  session: AgentSession;
  /** By name, which can mean another tool in the next turn. */
  tools: ReadonlyMap<string, ServerTool>;
  answer: ChatMessage;
  known: KnownNotes;
  listeners: Set<{
    send: (event: ChatStreamEvent) => void;
    /** It has the messages up to this one, and does not get those. */
    after: number | undefined;
  }>;
  /** How often the other messages of the chat have changed. */
  otherChanges: number;
  /** Set as soon as something stops it. It can still be done or fail before it notices. */
  endedBy: EndedBy;
  /** The user wrote something or had to approve something, so the assistant cannot stay silent. */
  mustAnswer: boolean;
  /**
   * It is a task, or tells what one found. Only then the phone hears of it: whoever just wrote a
   * message is there to see the answer.
   */
  isBackground: boolean;
  /** It already is the second try after a usage limit. */
  isRetry: boolean;
};
export type TurnChat = Pick<
  ChatRow,
  | "id"
  | "userId"
  | "title"
  | "provider"
  | "model"
  | "sessionId"
  | "isSaved"
  | "needsHandover"
  | "notesHash"
  | "parentId"
> & { parentCallId?: ChatRow["parentCallId"] };
type Lock = { semaphore: Semaphore.Semaphore; users: number };

/**
 * Each one is a program of the vendor that runs on this machine. The thread is not counted, so that
 * tasks never keep it from answering the user.
 */
const MAX_TASKS = 4;

export class Turns extends Context.Service<
  Turns,
  {
    readonly running: Map<string, Turn>;
    readonly fibers: FiberMap.FiberMap<string>;
    /** Has the chats that something is happening to, such as an answer that is about to start. */
    readonly locks: Map<string, Lock>;
    readonly places: Semaphore.Semaphore;
    /** Has something when a waiting message may have become possible to answer. */
    readonly deliveries: Queue.Queue<null>;
    readonly delivering: FiberHandle.FiberHandle;
  }
>()("@clanki/server/chats/Turns") {
  static readonly layer = Layer.effect(
    this,
    Effect.all({
      running: Effect.sync(() => new Map<string, Turn>()),
      fibers: FiberMap.make<string>(),
      locks: Effect.sync(() => new Map<string, Lock>()),
      places: Semaphore.make(MAX_TASKS),
      deliveries: Queue.sliding<null>(1),
      // Made last, so that it stops first, and starts nothing while the answers stop.
      delivering: FiberHandle.make(),
    }),
  );
}

export const chatsLayer = Turns.layer;

export type TurnServices = Turns | ToolServices;

export class NoRoomForTask extends AppError {
  readonly _tag = "NoRoomForTask";

  constructor() {
    super(
      `Not started: ${MAX_TASKS} background tasks run already, which is the most. Do not try again now. Do the work yourself if it is small. Otherwise tell the user that it waits, and start it when the report of another task arrives.`,
      "no_room_for_task",
      429,
    );
  }
}

/** Tells whether there was a place, so whether it started. */
export const takePlace = Effect.fnUntraced(function* <E, R>(
  { parentId }: Pick<ChatRow, "parentId">,
  start: Effect.Effect<void, E, R>,
) {
  if (parentId === null) {
    yield* start;
    return true;
  }
  const { places } = yield* Turns;
  if (!(yield* Semaphore.takeIfAvailable(places, 1))) {
    return false;
  }
  yield* Effect.onError(start, () => Semaphore.release(places, 1));
  return true;
}, Effect.uninterruptible);

/** The AI must decide what to do then, so its tasks never wait. */
export const requirePlace = <E, R>(
  chat: Pick<ChatRow, "parentId">,
  start: Effect.Effect<void, E, R>,
) =>
  Effect.flatMap(takePlace(chat, start), (hasStarted) =>
    hasStarted ? Effect.void : Effect.fail(new NoRoomForTask()),
  );

/** When a task ends, also the place of its browser, which would stay open for some minutes. */
export const givePlaceBack = Effect.fnUntraced(function* ({
  id,
  parentId,
}: Pick<ChatRow, "id" | "parentId">) {
  if (parentId !== null) {
    const { places } = yield* Turns;
    yield* Semaphore.release(places, 1);
    yield* Browsers.use((browsers) => browsers.close(id));
  }
});

/** One after another, for what must not change under an answer that starts or a message that is taken back. */
export const alone = Effect.fnUntraced(function* <T, E, R>(
  chatId: string,
  work: Effect.Effect<T, E, R>,
) {
  const { locks } = yield* Turns;
  return yield* Effect.acquireUseRelease(
    Effect.sync(() => {
      const lock = locks.get(chatId) ?? { semaphore: Semaphore.makeUnsafe(1), users: 0 };
      lock.users += 1;
      locks.set(chatId, lock);
      return lock;
    }),
    ({ semaphore }) => semaphore.withPermit(work),
    (lock) =>
      Effect.sync(() => {
        lock.users -= 1;
        if (lock.users === 0) {
          locks.delete(chatId);
        }
      }),
  );
});

/** Only with `alone()`, so that it also stops an answer that is about to take the place of another. */
export const stopTurn = (chatId: string) =>
  Turns.use(({ running, fibers }) => {
    const turn = running.get(chatId);
    if (turn) {
      turn.endedBy = "stop";
    }
    return FiberMap.remove(fibers, chatId);
  });

/** Also when an answer only waits for the user, or is about to start. */
export const hasRunningChats = Turns.use(({ running, locks }) =>
  Effect.sync(() => running.size > 0 || locks.size > 0),
);

/** Ends what the last run of the server left unfinished. Only for before the first answer starts. */
export const cleanUpChats = endInterruptedAnswers();

export const stopAllChats = Turns.use(({ fibers, delivering }) =>
  Effect.andThen(FiberHandle.clear(delivering), FiberMap.clear(fibers)),
);
