import { homedir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vite-plus/test";

import { parseEnvironment } from "./environment.ts";

const userHome = join(homedir(), ".clanki");

describe("parseEnvironment", () => {
  it("uses the user's own data only in the installed app", () => {
    expect(parseEnvironment({}, true)).toMatchObject({ home: userHome, profile: null });
    expect(parseEnvironment({ CLANKI_HOME: "" }, false).home).not.toBe(userHome);
  });

  it("keeps the profile of a separate copy with its data", () => {
    expect(parseEnvironment({ CLANKI_HOME: "/tmp/copy" }, true)).toMatchObject({
      home: "/tmp/copy",
      profile: "/tmp/copy/desktop-profile",
    });
  });

  it("shows a development server only from source, as the page is trusted", () => {
    const env = { CLANKI_DESKTOP_DEV_SERVER: "http://127.0.0.1:1234" };
    expect(parseEnvironment(env, false).devServerUrl).toBe("http://127.0.0.1:1234");
    expect(parseEnvironment(env, true).devServerUrl).toBeNull();
  });
});
