import { mkdtempSync, rmSync, statSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vite-plus/test";

import { parseConfig, resolveAuthSecret } from "./index.ts";

describe("parseConfig", () => {
  it("runs without any settings, reachable from this machine only", () => {
    const config = parseConfig({});

    expect(config).toMatchObject({ host: "127.0.0.1", port: 3000, google: null });
    expect(config.auth.baseUrl).toBe("http://localhost:3000");
    expect(config.auth.trustedOrigins).toEqual(["http://localhost:3000", "http://127.0.0.1:3000"]);
  });

  it("treats blank variables as unset", () => {
    expect(parseConfig({ HOST: "", PORT: " ", BETTER_AUTH_URL: "", CLANKI_HOME: "" })).toEqual(
      parseConfig({}),
    );
  });

  it("keeps data in the Clanki home, unless DATA_DIR is set", () => {
    expect(parseConfig({}).dataDir).toBe(join(homedir(), ".clanki/data"));
    expect(parseConfig({ CLANKI_HOME: "/copy", DATA_DIR: "" }).dataDir).toBe("/copy/data");
    expect(parseConfig({ CLANKI_HOME: "/copy", DATA_DIR: "/data" }).dataDir).toBe("/data");
  });

  it("offers Google only with both credentials", () => {
    expect(parseConfig({ GOOGLE_CLIENT_ID: "id" }).google).toBeNull();
    expect(parseConfig({ GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "s" }).google).toEqual({
      clientId: "id",
      clientSecret: "s",
    });
  });

  it("trusts a custom public origin besides the local ones", () => {
    const { auth } = parseConfig({
      PORT: "4000",
      BETTER_AUTH_URL: "https://app.example.com/",
      TRUSTED_ORIGINS: "https://tunnel.example.com/, http://192.168.1.20:4000",
    });

    expect(auth.trustedOrigins).toEqual([
      "https://app.example.com",
      "http://localhost:4000",
      "http://127.0.0.1:4000",
      "https://tunnel.example.com",
      "http://192.168.1.20:4000",
    ]);
  });

  it("trusts the address portless serves it under, also next to a custom one", () => {
    const portless = "https://my-branch.clanki.localhost";

    expect(parseConfig({ PORT: "4321", PORTLESS_URL: portless }).auth).toMatchObject({
      baseUrl: portless,
      trustedOrigins: [portless, "http://localhost:4321", "http://127.0.0.1:4321"],
    });
    const custom = parseConfig({
      PORTLESS_URL: portless,
      BETTER_AUTH_URL: "https://app.example.com",
    }).auth;
    expect(custom.baseUrl).toBe("https://app.example.com");
    expect(custom.trustedOrigins).toContain(portless);
  });

  it("believes forwarded headers only from the configured proxies", () => {
    expect(parseConfig({}).trustProxy).toEqual([]);
    expect(parseConfig({ TRUST_PROXY: "loopback" }).trustProxy).toBe("loopback");
    expect(parseConfig({ TRUST_PROXY: "10.0.0.1, ::1" }).trustProxy).toEqual(["10.0.0.1", "::1"]);
    expect(() => parseConfig({ TRUST_PROXY: "true" })).toThrow(/TRUST_PROXY/);
  });

  it("names the variable that is wrong", () => {
    expect(() => parseConfig({ PORT: "abc" })).toThrow(/PORT/);
    expect(() => parseConfig({ BETTER_AUTH_URL: "localhost" })).toThrow(/BETTER_AUTH_URL/);
  });
});

describe("resolveAuthSecret", () => {
  const directory = mkdtempSync(join(tmpdir(), "ontology-secret-"));
  afterEach(() => rmSync(directory, { recursive: true, force: true }));

  it("generates a private secret once and keeps using it", () => {
    const config = parseConfig({ DATA_DIR: join(directory, "data") });
    const secret = resolveAuthSecret(config);

    expect(secret.length).toBeGreaterThanOrEqual(32);
    expect(resolveAuthSecret(config)).toBe(secret);
    expect(statSync(join(config.dataDir, "auth-secret")).mode & 0o077).toBe(0);
  });
});
