import { expect, it } from "vite-plus/test";

import { collectLicenses } from "./licenses.ts";

// Otherwise only the bundler finds out that a new package brings a library without a notice.
it("has the notice of the packages and of the libraries in the native app", () => {
  const licenses = collectLicenses();

  for (const name of ["expo", "folly", "ZXingObjC"]) {
    expect(licenses.find((entry) => entry.name === name)?.notice).toMatch(/copyright|license/i);
  }
  expect(licenses.map(({ name }) => name)).not.toContain("metro");
});
