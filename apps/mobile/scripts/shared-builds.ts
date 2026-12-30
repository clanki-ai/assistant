import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  closeSync,
  constants,
  cpSync,
  mkdirSync,
  openSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  utimesSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** Of this Mac, for all worktrees. */
export const SHARED_BUILDS = join(homedir(), "Library/Caches/clanki-simulator-builds");
const KEPT_BUILDS = 5;
/** What `lockf` answers when another process has the lock. */
const LOCKED = 75;

type SharedBuild = {
  /** The folder that all worktrees share. */
  shared: string;
  /** Where the caller wants the app. */
  app: string;
  readFingerprint: () => Promise<string>;
  /** Puts a new app at `app`. */
  build: (lock: number) => void;
};

/** Clones the files, which on a Mac takes no time and no space. */
function copyApp(from: string, to: string) {
  rmSync(to, { recursive: true, force: true });
  cpSync(from, to, { recursive: true, verbatimSymlinks: true, mode: constants.COPYFILE_FICLONE });
}

async function lockf(lock: number, ...options: string[]) {
  const child = spawn("/usr/bin/lockf", [...options, "3"], {
    stdio: ["ignore", "inherit", "inherit", lock],
  });
  await once(child, "exit");
  return child.exitCode;
}

/**
 * Runs one native build at a time on this Mac. The system drops the lock once every process that has
 * it open is gone, so a killed build cannot keep it. `run` passes it to Xcode, which can outlive us.
 */
export async function withBuildLock(shared: string, run: (lock: number) => Promise<void> | void) {
  mkdirSync(shared, { recursive: true });
  const lock = openSync(join(shared, "lock"), "a");
  try {
    let status = await lockf(lock, "-s", "-t", "0");
    if (status === LOCKED) {
      process.stdout.write("Waiting for another native build on this Mac.\n");
      status = await lockf(lock);
    }
    if (status !== 0) {
      throw new Error("Could not lock the native builds of this Mac.");
    }
    await run(lock);
  } finally {
    closeSync(lock);
  }
}

/** Only for who has the lock. The app gets its name last, so nobody finds half of it. */
function share(shared: string, app: string, fingerprint: string) {
  const partial = join(shared, "partial");
  copyApp(app, partial);
  renameSync(partial, join(shared, `${fingerprint}.app`));

  const builds = readdirSync(shared)
    .filter((name) => name.endsWith(".app"))
    .map((name) => ({ path: join(shared, name), usedAt: statSync(join(shared, name)).mtimeMs }))
    .toSorted((a, b) => b.usedAt - a.usedAt);
  for (const { path } of builds.slice(KEPT_BUILDS)) {
    rmSync(path, { recursive: true, force: true });
  }
}

/** Copies the app that a worktree built from the same native code, or builds and shares it. */
export async function provideBuild({ shared, app, readFingerprint, build }: SharedBuild) {
  const reuse = (fingerprint: string) => {
    const found = join(shared, `${fingerprint}.app`);
    if (!statSync(found, { throwIfNoEntry: false })) {
      return false;
    }
    // Marks it as used, so that no other worktree deletes it as an old one during the copy.
    utimesSync(found, new Date(), new Date());
    copyApp(found, app);
    process.stdout.write(
      "The native code is the same as in an earlier build, so this reuses it.\n",
    );
    return true;
  };

  if (reuse(await readFingerprint())) {
    return;
  }
  await withBuildLock(shared, async (lock) => {
    const fingerprint = await readFingerprint();
    if (reuse(fingerprint)) {
      return;
    }
    build(lock);
    if ((await readFingerprint()) === fingerprint) {
      share(shared, app, fingerprint);
    } else {
      process.stdout.write(
        "The native code changed during the build, so this does not share it.\n",
      );
    }
  });
}
