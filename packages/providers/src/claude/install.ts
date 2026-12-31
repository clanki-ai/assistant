import { spawn } from "node:child_process";
import { text } from "node:stream/consumers";

import * as Effect from "effect/Effect";

import { ProviderFailed, ProviderUnavailable } from "../errors.ts";
import { endProcessGroup, processEnd } from "./process.ts";
import { createClaudeEnvironment } from "./program.ts";

/** Whole before it runs, because half a script would also run. `curl` follows the proxy of the user. */
const INSTALL = `script="$(curl -fsSL https://claude.ai/install.sh)" && exec bash -c "$script"`;

/** In the words of `curl`, macOS, Linux and the installer itself. */
const KNOWN_PROBLEMS = [
  {
    pattern: /no space left|ENOSPC|disk quota|failure writing output/i,
    message: "The disk of the computer that runs Clanki is full. Make some space first.",
  },
  {
    pattern: /ran out of memory/i,
    message:
      "The computer that runs Clanki does not have enough free memory. Close other programs first.",
  },
  {
    pattern: /curl: \((22|56)\).* 403|not available in your region/i,
    message:
      "Anthropic refused the download. Claude may not be available in the country of the computer that runs Clanki.",
  },
  {
    pattern: /curl: \(\d+\)/,
    message:
      "Claude Code could not be downloaded. Check that the computer that runs Clanki is online.",
  },
];

/** Never holds what the installer said, which can have the folders of the user in it. */
function describeProblem(output: string, exitCode: number | null) {
  const known = KNOWN_PROBLEMS.find(({ pattern }) => pattern.test(output));
  return known
    ? new ProviderUnavailable(known.message)
    : new ProviderFailed("The installer of Claude Code did not finish.", {
        cause: new Error(`The installer of Claude Code ended with code ${exitCode}`),
      });
}

/** The installer of Anthropic, which puts the newest version in the home folder of the user. */
export const runInstaller = Effect.gen(function* () {
  const child = yield* Effect.acquireRelease(
    Effect.sync(() => {
      const started = spawn("bash", ["-c", `{ ${INSTALL}; } 2>&1`], {
        env: createClaudeEnvironment({}),
        stdio: ["ignore", "pipe", "ignore"],
        // A group of its own, to also end the programs that it starts.
        detached: true,
      });
      started.on("error", () => {});
      return started;
    }),
    endProcessGroup,
  );
  const output = yield* Effect.promise(() => text(child.stdout));
  yield* processEnd(child);
  if (child.exitCode !== 0) {
    return yield* Effect.fail(describeProblem(output, child.exitCode));
  }
}).pipe(Effect.scoped);
