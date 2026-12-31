/** Has Tailscale lead the name of this computer to the server, for the phones of the owner. */
import { execFile } from "node:child_process";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

import * as Schema from "effect/Schema";

import type { TailscaleProblem, TailscaleState } from "@clanki/contracts/api/tailscale";
import { log } from "@clanki/contracts/log";
import { recordOf } from "@clanki/contracts/schema";

/** Not looked up in `PATH`, which other programs can change. */
const TAILSCALE_PROGRAMS: readonly string[] =
  {
    darwin: [
      "/Applications/Tailscale.app/Contents/MacOS/Tailscale",
      "/usr/local/bin/tailscale",
      "/opt/homebrew/bin/tailscale",
    ],
    linux: ["/usr/bin/tailscale", "/usr/local/bin/tailscale", "/snap/bin/tailscale"],
    win32: [String.raw`C:\Program Files\Tailscale\tailscale.exe`],
  }[process.platform as string] ?? [];

const TIMEOUT_MS = 10_000;
const RELEASE_TIMEOUT_MS = 3_000;
const HTTPS_PORT = 443;

const optional = <S extends Schema.Constraint>(schema: S) =>
  Schema.optionalKey(Schema.NullOr(schema));

const readStatus = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      BackendState: Schema.optionalKey(Schema.String),
      Self: optional(
        Schema.Struct({
          DNSName: Schema.optionalKey(Schema.String),
          /** Has `https` when the tailnet gives out certificates. Older versions leave it out. */
          CapMap: optional(recordOf(Schema.Unknown)),
        }),
      ),
    }),
  ),
);

/** Becomes a trusted address, so without `xn--`, which stands for letters that can look like others. */
const readHost = Schema.decodeUnknownSync(
  Schema.String.check(
    Schema.isMaxLength(253),
    Schema.isPattern(/^(?:(?!xn--)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.){2,}ts\.net$/),
  ),
);

const serveConfigFields = {
  TCP: optional(
    recordOf(
      Schema.Struct({
        HTTPS: Schema.optionalKey(Schema.Boolean),
        TCPForward: Schema.optionalKey(Schema.String),
      }),
    ),
  ),
  Web: optional(
    recordOf(
      Schema.Struct({
        Handlers: optional(recordOf(Schema.Struct({ Proxy: Schema.optionalKey(Schema.String) }))),
      }),
    ),
  ),
  AllowFunnel: optional(recordOf(Schema.Boolean)),
};
const serveConfigSchema = Schema.Struct(serveConfigFields);
type ServeConfig = typeof serveConfigSchema.Type;
const readServeStatus = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.NullOr(
      Schema.Struct({ ...serveConfigFields, Foreground: optional(recordOf(serveConfigSchema)) }),
    ),
  ),
);

/** The port in the mapping that Clanki has made. It touches no other mapping. */
const readRecord = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Struct({ claimed: Schema.NullOr(Schema.Int) })),
);

type Mapping = {
  isPublic: boolean;
  isShared: boolean;
  root: "nobody" | "other" | number;
};

class Problem extends Error {
  readonly reason: TailscaleProblem;

  constructor(reason: TailscaleProblem) {
    super(`Tailscale: ${reason}`);
    this.reason = reason;
  }
}
const getReason = (error: unknown) => (error instanceof Problem ? error.reason : "failed");

/** Never log what the program prints, because it can contain keys. */
const FAILURES: Array<[pattern: RegExp, reason: TailscaleProblem]> = [
  [/logged out|not logged in|needs? login/i, "signed-out"],
  [
    /access denied|permission denied|not permitted|must be root/i,
    // Only there can the owner allow it.
    process.platform === "linux" ? "not-permitted" : "failed",
  ],
  [/not enabled on your tailnet|enable https/i, "https-off"],
  [/failed to connect|not running|is stopped|cannot find the file/i, "stopped"],
];

function toProblem(output: string): Problem {
  return new Problem(FAILURES.find(([pattern]) => pattern.test(output))?.[1] ?? "failed");
}

