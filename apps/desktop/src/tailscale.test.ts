import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { answerTailscaleRequest, createTailscaleSwitch } from "./tailscale.ts";

vi.mock(import("./log.ts"));

/** Stands in for `tailscale`: it notes its arguments and keeps one mapping in `serve.json`. */
const FAKE = `#!/bin/sh
cd "$FAKE_STATE"
echo "$*" >> calls
if [ -f hang ]; then trap '' TERM; exec sleep 60; fi
if [ -f fail ]; then cat fail >&2; exit 1; fi
case "$*" in
  "status --json --peers=false") cat status.json ;;
  "serve status --json") cat serve.json ;;
  "serve --bg --https=443 http://127.0.0.1:"*)
    if [ -f notice ]; then cat notice; exit 0; fi
    if [ -f refuse ]; then cat refuse >&2; exit 1; fi
    cat after.json 2>/dev/null > serve.json || sed "s|TARGET|$4|" mapping.json > serve.json
    if [ -f late ]; then cat late >&2; exit 1; fi ;;
  "serve --https=443 --set-path=/ off")
    if [ -f refuse ]; then cat refuse >&2; exit 1; fi
    cat rest.json 2>/dev/null > serve.json || echo '{}' > serve.json ;;
  *) echo "unexpected: $*" >&2; exit 2 ;;
esac
`;
const HOST = "mac.example.ts.net";
const SITE = `${HOST}:443`;
const ADDRESS = `https://${HOST}`;
const PORT = 23_456;
const READY = {
  BackendState: "Running",
  Self: { DNSName: `${HOST}.`, CapMap: { https: null } },
};

/** One for all tests, because macOS takes its time for each new program. */
const programFolder = mkdtempSync(join(tmpdir(), "clanki-tailscale-program-"));
const PROGRAM = join(programFolder, "tailscale");
writeFileSync(PROGRAM, FAKE, { mode: 0o755 });

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "clanki-tailscale-"));
  write("status.json", READY);
  write("serve.json", null);
  write("mapping.json", mapping("TARGET"));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));
afterAll(() => rmSync(programFolder, { recursive: true, force: true }));

function write(name: string, content: unknown): void {
  const text = typeof content === "string" ? content : JSON.stringify(content);
  writeFileSync(join(folder, name), text);
}
const read = (name: string) =>
  existsSync(join(folder, name)) ? readFileSync(join(folder, name), "utf8") : "";
/** The commands that change something. */
const changes = () =>
  read("calls")
    .split("\n")
    .filter((call) => call.startsWith("serve --"));

function mapping(target: string, path = "/") {
  return {
    TCP: { "443": { HTTPS: true } },
    Web: { [SITE]: { Handlers: { [path]: { Proxy: target } } } },
  };
}
const toPort = (port: number) => mapping(`http://127.0.0.1:${port}`);

/** What the app has after a start. */
const start = (port = PORT, programs = [PROGRAM]) =>
  createTailscaleSwitch({
    file: join(folder, "record.json"),
    port,
    env: { ...process.env, FAKE_STATE: folder },
    programs,
  });
const open = (...options: Parameters<typeof start>) => start(...options).flip;

const ON = { isOn: true, address: ADDRESS, problem: null };
const OFF = { isOn: false, address: null, problem: null };
const NOT_PERMITTED = process.platform === "linux" ? "not-permitted" : "failed";

it("leads the address to the server, and removes that again", async () => {
  expect(await open()("on")).toStrictEqual(ON);
  expect(JSON.parse(read("serve.json"))).toStrictEqual(toPort(PORT));
  expect(await open()("check")).toStrictEqual(ON);

  expect(await open()("off")).toStrictEqual(OFF);
  expect(changes()).toStrictEqual([
    `serve --bg --https=443 http://127.0.0.1:${PORT}`,
    "serve --https=443 --set-path=/ off",
  ]);
});

it("does not start the program while the switch is off", async () => {
  expect(await open()("check")).toStrictEqual(OFF);
  expect(await open()("off")).toStrictEqual(OFF);
  expect(read("calls")).toBe("");
});

