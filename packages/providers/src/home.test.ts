import { homedir } from "node:os";
import { join } from "node:path";

import { expect, it } from "vite-plus/test";

import { getClankiHome } from "./home.ts";

it("uses one folder for each user, which CLANKI_HOME can move", () => {
  expect(getClankiHome({})).toBe(join(homedir(), ".clanki"));
  expect(getClankiHome({ CLANKI_HOME: "/data/clanki" })).toBe("/data/clanki");
});

it("keeps tests away from the user's own sign-ins", () => {
  expect(() => getClankiHome({ VITEST: "true" })).toThrow("CLANKI_HOME");
});
