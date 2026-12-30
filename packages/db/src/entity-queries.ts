import { type ChildProcess, fork } from "node:child_process";
import { extname, join } from "node:path";

import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Pool from "effect/Pool";
import * as Schema from "effect/Schema";

import { AppError } from "@clanki/contracts/errors";

import { getDatabaseFile } from "./client.ts";
import { type EntityQuery, entityQueryAnswerSchema } from "./entity-query-messages.ts";
import { query } from "./service.ts";

/** Each query that runs keeps one busy, so that a slow one does not hold up the others. */
const MAX_PROCESSES = 2;
/** Starting one takes far longer than most queries. */
const IDLE_LIMIT = "1 minute";
const TIME_LIMIT = Duration.seconds(5);
/** Longer than `TIME_LIMIT`, after which there is a place again. */
const WAIT_LIMIT = "8 seconds";
const EXIT_LIMIT = "2 seconds";
const MAX_CHARACTERS = 2_000_000;

/** In the installed desktop app this is a bundle, and its build puts the program next to that. */
const program = join(import.meta.dirname, `entity-query-process${extname(import.meta.filename)}`);

class QueryFailed extends AppError {
  readonly _tag = "QueryFailed";

  constructor(message: string) {
    super(message, "query_failed", 400);
  }
}

class QueryTooSlow extends AppError {
  readonly _tag = "QueryTooSlow";

  constructor() {
    super(
      `The query took longer than ${Duration.toSeconds(TIME_LIMIT)} seconds, so it was stopped. Check how it joins its tables, or let it read less.`,
      "query_failed",
      400,
    );
  }
}

class TooManyQueries extends AppError {
  readonly _tag = "TooManyQueries";

  constructor() {
    super("Too many queries are running. Try again later.", "too_many_queries", 429);
  }
}

const startProcess = Effect.acquireRelease(
  Effect.sync(() => {
    const child = fork(program, [], {
      // Not the settings of the server, which can hold secrets. Electron is Node only with this.
      env: { ELECTRON_RUN_AS_NODE: "1" },
      // The older Node of Electron warns that its SQLite is new.
      execArgv: ["--disable-warning=ExperimentalWarning"],
      // It ends itself when its input does.
      stdio: ["pipe", "ignore", "inherit", "ipc"],
    });
    // Without a listener, an error would end the server. `ask()` notices that the process is gone.
    child.on("error", () => undefined);
    return child;
  }),
  // It only reads, so there is nothing to finish. During a query it would not notice a softer signal.
  (child) =>
    Effect.callback((resume: (gone: Effect.Effect<void>) => void) => {
      if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) {
        resume(Effect.void);
        return;
      }
      child.once("exit", () => resume(Effect.void));
      child.kill("SIGKILL");
    }).pipe(Effect.timeoutOption(EXIT_LIMIT)),
);

export class EntityQueries extends Context.Service<
  EntityQueries,
  { readonly processes: Pool.Pool<ChildProcess> }
>()("@clanki/db/EntityQueries") {
  static readonly layer = Layer.effect(
    this,
    Effect.map(
      Pool.makeWithTTL({
        acquire: startProcess,
        min: 0,
        max: MAX_PROCESSES,
        timeToLive: IDLE_LIMIT,
      }),
      (processes) => ({ processes }),
    ),
  );
}

/** For who will soon ask something, and would otherwise wait until a process has started. */
export const prepareToQuery = Effect.gen(function* () {
  const { processes } = yield* EntityQueries;
  const places = Array.from({ length: MAX_PROCESSES }, () => Pool.get(processes));
  // Not awaited, because all of them can be busy.
  yield* Effect.forkDetach(Effect.scoped(Effect.all(places, { concurrency: "unbounded" })));
});

const ask = (child: ChildProcess, message: EntityQuery) =>
  Effect.callback<unknown>((resume) => {
    const settle = (answer: Effect.Effect<unknown>) => {
      child.off("message", onMessage);
      child.off("exit", onExit);
      resume(answer);
    };
    const fail = (cause?: Error) =>
      settle(
        Effect.die(new Error("The process that reads the rows of entities is gone.", { cause })),
      );
    const onMessage = (answer: unknown) => settle(Effect.succeed(answer));
    const onExit = () => fail();
    child.once("message", onMessage);
    child.once("exit", onExit);
    child.send(message, (error) => {
      if (error) {
        fail(error);
      }
    });
  });

/** Runs one statement that may read `entities` and nothing else. */
export const queryEntities = Effect.fnUntraced(function* ({
  maxCharacters = MAX_CHARACTERS,
  ...input
}: Omit<EntityQuery, "file" | "maxCharacters" | "timeZone"> & { maxCharacters?: number }) {
  const { processes } = yield* EntityQueries;
  const file = yield* query((db) => getDatabaseFile(db.$client));
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
  const child = yield* Pool.get(processes).pipe(
    Effect.timeoutOrElse({
      duration: WAIT_LIMIT,
      orElse: () => Effect.fail(new TooManyQueries()),
    }),
  );
  const answer = yield* ask(child, { ...input, maxCharacters, file, timeZone }).pipe(
    Effect.timeoutOrElse({
      duration: TIME_LIMIT,
      orElse: () => Effect.fail(new QueryTooSlow()),
    }),
    // It can still be busy with the query, and this ends it.
    Effect.onError(() => Pool.invalidate(processes, child)),
    Effect.flatMap((message) =>
      Effect.orDie(Schema.decodeUnknownEffect(entityQueryAnswerSchema)(message)),
    ),
  );
  return "refusal" in answer ? yield* Effect.fail(new QueryFailed(answer.refusal)) : answer;
}, Effect.scoped);
