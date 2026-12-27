import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";

import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { appManifestSchema, appSlugSchema, type AppSummary } from "@clanki/contracts/apps/types";
import { AppError } from "@clanki/contracts/errors";
import { log } from "@clanki/contracts/log";
import { parseOrNull } from "@clanki/contracts/parse";
import { getAppsFolder } from "@clanki/home";
import { getConfig } from "#/config/index.ts";

class AppNotFound extends AppError {
  readonly _tag = "AppNotFound";

  constructor(slug: string) {
    super(`There is no app "${slug}"`, "app_not_found", 404);
  }
}

const isSlug = Schema.is(appSlugSchema);
const manifestFileSchema = Schema.fromJsonString(appManifestSchema);

const getFile = (slug: string, name: string) =>
  join(getAppsFolder(getConfig().clankiHome), slug, name);

/** Null when it does not exist. */
async function unlessMissing<T>(reading: Promise<T>): Promise<T | null> {
  try {
    return await reading;
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      (error.code === "ENOENT" || error.code === "ENOTDIR")
    ) {
      return null;
    }
    throw error;
  }
}

/** A mistake in `app.json` must not hide the app, or every other one. */
async function readName(slug: string): Promise<string> {
  const file = getFile(slug, "app.json");
  const text = await unlessMissing(readFile(file, "utf8"));
  if (text === null) {
    return slug;
  }
  const manifest = parseOrNull(manifestFileSchema, text);
  if (manifest === null) {
    log.warn(`Not used, because it is not JSON with a "name": ${file}`);
  }
  return manifest?.name ?? slug;
}

async function findApp(slug: string): Promise<AppSummary | null> {
  const page = await unlessMissing(stat(getFile(slug, "index.html")));
  return page?.isFile() ? { slug, name: await readName(slug) } : null;
}

export const listApps = Effect.promise(async () => {
  const folders = await unlessMissing(readdir(getAppsFolder(getConfig().clankiHome)));
  const apps = await Promise.all((folders ?? []).filter((name) => isSlug(name)).map(findApp));
  return apps.filter((app) => app !== null).toSorted((a, b) => a.name.localeCompare(b.name));
});

export const readApp = Effect.fnUntraced(function* (slug: string) {
  const source = isSlug(slug)
    ? yield* Effect.promise(() => unlessMissing(readFile(getFile(slug, "index.html"), "utf8")))
    : null;
  if (source === null) {
    return yield* Effect.fail(new AppNotFound(slug));
  }
  return { slug, name: yield* Effect.promise(() => readName(slug)), source };
});
