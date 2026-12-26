import { execFile } from "node:child_process";
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

import {
  tailscaleRequestSchema,
  type TailscaleProblem,
  type TailscaleReply,
  type TailscaleRequest,
  type TailscaleState,
} from "@clanki/contracts/api/tailscale";
import { parseOrNull } from "@clanki/contracts/parse";
import { z } from "zod";

import { log } from "./log.ts";

/** Where Tailscale installs its program. Not looked up in `PATH`, which other programs can change. */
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
/** How long quitting waits. */
const RELEASE_TIMEOUT_MS = 3_000;
const MAX_OUTPUT_BYTES = 1_000_000;
/** The one port that needs no number in the address. */
const HTTPS_PORT = 443;

const statusSchema = z.object({
  BackendState: z.string().optional(),
  Self: z
    .object({
      DNSName: z.string().optional(),
      /** Has `https` when the tailnet gives out certificates. Older versions leave it out. */
      CapMap: z.record(z.string(), z.unknown()).nullish(),
    })
    .nullish(),
});

/**
 * The name of a computer in a tailnet, `<computer>.<tailnet>.ts.net`, which becomes a trusted address.
 * Without `xn--`, which stands for letters that can look like others.
 */
const hostSchema = z
  .string()
  .max(253)
  .regex(/^(?:(?!xn--)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.){2,}ts\.net$/);

const serveConfigSchema = z.object({
  TCP: z
    .record(
      z.string(),
      z.object({ HTTPS: z.boolean().optional(), TCPForward: z.string().optional() }),
    )
    .nullish(),
  Web: z
    .record(
      z.string(),
      z.object({
        Handlers: z.record(z.string(), z.object({ Proxy: z.string().optional() })).nullish(),
      }),
    )
    .nullish(),
  /** What the whole internet can reach. */
  AllowFunnel: z.record(z.string(), z.boolean()).nullish(),
});
const serveStatusSchema = serveConfigSchema
  .extend({ Foreground: z.record(z.string(), serveConfigSchema).nullish() })
  .nullable();
type ServeConfig = z.infer<typeof serveConfigSchema>;

const recordSchema = z.object({
  isOn: z.boolean(),
  /**
   * The port in the mapping that this app has made, until that is confirmed to be gone. It touches no
   * other mapping.
   */
  claimed: z.number().int().nullable(),
});
type SwitchRecord = z.infer<typeof recordSchema>;
const NOTHING: SwitchRecord = { isOn: false, claimed: null };

type Mapping = {
  /** The internet reaches the address, or the server in another way. */
  isPublic: boolean;
  /** Something else answers at the address too, such as at another path. */
  isShared: boolean;
  /** Where the address itself leads: nowhere, to this port of this computer, or elsewhere. */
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

/** What the program prints when it fails. Never logged, because it can contain keys. */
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

/** Whether the internet reaches this port of this computer through any address. */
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
  const status = serveStatusSchema.parse(JSON.parse(text)) ?? {};
  const site = `${host}:${HTTPS_PORT}`;
  // Those of `tailscale serve` in a terminal, for as long as that runs.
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
  /** Remembers what this app has set up. */
  file: string;
  /** Of the server of this app. */
  port: number;
  /** The variables that the program gets. */
  env: NodeJS.ProcessEnv;
  /** Where to look for the program. Tests have their own. */
  programs?: readonly string[];
  timeoutMs?: number;
};

/**
 * Leads the HTTPS address that this computer has in its Tailscale network to the server. Only
 * devices in that network can open it: this never uses Funnel, and stops when the address is public.
 */
