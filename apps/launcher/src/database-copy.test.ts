import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { beforeEach, expect, it, onTestFinished } from "vite-plus/test";

import { deleteCopy, restoreDatabase, saveDatabase } from "./database-copy.ts";

let home: string;
const inData = (name: string) => join(home, "data", name);

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "clanki-copy-"));
  onTestFinished(() => rmSync(home, { recursive: true, force: true }));
  mkdirSync(join(home, "data"));
  writeFileSync(inData("clanki.db"), "old");
});

it("puts back the database, without what the new version left next to it", () => {
  writeFileSync(inData("local-secret"), "secret");
  saveDatabase(home);
  writeFileSync(inData("clanki.db"), "new");
  writeFileSync(inData("clanki.db-wal"), "new");
  writeFileSync(inData("clanki.db-shm"), "new");
  writeFileSync(inData("workflows.db"), "new");

  expect(restoreDatabase(home)).toBe(true);
  expect(readFileSync(inData("clanki.db"), "utf8")).toBe("old");
  expect(readdirSync(join(home, "data")).toSorted()).toStrictEqual(["clanki.db", "local-secret"]);
});

it("also puts back writes that were not in the main file yet", () => {
  writeFileSync(inData("clanki.db-wal"), "old writes");
  saveDatabase(home);
  rmSync(inData("clanki.db-wal"));

  restoreDatabase(home);
  expect(readFileSync(inData("clanki.db-wal"), "utf8")).toBe("old writes");
});

it("leaves the database alone when the copy never got complete, or its update has ended", () => {
  mkdirSync(inData("before-update.unfinished"));
  writeFileSync(inData("before-update.unfinished/clanki.db"), "ha");
  expect(restoreDatabase(home)).toBe(false);

  saveDatabase(home);
  writeFileSync(inData("clanki.db"), "new");
  deleteCopy(home);
  expect(restoreDatabase(home)).toBe(false);
  expect(readFileSync(inData("clanki.db"), "utf8")).toBe("new");
  expect(readdirSync(join(home, "data"))).toStrictEqual(["clanki.db"]);
});
