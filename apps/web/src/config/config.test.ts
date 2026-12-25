import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  truncateSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vite-plus/test";

import { getLocalSecret, parseConfig, replaceLocalSecret } from "./index.ts";

describe("parseConfig", () => {
  it("runs without any settings, reachable from this machine only", () => {
    const config = parseConfig({});

    expect(config).toMatchObject({ host: "127.0.0.1", port: 3000 });
    expect(config.auth.baseUrl).toBe("http://127.0.0.1:3000");
    expect(config.auth.trustedOrigins).toStrictEqual(["http://127.0.0.1:3000"]);
  });

  it("treats blank variables as unset", () => {
    expect(parseConfig({ HOST: "", PORT: " ", PUBLIC_URL: "", CLANKI_HOME: "" })).toStrictEqual(
      parseConfig({}),
    );
  });

  it("keeps data in the Clanki home, unless DATA_DIR is set", () => {
    expect(parseConfig({}).dataDir).toBe(join(homedir(), ".clanki/data"));
    expect(parseConfig({ CLANKI_HOME: "/copy", DATA_DIR: "" }).dataDir).toBe("/copy/data");
    expect(parseConfig({ CLANKI_HOME: "/copy", DATA_DIR: "/data" }).dataDir).toBe("/data");
  });

  it("trusts a custom public origin besides the local ones", () => {
    const { auth } = parseConfig({
      PORT: "4000",
      PUBLIC_URL: "https://app.example.com/",
      TRUSTED_ORIGINS: "https://tunnel.example.com/, http://192.168.1.20:4000",
    });

    expect(auth.trustedOrigins).toStrictEqual([
      "https://app.example.com",
      "http://127.0.0.1:4000",
      "https://tunnel.example.com",
      "http://192.168.1.20:4000",
    ]);
  });

  it("trusts the address portless serves it under, also next to a custom one", () => {
    const portless = "https://my-branch.clanki.localhost";

    expect(parseConfig({ PORT: "4321", PORTLESS_URL: portless }).auth).toMatchObject({
      baseUrl: portless,
      trustedOrigins: [portless, "http://127.0.0.1:4321"],
    });
    const custom = parseConfig({
      PORTLESS_URL: portless,
      PUBLIC_URL: "https://app.example.com",
    }).auth;
    expect(custom.baseUrl).toBe("https://app.example.com");
    expect(custom.trustedOrigins).toContain(portless);
  });

  it("believes forwarded headers only from the configured proxies", () => {
    expect(parseConfig({}).trustProxy).toStrictEqual([]);
    expect(parseConfig({ TRUST_PROXY: "loopback" }).trustProxy).toBe("loopback");
    expect(parseConfig({ TRUST_PROXY: "10.0.0.1, ::1" }).trustProxy).toStrictEqual([
      "10.0.0.1",
      "::1",
    ]);
    expect(() => parseConfig({ TRUST_PROXY: "true" })).toThrow(/TRUST_PROXY/);
  });

  it.each([
    ["localhost", "http://127.0.0.1:3000"],
    ["LOCALHOST", "http://127.0.0.1:3000"],
    ["localhost.", "http://127.0.0.1:3000"],
    ["clanki.localhost", "http://127.0.0.1:3000"],
    ["0.0.0.0", "http://127.0.0.1:3000"],
    ["0", "http://127.0.0.1:3000"],
    ["::", "http://127.0.0.1:3000"],
    ["0:0:0:0:0:0:0:0", "http://127.0.0.1:3000"],
    ["::1", "http://[::1]:3000"],
    ["192.168.1.20", "http://192.168.1.20:3000"],
  ])("opens under an address that leads to HOST %s and nowhere else", (host, address) => {
    expect(parseConfig({ HOST: host }).auth.baseUrl).toBe(address);
  });

  it.each([
    "http://localhost:3000",
    "http://LOCALHOST",
    "http://localhost.:3000",
    "http://clanki.localhost:3000",
    "http://x@localhost:3000",
  ])("refuses %s, which can lead to a program on [::1]", (url) => {
    expect(() => parseConfig({ PUBLIC_URL: url })).toThrow(/127\.0\.0\.1/);
    expect(() => parseConfig({ TRUSTED_ORIGINS: url })).toThrow(/127\.0\.0\.1/);
  });

  it.each(["http://localhost.example", "http://notlocalhost", "https://my.clanki.localhost"])(
    "accepts %s",
    (url) => {
      expect(parseConfig({ PUBLIC_URL: url }).auth.baseUrl).toBe(url);
    },
  );

  it("warns about the old name of PUBLIC_URL", () => {
    expect(parseConfig({ BETTER_AUTH_URL: "http://localhost:3000" }).warnings).toStrictEqual([
      expect.stringContaining("PUBLIC_URL"),
    ]);
    expect(parseConfig({ BETTER_AUTH_URL: "" }).warnings).toStrictEqual([]);
  });

  it("names the variable that is wrong", () => {
    expect(() => parseConfig({ PORT: "abc" })).toThrow(/PORT/);
    expect(() => parseConfig({ PUBLIC_URL: "localhost" })).toThrow(/PUBLIC_URL/);
    expect(() => parseConfig({ HOST: "127.0.0.1/a" })).toThrow(/HOST/);
  });
});

describe("getLocalSecret", () => {
  const directory = mkdtempSync(join(tmpdir(), "clanki-secret-"));
  const config = parseConfig({ DATA_DIR: join(directory, "data") });
  const file = join(config.dataDir, "local-secret");
  afterEach(() => rmSync(directory, { recursive: true, force: true }));

  it("generates 32 random bytes that only the owner can read, and keeps them", () => {
    const secret = getLocalSecret(config);

    expect(Buffer.from(secret, "base64url")).toHaveLength(32);
    expect(getLocalSecret(config)).toBe(secret);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(statSync(config.dataDir).mode & 0o777).toBe(0o700);
  });

  it("can be replaced", () => {
    const secret = getLocalSecret(config);
    replaceLocalSecret(config);

    expect(getLocalSecret(config)).not.toBe(secret);
    expect(statSync(file).mode & 0o777).toBe(0o600);
  });

  it.each([0o640, 0o604])("refuses a file with mode %o", (mode) => {
    getLocalSecret(config);
    chmodSync(file, mode);

    expect(() => getLocalSecret(config)).toThrow(/Other users/);
    expect(statSync(file).mode & 0o777).toBe(mode);
  });

  it("refuses a file that was cut off", () => {
    const secret = getLocalSecret(config);
    truncateSync(file, 3);

    expect(() => getLocalSecret(config)).toThrow(/damaged/);
    expect(readFileSync(file, "utf8")).toBe(secret.slice(0, 3));
  });

  it("refuses a link to another file", () => {
    getLocalSecret(config);
    renameSync(file, `${file}-moved`);
    symlinkSync(`${file}-moved`, file);

    expect(() => getLocalSecret(config)).toThrow(/is a link/);
  });
});