/** Every way to write a port of this computer that Tailscale accepts. */
const LOCAL_TARGET = /^(?:[a-z+]+:\/\/)?(?:127(?:\.\d+){3}|localhost|\[::1\]):(\d+)(?:\/|$)/i;

function isFunnelTo(port: number, configs: ServeConfig[]): boolean {
  const publicSites = configs.flatMap((config) =>
    Object.entries(config.AllowFunnel ?? {}).flatMap(([site, isAllowed]) =>
      isAllowed ? [site] : [],
    ),
  );
  return publicSites.some((site) =>
    configs.some((config) =>
      [
        ...Object.values(config.Web?.[site]?.Handlers ?? {}).map(({ Proxy: target }) => target),
        config.TCP?.[/\d+$/.exec(site)?.[0] ?? ""]?.TCPForward,
      ].some((target) => Number(LOCAL_TARGET.exec(target ?? "")?.[1]) === port),
    ),
  );
}

function readMapping(text: string, host: string, port: number): Mapping {
  // Fails on anything unexpected, because an address that only seems free could be overwritten.
  const status = readServeStatus(text) ?? {};
  const site = `${host}:${HTTPS_PORT}`;
  // From `tailscale serve` in a terminal that still runs.
  const temporary = Object.values(status.Foreground ?? {});
  const configs = [status, ...temporary];

  const isOtherKind = configs.some((config) => {
    const listener = config.TCP?.[HTTPS_PORT];
    return listener !== undefined && listener.HTTPS !== true;
  });
  const { "/": root, ...others } = status.Web?.[site]?.Handlers ?? {};
  const target = /^http:\/\/127\.0\.0\.1:(\d+)$/.exec(root?.Proxy ?? "")?.[1];
  return {
    isPublic:
      configs.some((config) => config.AllowFunnel?.[site] === true) || isFunnelTo(port, configs),
    // Another path would share the address, and with it the session, with another program.
    isShared:
      isOtherKind ||
      Object.keys(others).length > 0 ||
      temporary.some((config) => config.Web?.[site] !== undefined),
    root: root ? (target ? Number(target) : "other") : "nobody",
  };
}

type Options = {
  settings: { isOn: () => Promise<boolean>; turn: (isOn: boolean) => Promise<void> };
  file: string;
  port: number;
  programs?: readonly string[];
  timeoutMs?: number;
};

export type TailscaleAction = "check" | "on" | "off";

