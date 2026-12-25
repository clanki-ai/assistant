import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

import { expect, it, onTestFinished } from "vite-plus/test";

import { getClankiHome, loadCheckoutHome } from "./index.ts";

it("uses one folder for each user, which CLANKI_HOME can move", () => {
  expect(getClankiHome({})).toBe(join(homedir(), ".clanki"));
  expect(getClankiHome({ CLANKI_HOME: " " })).toBe(join(homedir(), ".clanki"));
  expect(getClankiHome({ CLANKI_HOME: "/data/clanki" })).toBe("/data/clanki");
});

it("keeps tests away from the user's own data", () => {
  expect(() => getClankiHome({ VITEST: "true" })).toThrow("CLANKI_HOME");
});

it("takes the home of a checkout from its .env, unless the variable is set", () => {
  const checkout = mkdtempSync(join(tmpdir(), "clanki-home-"));
  onTestFinished(() => rmSync(checkout, { recursive: true, force: true }));
  const file = join(checkout, ".env");
  const load = (env: Record<string, string>) => {
    loadCheckoutHome(env, file);
    return env;
  };

  expect(load({})).toStrictEqual({});
  writeFileSync(file, "PORT=4000\nCLANKI_HOME=.data/home\n");
  expect(load({ CLANKI_HOME: "" })).toStrictEqual({ CLANKI_HOME: join(checkout, ".data/home") });
  expect(load({ CLANKI_HOME: "/data/clanki" })).toStrictEqual({ CLANKI_HOME: "/data/clanki" });
});
