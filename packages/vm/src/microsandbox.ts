import { constants } from "node:fs";
import { access, mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { release } from "node:os";
import { join } from "node:path";

import type { ReportError } from "@clanki/contracts/errors";
import * as Effect from "effect/Effect";
import type { ExecHandle, Sandbox } from "microsandbox";

import { VmFailed, VmUnsupported } from "./errors.ts";
import type { RunningVm, VmSettings } from "./index.ts";

/**
 * What `ensureRuntime` downloads, from the release on GitHub with the version of the package. Update
 * these together: `gh release view v<version> -R superradcompany/microsandbox --json assets`.
 */
const RUNTIME_CHECKSUMS: Partial<Record<string, string>> = {
  "darwin-arm64": "1956b5435c507b37953a03042d4ef9b82a9874a7016432a893552cd927f8a37f",
  "linux-arm64": "32df073f60645ba4be28b10beac30b47b6ea2d1511d42064efc9a49cdf7ead6d",
  "linux-x64": "7a7b6914f58bc0806585b128ce99b26088b2572a42be87531ef4424281b42572",
};

/** Debian with Chromium 160, of which this is the tag `stable` on 2026-12-29. */
const IMAGE =
  "docker.io/chromedp/headless-shell@sha256:4e0b5aa7371da0f37d5aec4287254ee074753ad220a25206332a11459ae2e0b0";

const NAME = "clanki";
const CPUS = 2;
const MEMORY_MIB = 1024;
const STOP_LIMIT_MS = 3_000;

/** The version of Darwin in macOS 14, for which microsandbox is built. */
const OLDEST_DARWIN = 23;

const checkSupport = Effect.gen(function* () {
  const checksum = RUNTIME_CHECKSUMS[`${process.platform}-${process.arch}`];
  if (checksum === undefined) {
    return yield* Effect.fail(new VmUnsupported("This does not work on this kind of computer."));
  }
  if (process.platform === "darwin" && Number.parseInt(release(), 10) < OLDEST_DARWIN) {
    return yield* Effect.fail(new VmUnsupported("This needs macOS 14 or newer."));
  }
  if (process.platform === "linux") {
    yield* Effect.tryPromise({
      try: () => access("/dev/kvm", constants.R_OK | constants.W_OK),
      catch: () =>
        new VmUnsupported("This computer does not let Clanki run a virtual machine (/dev/kvm)."),
    });
  }
  return checksum;
});

const STOPPED = "The virtual machine stopped working.";

const attempt = <A>(message: string, run: (signal: AbortSignal) => Promise<A>) =>
  Effect.tryPromise({ try: run, catch: (cause) => new VmFailed(message, { cause }) });

const cleanUp = (onError: ReportError, run: () => Promise<void>) =>
  Effect.promise(() => run().catch((error: unknown) => onError(error, { source: "vm" })));

/**
 * microsandbox makes sockets in its folder, and a system allows only some 100 characters for the path
 * of one. The folder of the owner, or of a worktree, can be longer.
 */
const linkShortPath = (folder: string, onError: ReportError) =>
  Effect.map(
    Effect.acquireRelease(
      attempt("The folder of the virtual machine could not be made.", async () => {
        await mkdir(folder, { recursive: true, mode: 0o700 });
        // Only this user can open it. Not `tmpdir()`, which is long itself on a Mac.
        const parent = await mkdtemp("/tmp/clanki-vm-");
        await symlink(folder, join(parent, "vm"));
        return parent;
      }),
      (parent) => cleanUp(onError, () => rm(parent, { recursive: true })),
    ),
    (parent) => join(parent, "vm"),
  );

/**
 * It holds nothing worth saving, so it need not shut down. It also ends with this process. Unlike
 * `kill`, this waits for the last files that microsandbox writes, so `linkShortPath` can clean up.
 */
const stop = (sandbox: Sandbox) => sandbox.destroy({ force: true, timeoutMs: STOP_LIMIT_MS });

/** It can have ended by itself, which `kill` calls an error and `wait` does not. */
const end = async (program: ExecHandle) => {
  await program.kill().catch(() => program.wait());
};

export const startMicrosandbox = Effect.fn("startMicrosandbox")(function* (settings: VmSettings) {
  const { getFolder, onError } = settings;
  const folder = getFolder();
  const expectedArchiveSha256 = yield* checkSupport;
  // Only now, because an older macOS cannot load it.
  const { ensureRuntime, LocalContext, NetworkPolicy } = yield* attempt(
    "The virtual machine could not be loaded.",
    () => import("microsandbox"),
  );
  yield* attempt("The virtual machine could not be downloaded.", () =>
    ensureRuntime({ home: folder }, { expectedArchiveSha256 }),
  );
  const home = yield* linkShortPath(folder, onError);

  const sandbox = yield* Effect.acquireRelease(
    attempt("The virtual machine could not be started.", async (signal) => {
      const creation = await new LocalContext({ home }).sandboxes
        .builder(NAME)
        .image(IMAGE)
        .cpus(CPUS)
        .memory(MEMORY_MIB)
        // Not the network of the owner, nor this computer.
        .network((network) => network.policy(NetworkPolicy.fromProfiles(["public"])))
        // What a crash left behind.
        .replace()
        .createWithPullProgress();
      const created = creation.awaitSandbox();
      const cancel = () => {
        creation.cancel();
        created.then(stop).catch(() => undefined);
      };
      signal.addEventListener("abort", cancel);
      if (signal.aborted) {
        cancel();
      }
      return created;
    }),
    (started) => cleanUp(onError, () => stop(started)),
    { interruptible: true },
  );

  const run: RunningVm["run"] = Effect.fnUntraced(function* (program, args) {
    // With `env`, a program that does not exist gives an exit code. Here it would be an error.
    const running = yield* attempt(STOPPED, () => sandbox.execStream("env", [program, ...args]));
    const output = yield* attempt(STOPPED, () => running.collect()).pipe(
      Effect.onInterrupt(() => cleanUp(onError, () => end(running))),
    );
    return { exitCode: output.code, stdout: output.stdout(), stderr: output.stderr() };
  });

  const open: RunningVm["open"] = Effect.fnUntraced(function* (program, args) {
    const running = yield* Effect.acquireRelease(
      attempt(STOPPED, () =>
        sandbox.execStreamWith("env", (options) => options.args([program, ...args]).stdinPipe()),
      ),
      (started) => cleanUp(onError, () => end(started)),
    );
    const input = yield* attempt(STOPPED, () => running.takeStdin());
    return {
      write: (text) => attempt(STOPPED, async () => input?.write(text)),
      read: attempt(STOPPED, async () => {
        for (;;) {
          const event = await running.recv();
          if (event === null || event.kind === "exited") {
            return null;
          }
          if (event.kind === "stdout") {
            return event.data;
          }
        }
      }),
    };
  });

  // Its address gets ready 2 seconds after the start, and Chromium then drops what it is loading.
  yield* run("sh", ["-c", "echo 1 > /proc/sys/net/ipv6/conf/all/disable_ipv6"]);
  return { run, open };
});
