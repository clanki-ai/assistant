/* oxlint-disable curly, no-console, unicorn/no-process-exit, unicorn/no-useless-spread -- throwaway experiment, never merged */
/** Throwaway: what each question of the spike runs. */
import type { WorkerOptions } from "./worker.ts";
import { DatabaseSync } from "node:sqlite";

import { newFile, say, setEnv, sleep, start, startScript } from "./run.ts";

const MODES = ["default", "chosen"] as const;

async function crash(settings: WorkerOptions["settings"], env: Record<string, string> = {}) {
  const file = newFile();
  const first = start({
    file,
    settings,
    actions: [{ do: "demo", id: "a", options: { slowMs: 4000 } }],
  });
  await first.until("activity started", { name: "slow" });
  await sleep(1000);
  await first.kill();
  setEnv(env);
  const from = Date.now();
  const second = start({ file, settings });
  const again = await second.until("activity started", { name: "slow" });
  say(
    `→ "slow" ran again ${again ? (again.at - from) / 1000 : "never"} s after the new process was started`,
  );
  await second.until("workflow ended");
  await second.stop();
  setEnv({});
}

export const experiments: Record<string, () => Promise<void>> = {
  async "1-runs"() {
    const file = newFile();
    const worker = start({
      file,
      actions: [
        { do: "sql", query: "SELECT sqlite_version() AS sqlite" },
        { do: "demo", id: "a", options: { slowMs: 500, sleepMs: 1000, approval: true } },
        { do: "wait", ms: 3000 },
        { do: "approve", id: "a" },
      ],
    });
    await worker.until("workflow ended");
    await worker.stop();
  },
  async "2-crash"() {
    for (const mode of MODES) {
      say(`--- ${mode}`);
      await crash(mode);
    }
    say("--- default, but the environment names another PORT at the second start");
    await crash("default", { PORT: "4999" });
  },
  async "3-killer"() {
    for (const guarded of [false, true]) {
      const file = newFile();
      say(guarded ? "--- with a count of our own" : "--- as the engine does it");
      for (let run = 1; run <= 10; run += 1) {
        const worker = start({
          file,
          settings: "chosen",
          actions: run === 1 ? [{ do: "kill", id: "k", guarded }] : [],
        });
        if (await worker.until("workflow cause", {}, 8000)) {
          await worker.stop();
          break;
        }
        await worker.exited;
      }
    }
  },
  async "4-pause"() {
    for (const settings of MODES) {
      const file = newFile();
      say(`--- ${settings}: due while it runs, due after a restart, and due while it was off`);
      const first = start({
        file,
        settings,
        actions: [
          { do: "demo", id: "same-process", options: { sleepMs: 3000 } },
          { do: "demo", id: "after-restart", options: { sleepMs: 32_000 } },
          { do: "demo", id: "while-off", options: { sleepMs: 14_000 } },
          { do: "demo", id: "approval", options: { approval: true } },
        ],
      });
      await first.until("awake", { id: "same-process" });
      await first.kill();
      await sleep(5000);
      const second = start({ file, settings });
      await second.until("awake", { id: "while-off" });
      await second.until("awake", { id: "after-restart" });
      await second.kill();
      const third = start({
        file,
        settings,
        actions: [
          { do: "wait", ms: 3000 },
          { do: "approve", id: "approval" },
        ],
      });
      await third.until("workflow ended", { id: "approval" });
      await third.stop();
    }
  },
  /** A sleep of up to a minute is not a durable clock by default. */
  async "4b-short-sleep"() {
    const file = newFile();
    const options = { sleepMs: 15_000, inMemory: true };
    const first = start({
      file,
      settings: "chosen",
      actions: [{ do: "demo", id: "short", options }],
    });
    await first.until("sleeping");
    await sleep(10_000);
    await first.kill();
    const second = start({ file, settings: "chosen" });
    await second.until("awake");
    await second.stop();
  },
  async "5-twice"() {
    const file = newFile();
    const demo = { do: "demo", id: "same", options: { slowMs: 2000 } } as const;
    const first = start({ file, settings: "chosen", actions: [demo, demo] });
    await first.until("activity started", { name: "slow" });
    await first.kill();
    const second = start({
      file,
      settings: "chosen",
      actions: [
        demo,
        { do: "wait", ms: 5000 },
        demo,
        { do: "wait", ms: 3000 },
        { do: "poll", id: "same" },
      ],
    });
    await second.until("actions done");
    await second.stop();
    say("--- everything of the finished run is deleted, then it is started again");
    const third = start({
      file,
      settings: "chosen",
      actions: [
        { do: "clear run", id: "same" },
        { do: "poll", id: "same" },
        demo,
        { do: "wait", ms: 5000 },
        { do: "poll", id: "same" },
        { do: "clear run", id: "same" },
        demo,
        { do: "wait", ms: 5000 },
        { do: "poll", id: "same" },
      ],
    });
    await third.until("actions done");
    await third.stop();
  },
  /** `MessageRetention` deletes by request, so also the finished steps of a run that still waits. */
  async "5b-retention-while-paused"() {
    const file = newFile();
    const worker = start({
      file,
      settings: "chosen",
      actions: [
        { do: "demo", id: "paused", options: { approval: true } },
        { do: "wait", ms: 2000 },
        { do: "delete processed" },
        { do: "rows" },
      ],
    });
    await worker.until("actions done");
    await worker.stop();
    const second = start({
      file,
      settings: "chosen",
      actions: [
        { do: "approve", id: "paused" },
        { do: "wait", ms: 5000 },
        { do: "poll", id: "paused" },
      ],
    });
    await second.until("actions done");
    await second.stop();
  },
  async "6-stop"() {
    for (const settings of MODES) {
      for (const ends of ["at once", "after 3 s", "never"] as const) {
        const file = newFile();
        say(`--- ${settings}, the activity ends ${ends}`);
        const first = start({
          file,
          settings,
          actions: [{ do: "stubborn", id: "s", ends, ms: 40_000 }],
        });
        await first.until("activity started", { name: "stubborn" });
        await sleep(500);
        await first.stop();
        const second = start({ file, settings, actions: [{ do: "rows" }] });
        await second.until("activity started", { name: "stubborn" }, 50_000);
        await second.kill();
      }
    }
  },
  async "7-start"() {
    const file = newFile();
    const first = start({
      file,
      settings: "chosen",
      actions: [{ do: "demo", id: "a", options: { slowMs: 3000 } }],
    });
    await first.until("activity started", { name: "slow" });
    await first.kill();
    say("--- nothing but the layer is built now");
    const second = start({ file, settings: "chosen" });
    await second.until("workflow ended");
    await second.stop();
  },
  async "8-idle"() {
    for (const settings of [
      "default",
      "chosen",
      {
        ...{ runnerStorage: "memory" as const },
        sharding: { entityMessagePollInterval: "5 seconds" as const },
      },
    ] as const) {
      say(`--- ${JSON.stringify(settings)}`);
      const worker = start({
        file: newFile(),
        settings,
        actions: [
          { do: "wait", ms: 5000 },
          { do: "count", ms: 60_000 },
        ],
      });
      await worker.until("actions done");
      await worker.stop();
    }
  },
  async "9-changed-code"() {
    for (const variant of ["renamed", "wider-result", "other-result"] as const) {
      const file = newFile();
      say(`--- ${variant}`);
      const first = start({
        file,
        settings: "chosen",
        actions: [{ do: "demo", id: "p", options: { approval: true } }],
      });
      await first.until("activity ended", { name: "first" });
      await sleep(1000);
      await first.stop();
      const second = start({
        file,
        variant,
        settings: "chosen",
        actions: [
          { do: "approve", id: "p" },
          { do: "wait", ms: 4000 },
          { do: "poll", id: "p" },
        ],
      });
      await second.until("actions done");
      await second.stop();
      if (variant === "other-result") {
        say("--- and with the old code put back");
        const third = start({
          file,
          settings: "chosen",
          actions: [
            { do: "wait", ms: 3000 },
            { do: "poll", id: "p" },
          ],
        });
        await third.until("actions done");
        await third.stop();
      }
    }
  },
  /** A build in which the workflow is gone or has another name, and then the old build again. */
  async "9b-workflow-gone"() {
    const file = newFile();
    const first = start({
      file,
      settings: "chosen",
      actions: [{ do: "demo", id: "g", options: { sleepMs: 3000 } }],
    });
    await first.until("sleeping");
    await sleep(500);
    await first.stop();
    const sharding = {
      entityMessagePollInterval: "1 second",
      entityRegistrationTimeout: "5 seconds",
    } as const;
    const second = start({
      file,
      withoutDemo: true,
      settings: { runnerStorage: "memory", sharding },
      actions: [{ do: "wait", ms: 12_000 }, { do: "rows" }],
    });
    await second.until("actions done");
    await second.stop();
    const third = start({
      file,
      settings: "chosen",
      actions: [
        { do: "wait", ms: 5000 },
        { do: "poll", id: "g" },
      ],
    });
    await third.until("actions done");
    await third.stop();
  },
  /** The number of shards is part of what is stored. */
  async "9c-shards-changed"() {
    const file = newFile();
    const first = start({
      file,
      settings: "chosen",
      actions: [{ do: "demo", id: "h", options: { sleepMs: 3000 } }],
    });
    await first.until("sleeping");
    await sleep(500);
    await first.stop();
    const second = start({
      file,
      settings: {
        runnerStorage: "memory",
        sharding: { shardsPerGroup: 1, entityMessagePollInterval: "1 second" },
      },
      actions: [
        { do: "wait", ms: 10_000 },
        { do: "sql", query: "SELECT DISTINCT shard_id FROM cluster_messages" },
      ],
    });
    await second.until("actions done");
    await second.stop();
  },
  async "2b-environment"() {
    say("--- chosen, and the environment names another PORT at the second start");
    await crash("chosen", { PORT: "4999" });
    say("--- PORT is not a number");
    setEnv({ PORT: "portless" });
    const worker = start({ file: newFile(), settings: "chosen" });
    await worker.exited;
    setEnv({});
  },
  /** The engine is built by `start`, and `stop` gives up after 5 s. */
  async "7b-gated"() {
    const file = newFile();
    await startScript("gated.ts", [file, "g"]).exited;
    say("--- the next start, with a run left to continue");
    await startScript("gated.ts", [file]).exited;
  },
  async "7c-reload"() {
    await startScript("gated.ts", [newFile(), "r", "reload"]).exited;
  },
  async "9d-gone-in-the-middle"() {
    const file = newFile();
    const first = start({
      file,
      settings: "chosen",
      actions: [{ do: "demo", id: "m", options: { slowMs: 3000 } }],
    });
    await first.until("activity started", { name: "slow" });
    await sleep(300);
    await first.kill();
    const second = start({
      file,
      withoutDemo: true,
      settings: {
        runnerStorage: "memory",
        sharding: { entityMessagePollInterval: "1 second", entityRegistrationTimeout: "3 seconds" },
      },
      actions: [{ do: "wait", ms: 8000 }, { do: "rows" }],
    });
    await second.until("actions done");
    await second.stop();
    const third = start({
      file,
      settings: "chosen",
      actions: [
        { do: "wait", ms: 5000 },
        { do: "poll", id: "m" },
      ],
    });
    await third.until("actions done");
    await third.stop();
  },
  async "9e-suspend-on-failure"() {
    const file = newFile();
    const options = { file, settings: "chosen", suspendOnFailure: true } as const;
    const first = start({
      ...options,
      actions: [{ do: "demo", id: "p", options: { approval: true } }],
    });
    await first.until("activity ended", { name: "first" });
    await sleep(500);
    await first.stop();
    const second = start({
      ...options,
      variant: "other-result",
      actions: [
        { do: "approve", id: "p" },
        { do: "wait", ms: 2000 },
        { do: "poll", id: "p" },
      ],
    });
    await second.until("actions done");
    await second.stop();
    say("--- the old code again, and then `resume`");
    const third = start({
      ...options,
      actions: [
        { do: "wait", ms: 2000 },
        { do: "resume", id: "p" },
        { do: "wait", ms: 2000 },
        { do: "poll", id: "p" },
      ],
    });
    await third.until("actions done");
    await third.stop();
  },
  /** Another program holds the write lock while a run saves its steps. */
  async "10-busy"() {
    const file = newFile();
    const worker = start({
      file,
      settings: "chosen",
      actions: [
        { do: "demo", id: "b", options: { slowMs: 2000 } },
        { do: "wait", ms: 9000 },
        { do: "poll", id: "b" },
        { do: "demo", id: "after" },
        { do: "wait", ms: 2000 },
        { do: "poll", id: "after" },
        { do: "rows" },
      ],
    });
    await worker.until("activity started", { name: "slow" });
    const other = new DatabaseSync(file);
    other.exec("BEGIN IMMEDIATE");
    say("locked");
    await sleep(4000);
    other.exec("COMMIT");
    say("unlocked");
    await worker.until("actions done");
    await worker.kill();
    say("--- what another connection finds in the file");
    say(
      JSON.stringify(
        other.prepare("SELECT entity_type, tag, processed FROM cluster_messages").all(),
      ),
    );
    other.close();
  },
  /** The same lock, and then a start that is reported as saved, a crash, and a look at the file. */
  async "10b-busy-crash"() {
    for (const busyTimeout of [0, 5000]) {
      say(`--- busy timeout ${busyTimeout} ms`);
      const file = newFile();
      const worker = start({
        file,
        busyTimeout,
        settings: "chosen",
        actions: [
          { do: "wait", ms: 3000 },
          { do: "demo", id: "x", options: { approval: true } },
        ],
      });
      await worker.until("layer built");
      const other = new DatabaseSync(file);
      other.exec("BEGIN IMMEDIATE");
      await sleep(2200);
      other.exec("COMMIT");
      say("unlocked");
      await worker.until("executed", { id: "x" });
      await worker.until("activity ended", { name: "first" });
      await sleep(300);
      say(
        `→ rows that another connection sees: ${JSON.stringify(other.prepare("SELECT count(*) AS rows FROM cluster_messages").get())}`,
      );
      await worker.kill();
      other.close();
      const second = start({
        file,
        settings: "chosen",
        actions: [{ do: "wait", ms: 1500 }, { do: "rows" }, { do: "poll", id: "x" }],
      });
      await second.until("actions done");
      await second.stop();
    }
  },
  async "11-many"() {
    const file = newFile();
    const slow = start({
      file,
      settings: "chosen",
      actions: Array.from(
        { length: 30 },
        (_, index) => ({ do: "demo", id: `c${index}`, options: { slowMs: 3000 } }) as const,
      ),
    });
    await slow.until("activity ended", { name: "slow" });
    say(`→ ${slow.count("activity started", { name: "slow" })} steps ran at the same time`);
    await slow.kill();
    const many = start({
      file: newFile(),
      settings: "chosen",
      actions: [
        { do: "many", runs: 500 },
        { do: "sql", query: "PRAGMA secure_delete" },
        { do: "sql", query: "PRAGMA journal_mode" },
        { do: "sql", query: "PRAGMA synchronous" },
      ],
    });
    await many.until("actions done");
    await many.stop();
  },
};

for (const name of process.argv.slice(2)) {
  const experiment = experiments[name];
  if (!experiment)
    throw new Error(`Unknown: ${name}. Known: ${Object.keys(experiments).join(", ")}`);
  console.log(`\n=== ${name}`);
  await experiment();
}
process.exit();
