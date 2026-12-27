import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { afterAll, vi } from "vite-plus/test";

import { listApps, readApp } from "./apps.ts";

const home = mkdtempSync(join(tmpdir(), "clanki-apps-"));
vi.stubEnv("CLANKI_HOME", home);
afterAll(() => rmSync(home, { recursive: true }));

const write = (folder: string, files: Record<string, string>) => {
  mkdirSync(join(home, folder), { recursive: true });
  for (const [name, text] of Object.entries(files)) {
    writeFileSync(join(home, folder, name), text);
  }
};

it.effect("lists the folders that have a page, by the name in app.json if that can be read", () =>
  Effect.gen(function* () {
    expect(yield* listApps).toStrictEqual([]);
    write("apps/parcels", { "index.html": "<p>", "app.json": '{"name":"My parcels"}' });
    write("apps/books", { "index.html": "<p>", "app.json": "{name:" });
    write("apps/no-page", { "app.json": '{"name":"Nothing"}' });
    write("apps/Not a slug", { "index.html": "<p>" });
    expect(yield* listApps).toStrictEqual([
      { slug: "books", name: "books" },
      { slug: "parcels", name: "My parcels" },
    ]);
  }),
);

it.effect("reads the page of an app, and nothing outside the folder", () =>
  Effect.gen(function* () {
    write("apps/parcels", { "index.html": "<p>Parcels" });
    write("apps", { "index.html": "secret" });
    write("other", { "index.html": "secret" });
    expect(yield* readApp("parcels")).toMatchObject({ source: "<p>Parcels" });
    for (const slug of ["../other", "..", ".", "", "parcels/../../other", "Parcels", "nope"]) {
      expect(yield* Effect.flip(readApp(slug))).toMatchObject({ status: 404 });
    }
  }),
);