describe("while the app is closed", () => {
  it("has no mapping, and makes it again at the next start", async () => {
    const app = start();
    await app.flip("on");
    await app.release();
    expect(read("serve.json").trim()).toBe("{}");
    // Asked just before the app quit.
    expect(await app.flip("check")).toMatchObject({ isOn: true, address: null });
    expect(read("serve.json").trim()).toBe("{}");

    expect(await open(PORT + 1)("check")).toStrictEqual(ON);
    expect(JSON.parse(read("serve.json"))).toStrictEqual(toPort(PORT + 1));
  });

  it("leaves alone what the owner made, before or in the meantime", async () => {
    write("serve.json", toPort(PORT));
    const app = start();
    await app.flip("on");
    await app.release();
    expect(JSON.parse(read("serve.json"))).toStrictEqual(toPort(PORT));

    await open()("off");
    write("serve.json", null);
    const next = start();
    await next.flip("on");
    await next.release();
    write("serve.json", toPort(PORT));
    await open()("check");
    await start().release();
    expect(JSON.parse(read("serve.json"))).toStrictEqual(toPort(PORT));
  });

  it("stays on when Tailscale is stopped at the start, and recovers", async () => {
    const app = start();
    await app.flip("on");
    await app.release();
    write("fail", "Tailscale is stopped.");
    const next = start();
    expect(await next.flip("check")).toStrictEqual({
      isOn: true,
      address: null,
      problem: "stopped",
    });

    rmSync(join(folder, "fail"));
    expect(await next.flip("check")).toStrictEqual(ON);
  });
});

describe("tells what is wrong, and changes nothing", () => {
  it.each<[string, Record<string, unknown>]>([
    ["signed-out", { "status.json": { BackendState: "NeedsLogin" } }],
    ["stopped", { "status.json": { ...READY, BackendState: "Stopped" } }],
    ["https-off", { "status.json": { ...READY, Self: { ...READY.Self, CapMap: { ssh: null } } } }],
    ["https-off", { "status.json": { ...READY, Self: { DNSName: "" } } }],
    ...[
      "evil.com/x",
      "user@evil.com",
      "evil.com#.ts.net",
      String.raw`evil.com\.ts.net`,
      "evil.example.com",
      `${HOST}:8443`,
      "mac.exаmple.ts.net",
      "mac.xn--exmple-4nf.ts.net",
      "Mac.example.ts.net",
    ].map((DNSName): [string, Record<string, unknown>] => [
      "failed",
      { "status.json": { ...READY, Self: { DNSName } } },
    ]),
    ["stopped", { fail: "failed to connect to local Tailscale service; is Tailscale running?" }],
    [NOT_PERMITTED, { fail: "Access denied: serve config denied" }],
    ["failed", { "status.json": "not JSON" }],
    ["failed", { "serve.json": { Web: "in a new form" } }],
    ["port-taken", { "serve.json": toPort(3000) }],
    ["port-taken", { "serve.json": mapping(`http://127.0.0.1:${PORT}`, "/other") }],
    ["port-taken", { "serve.json": { TCP: { "443": { TCPForward: "127.0.0.1:22" } } } }],
    ["port-taken", { "serve.json": { Foreground: { a: toPort(PORT) } } }],
    ["public", { "serve.json": { ...toPort(PORT), AllowFunnel: { [SITE]: true } } }],
    [
      "public",
      {
        "serve.json": {
          Web: { [`${HOST}:8443`]: { Handlers: { "/a": { Proxy: `http://localhost:${PORT}` } } } },
          AllowFunnel: { [`${HOST}:8443`]: true },
        },
      },
    ],
    [
      "public",
      {
        "serve.json": {
          TCP: { "10000": { TCPForward: `127.0.0.1:${PORT}` } },
          AllowFunnel: { [`${HOST}:10000`]: true },
        },
      },
    ],
  ])("%s: %j", async (problem, files) => {
    for (const [name, content] of Object.entries(files)) {
      write(name, content);
    }
    expect(await open()("on")).toStrictEqual({ ...OFF, problem });
    expect(changes()).toStrictEqual([]);
  });

  it("not-installed", async () => {
    expect(await open(PORT, [join(folder, "none")])("on")).toMatchObject({
      problem: "not-installed",
    });
  });
});

it("notices that Tailscale only printed what to do first", async () => {
  write("status.json", { ...READY, Self: { DNSName: HOST } });
  write("notice", "Serve is not enabled on your tailnet.\nTo enable, visit: https://example.com");
  expect(await open()("on")).toStrictEqual({ ...OFF, problem: "https-off" });
});

describe("an address that is public", () => {
  const PUBLIC = { ...toPort(PORT), AllowFunnel: { [SITE]: true } };

  it("is given up at once when it turns out to be", async () => {
    write("after.json", PUBLIC);
    expect(await open()("on")).toStrictEqual({ ...OFF, problem: "public" });
    expect(read("serve.json").trim()).toBe("{}");
  });

  it("and also when it became public later", async () => {
    await open()("on");
    write("serve.json", PUBLIC);
    expect(await open()("check")).toStrictEqual({ ...OFF, problem: "public" });
    expect(read("serve.json").trim()).toBe("{}");
  });
});