/** Never uses Funnel and stops when the address is public, so that only the owner's network can open it. */
export function createTailscaleSwitch({
  settings,
  file,
  port,
  programs = TAILSCALE_PROGRAMS,
  timeoutMs = TIMEOUT_MS,
}: Options) {
  /** Also when that could not be saved. */
  let isTurnedOff = false;

  const isOn = async () => !isTurnedOff && (await settings.isOn());

  function readClaim(): number | null {
    try {
      return readRecord(readFileSync(file, "utf8")).claimed;
    } catch {
      return null;
    }
  }
  const saveClaim = (claimed: number | null) => {
    // At once, so that a crash cannot leave half a file.
    writeFileSync(`${file}.new`, JSON.stringify({ claimed }), { mode: 0o600 });
    renameSync(`${file}.new`, file);
  };

  /** Without a shell, and with nothing in `args` but fixed words and our own port. */
  function run(...args: string[]): Promise<string> {
    const program = programs.find((path) => existsSync(path));
    if (program === undefined) {
      return Promise.reject(new Problem("not-installed"));
    }
    const options = {
      timeout: timeoutMs,
      // It could ignore any other signal.
      killSignal: "SIGKILL" as const,
      windowsHide: true,
      // The program of the Mac app otherwise opens its window.
      env: { ...process.env, TAILSCALE_BE_CLI: "1" },
    };
    return new Promise((resolve, reject) => {
      execFile(program, args, options, (error, stdout, stderr) => {
        if (error) {
          reject(toProblem(`${stderr}\n${stdout}`));
        } else {
          resolve(stdout);
        }
      });
    });
  }

  async function findSelf(): Promise<{ host: string; hasCertificates: boolean }> {
    const { BackendState: state, Self: self } = readStatus(
      await run("status", "--json", "--peers=false"),
    );
    if (state === "NeedsLogin" || state === "NeedsMachineAuth") {
      throw new Problem("signed-out");
    }
    if (state !== undefined && state !== "Running") {
      throw new Problem("stopped");
    }
    const name = self?.DNSName?.replace(/\.$/, "") ?? "";
    if (name === "") {
      throw new Problem("https-off");
    }
    return {
      host: readHost(name),
      hasCertificates: !self?.CapMap || "https" in self.CapMap,
    };
  }

  const findMapping = async (host: string) =>
    readMapping(await run("serve", "status", "--json"), host, port);

  /** Keeps the claim while it cannot tell whether the mapping is there. */
  async function makeMapping(host: string): Promise<void> {
    const target = `http://127.0.0.1:${port}`;
    // It also ends well when it only printed what to do first.
    const failure = await run("serve", "--bg", `--https=${HTTPS_PORT}`, target).then(
      toProblem,
      (error: unknown) => error,
    );
    const { isPublic, root } = await findMapping(host);
    if (root !== port) {
      saveClaim(null);
      throw failure;
    }
    if (isPublic) {
      throw new Problem("public");
    }
  }

  async function turnOn(): Promise<string> {
    const { host, hasCertificates } = await findSelf();
    if (!hasCertificates) {
      throw new Problem("https-off");
    }
    const { isPublic, isShared, root } = await findMapping(host);
    if (isPublic) {
      throw new Problem("public");
    }
    if (root !== readClaim()) {
      saveClaim(null);
    }
    if (isShared || (root !== "nobody" && root !== port)) {
      throw new Problem("port-taken");
    }

    if (root === "nobody") {
      // First, so that it is known to be ours when this is interrupted.
      saveClaim(port);
      await makeMapping(host);
    }
    await settings.turn(true);
    isTurnedOff = false;
    return `https://${host}`;
  }

  async function removeOurs(): Promise<void> {
    const claimed = readClaim();
    if (claimed === null) {
      return;
    }
    const { host } = await findSelf();
    const isThere = async () => {
      const { root } = await findMapping(host);
      return root === claimed || root === port;
    };
    if (await isThere()) {
      // What is there afterwards counts, not how this ended.
      await run("serve", `--https=${HTTPS_PORT}`, "--set-path=/", "off").catch(() => {});
      if (await isThere()) {
        throw new Problem("left-behind");
      }
    }
    saveClaim(null);
  }

  async function turnOff(): Promise<void> {
    isTurnedOff = true;
    try {
      await removeOurs();
    } finally {
      if (await settings.isOn()) {
        await settings.turn(false);
      }
    }
  }

  let isReleased = false;

  async function answer(action: TailscaleAction): Promise<TailscaleState> {
    const wasOn = await isOn();
    if (isReleased && action !== "off") {
      return { isOn: wasOn, address: null, problem: null };
    }
    try {
      // A check also tries again to remove what is still there.
      if (action === "off" || (action === "check" && !wasOn)) {
        await turnOff();
        return { isOn: false, address: null, problem: null };
      }
      return { isOn: true, address: await turnOn(), problem: null };
    } catch (error) {
      const problem = getReason(error);
      log.warn(`Tailscale: ${problem}`);
      if (problem === "public") {
        await turnOff().catch(() => {});
      }
      return { isOn: await isOn(), address: null, problem };
    }
  }

  let last: Promise<unknown> = Promise.resolve();
  /** One after the other, because each reads what the one before has changed. */
  function enqueue<T>(work: () => Promise<T>): Promise<T> {
    const next = last.then(work);
    last = next.catch(() => {});
    return next;
  }

  return {
    flip: (action: TailscaleAction) => enqueue(() => answer(action)),
    /** Call it before the server's port is free: the next program on it would get the requests of the phone. */
    release: async (): Promise<void> => {
      isReleased = true;
      const timeout = sleep(RELEASE_TIMEOUT_MS, undefined, { ref: false });
      const removed = enqueue(removeOurs).catch((error: unknown) => {
        log.warn(`Tailscale: ${getReason(error)}`);
      });
      await Promise.race([removed, timeout]);
    },
  };
}
