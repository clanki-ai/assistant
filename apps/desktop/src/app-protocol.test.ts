import { hash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { DESKTOP_APP_ORIGIN } from "@clanki/contracts/api/desktop";
import type { Protocol } from "electron";
import { expect, it, onTestFinished } from "vite-plus/test";

import { serveApp } from "./app-protocol.ts";

it("lets the scripts in the page run, and no other", async () => {
  const directory = mkdtempSync(join(tmpdir(), "clanki-page-"));
  onTestFinished(() => rmSync(directory, { recursive: true, force: true }));
  writeFileSync(
    join(directory, "index.html"),
    '<script>theme()</script><script type="importmap">{"imports":{}}</script><script type="module" src="/a.js"></script>',
  );
  let answer: Parameters<Protocol["handle"]>[1] | undefined;
  const protocol: Pick<Protocol, "handle"> = {
    handle: (_scheme, handler) => {
      answer = handler;
    },
  };
  serveApp(protocol, directory, () => Promise.resolve(Response.error()));

  const response = await answer?.(new Request(`${DESKTOP_APP_ORIGIN}/`));
  const hashes = ["theme()", '{"imports":{}}'].map(
    (script) => `'sha256-${hash("sha256", script, "base64")}'`,
  );
  expect(response?.headers.get("content-security-policy")).toBe(
    `script-src 'self' ${hashes.join(" ")}; frame-ancestors 'none'`,
  );
});