export function createTailscaleSwitch({
  file,
  port,
  env,
  programs = TAILSCALE_PROGRAMS,
  timeoutMs = TIMEOUT_MS,
}: Options) {
  /** Also when that could not be saved. */
  let isTurnedOff = false;

  function readRecord(): SwitchRecord {
    try {
      const record = recordSchema.parse(JSON.parse(readFileSync(file, "utf8")));
      return { ...record, isOn: record.isOn && !isTurnedOff };
    } catch {
      return NOTHING;
    }
  }
  /** At once, so that a crash or a full disk cannot leave half a file. */
  function save(changes: Partial<SwitchRecord>): void {
    writeFileSync(`${file}.new`, JSON.stringify({ ...readRecord(), ...changes }));
    renameSync(`${file}.new`, file);
  }

  /** Without a shell, and with nothing in `args` but fixed words and our own port. */
  function run(...args: string[]): Promise<string> {
    const program = programs.find((path) => existsSync(path));
    if (program === undefined) {
      return Promise.reject(new Problem("not-installed"));
    }
    const options = {
      timeout: timeoutMs,
      // It could ignore any other signal, and everything after it would wait.
      killSignal: "SIGKILL" as const,
      maxBuffer: MAX_OUTPUT_BYTES,
      windowsHide: true,
      // The program of the Mac app otherwise opens its window.
      env: { ...env, TAILSCALE_BE_CLI: "1" },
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
    const { BackendState: state, Self: self } = statusSchema.parse(
      JSON.parse(await run("status", "--json", "--peers=false")),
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
      host: hostSchema.parse(name),
      hasCertificates: !self?.CapMap || "https" in self.CapMap,
    };
  }

  const findMapping = async (host: string) =>
    readMapping(await run("serve", "status", "--json"), host, port);

  /** Makes the mapping, and claims it only when it is there or that cannot be told. */
  async function makeMapping(host: string): Promise<void> {
    let output = "";
    let refusal: Problem | undefined;
    try {
      output = await run("serve", "--bg", `--https=${HTTPS_PORT}`, `http://127.0.0.1:${port}`);
    } catch (error) {
      refusal = error instanceof Problem ? error : new Problem("failed");
    }

    let mapping: Mapping;
    try {
      // It also ends well when it only printed what to do first.
      mapping = await findMapping(host);
    } catch (error) {
      if (refusal) {
        save({ claimed: null });
      }
      throw refusal ?? error;
    }
    if (mapping.root !== port) {
      if (mapping.root !== readRecord().claimed) {
        save({ claimed: null });
      }
      throw refusal ?? toProblem(output);
    }
    save({ claimed: port });
    if (mapping.isPublic) {
      throw new Problem("public");
    }
  }

  /** Makes the mapping, or moves ours to the port that the server has now. */
  async function turnOn(): Promise<string> {
    const { host, hasCertificates } = await findSelf();
    if (!hasCertificates) {
      throw new Problem("https-off");
    }
    const { isPublic, isShared, root } = await findMapping(host);
    if (isPublic) {
      throw new Problem("public");
    }
    const { claimed } = readRecord();
    // Also when the move to this port was interrupted.
    const isOurs = claimed !== null && (root === claimed || root === port);
    if (claimed !== null && !isOurs) {
      save({ claimed: null });
    }
    if (isShared || (root !== "nobody" && root !== port && !isOurs)) {
      throw new Problem("port-taken");
    }

    if (root === "nobody") {
      // First, so that it is known to be ours when this is interrupted.
      save({ claimed: port });
    }
    if (root !== port) {
      await makeMapping(host);
    } else if (isOurs) {
      save({ claimed: port });
    }
    save({ isOn: true });
    isTurnedOff = false;
    return `https://${host}`;
  }

  /** Removes what this app has made. Fails while that is not confirmed to be gone. */
  async function removeOurs(): Promise<void> {
    const { claimed } = readRecord();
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
    save({ claimed: null });
  }

  async function turnOff(): Promise<void> {
    isTurnedOff = true;
    try {
      await removeOurs();
    } finally {
      save({ isOn: false });
    }
    rmSync(file, { force: true });
  }

  /** Only turning it off still works from then on. */
  let isReleased = false;

  async function answer(action: TailscaleRequest["action"]): Promise<TailscaleState> {
    const off = { isOn: false, address: null };
    const { isOn: wasOn, claimed } = readRecord();
    if (isReleased && action !== "off") {
      return { isOn: wasOn, address: null, problem: null };
    }
    if (action === "check" && !wasOn && claimed === null) {
      return { ...off, problem: null };
    }

    if (action === "off" || (!wasOn && action === "check")) {
      try {
        // A check also tries again to remove what is still there.
        await turnOff();
        return { ...off, problem: null };
      } catch (error) {
        const problem = getReason(error);
        log.warn(`Tailscale: ${problem}`);
        return { ...off, problem };
      }
    }
    try {
      return { isOn: true, address: await turnOn(), problem: null };
    } catch (error) {
      const problem = getReason(error);
      log.warn(`Tailscale: ${problem}`);
      if (problem === "public") {
        await turnOff().catch(() => {});
        return { ...off, problem };
      }
      return { isOn: wasOn, address: null, problem };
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
    flip: (action: TailscaleRequest["action"]) => enqueue(() => answer(action)),
    /**
     * Call it before the port of the server becomes free, because the next program on that port would
     * get the requests of the phone. The switch stays on for the next start. Does not wait for long.
     */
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

/** Answers a message of the server, if it is about this. */
export async function answerTailscaleRequest(
  message: unknown,
  flip: ReturnType<typeof createTailscaleSwitch>["flip"],
): Promise<TailscaleReply | null> {
  const request = parseOrNull(tailscaleRequestSchema, message);
  return request ? { type: "tailscale", id: request.id, state: await flip(request.action) } : null;
}