describe("never removes", () => {
  it("a mapping that was there before", async () => {
    write("serve.json", toPort(PORT));
    expect(await open()("on")).toStrictEqual(ON);
    expect(await open()("off")).toStrictEqual(OFF);
    expect(changes()).toStrictEqual([]);
  });

  it("one that has replaced its own", async () => {
    await open()("on");
    write("serve.json", toPort(3000));
    expect(await open()("check")).toStrictEqual({
      isOn: true,
      address: null,
      problem: "port-taken",
    });
    expect(await open()("off")).toStrictEqual(OFF);
    expect(JSON.parse(read("serve.json"))).toStrictEqual(toPort(3000));
  });
});

it("does not claim a mapping that Tailscale refused to make", async () => {
  write("refuse", "Access denied: serve config denied");
  const app = start();
  expect(await app.flip("on")).toStrictEqual({ ...OFF, problem: NOT_PERMITTED });
  // By hand.
  write("serve.json", toPort(PORT));
  await app.release();
  expect(JSON.parse(read("serve.json"))).toStrictEqual(toPort(PORT));
});

it("says that its mapping is left behind, until it is gone", async () => {
  await open()("on");
  write("refuse", "Access denied: serve config denied");
  expect(await open()("off")).toStrictEqual({ ...OFF, problem: "left-behind" });
  expect(await open()("check")).toStrictEqual({ ...OFF, problem: "left-behind" });
  rmSync(join(folder, "refuse"));
  expect(await open()("check")).toStrictEqual(OFF);
  expect(read("serve.json").trim()).toBe("{}");
});

it("removes only its own path when the owner has added another", async () => {
  await open()("on");
  const other = mapping("http://127.0.0.1:3000", "/other");
  write("serve.json", {
    ...other,
    Web: {
      [SITE]: { Handlers: { ...toPort(PORT).Web[SITE].Handlers, ...other.Web[SITE].Handlers } },
    },
  });
  write("rest.json", other);
  expect(await open()("off")).toStrictEqual(OFF);
  expect(JSON.parse(read("serve.json"))).toStrictEqual(other);
});

it("ends a program that hangs and ignores being stopped", async () => {
  await open()("on");
  write("hang", "");
  const flip = createTailscaleSwitch({
    file: join(folder, "record.json"),
    port: PORT,
    env: { ...process.env, FAKE_STATE: folder },
    programs: [PROGRAM],
    timeoutMs: 100,
  }).flip;
  expect(await flip("check")).toStrictEqual({ isOn: true, address: null, problem: "failed" });
});

it("is off and leaves the mapping alone when it cannot read its record", async () => {
  await open()("on");
  write("record.json", "");
  expect(await open()("check")).toStrictEqual(OFF);
  expect(await open()("off")).toStrictEqual(OFF);
  expect(JSON.parse(read("serve.json"))).toStrictEqual(toPort(PORT));
});

it("stays off when that cannot be saved", async () => {
  const flip = open();
  await flip("on");
  // In the way of the file.
  mkdirSync(join(folder, "record.json.new"));
  expect(await flip("off")).toStrictEqual({ ...OFF, problem: "failed" });
  expect(read("serve.json").trim()).toBe("{}");
  expect(await flip("check")).toMatchObject({ isOn: false });
  expect(read("serve.json").trim()).toBe("{}");
});

it("remembers its mapping when Tailscale cannot remove it yet", async () => {
  await open()("on");
  write("fail", "Tailscale is stopped.");
  expect(await open()("off")).toStrictEqual({ ...OFF, problem: "stopped" });

  rmSync(join(folder, "fail"));
  expect(await open()("off")).toStrictEqual(OFF);
  expect(read("serve.json").trim()).toBe("{}");
});

it("knows its mapping again after it was interrupted", async () => {
  // Between making the mapping and reading it back.
  write("after.json", "not JSON");
  expect(await open()("on")).toStrictEqual({ ...OFF, problem: "failed" });
  write("serve.json", toPort(PORT));

  expect(await open()("on")).toStrictEqual(ON);
  expect(await open()("off")).toStrictEqual(OFF);
  expect(read("serve.json").trim()).toBe("{}");
});

it("knows its mapping again when making it and the check after it both failed", async () => {
  write("late", "Tailscale is stopped.");
  write("after.json", "not JSON");
  expect(await open()("on")).toStrictEqual({ ...OFF, problem: "failed" });
  write("serve.json", toPort(PORT));

  expect(await open()("off")).toStrictEqual(OFF);
  expect(read("serve.json").trim()).toBe("{}");
});

it("answers only the three questions, and nothing in them reaches the program", async () => {
  const flip = open();
  const ask = (message: unknown) => answerTailscaleRequest(message, flip);
  const request = { type: "tailscale", id: 7, action: "on" };

  expect(await ask({ ...request, action: "funnel" })).toBeNull();
  expect(await ask({ ...request, port: 22 })).toBeNull();
  expect(await ask("ready")).toBeNull();
  expect(read("calls")).toBe("");
  expect(await ask(request)).toStrictEqual({ type: "tailscale", id: 7, state: ON });
});
