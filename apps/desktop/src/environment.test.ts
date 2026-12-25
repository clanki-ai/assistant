import { homedir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vite-plus/test";

import { parseEnvironment } from "./environment.ts";

const userHome = join(homedir(), ".clanki");

describe("parseEnvironment", () => {
  it("uses the owner's data by default", () => {
    expect(parseEnvironment({}, true)).toMatchObject({ home: userHome, profile: null });
    expect(parseEnvironment({}, false)).toMatchObject({
      home: userHome,
      profile: join(userHome, "desktop-profile"),
    });
  });

  it("refuses to run hidden on the owner's data", () => {
    const hidden = { CLANKI_DESKTOP_HIDDEN: "1" };
    expect(() => parseEnvironment(hidden, false)).toThrow("CLANKI_HOME");
    expect(() => parseEnvironment({ ...hidden, CLANKI_HOME: " " }, false)).toThrow("CLANKI_HOME");
    expect(parseEnvironment({ ...hidden, CLANKI_HOME: "/tmp/copy" }, false)).toMatchObject({
      home: "/tmp/copy",
      hidden: true,
    });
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
