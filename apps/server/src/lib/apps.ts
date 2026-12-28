import { mkdir, mkdtemp, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { eq } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";

import { PLAIN_ICON } from "@clanki/contracts/apps/icon";
import {
  type AppManifest,
  appManifestSchema,
  appSlugSchema,
  type SaveAppInput,
  type SetAppIconInput,
} from "@clanki/contracts/apps/types";
import { toReadableName } from "@clanki/contracts/chats/tool-approval/text";
import { AppError } from "@clanki/contracts/errors";
import { log } from "@clanki/contracts/log";
import { parseOrNull } from "@clanki/contracts/parse";
import { topics } from "@clanki/contracts/topics";
import { announce } from "@clanki/db/changes";
import { spaceApps } from "@clanki/db/schema";
import { query } from "@clanki/db/service";
import { getAppsFolder } from "@clanki/home";
import { getConfig } from "#/config/index.ts";

export class AppNotFound extends AppError {
  readonly _tag = "AppNotFound";

  constructor(slug: string) {
    super(`There is no app "${slug}"`, "app_not_found", 404);
  }
}

class AppExists extends AppError {
  readonly _tag = "AppExists";

  constructor(slug: string) {
    super(
      `Nothing was saved. There is already an app "${slug}". Change that one, or choose another name.`,
      "app_exists",
      409,
    );
  }
}

class AppChanged extends AppError {
  readonly _tag = "AppChanged";

  constructor(slug: string, change: "changed" | "deleted") {
    super(
      `Nothing was saved. The app "${slug}" was ${change} while the new page was made. Ask the user what they want now.`,
      "app_changed",
      409,
    );
  }
}

const isSlug = Schema.is(appSlugSchema);
const manifestFileSchema = Schema.fromJsonString(appManifestSchema);

const getFolder = () => getAppsFolder(getConfig().clankiHome);
const getFile = (slug: string, name: string) => join(getFolder(), slug, name);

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
async function readManifest(slug: string): Promise<AppManifest | null> {
  const file = getFile(slug, "app.json");
  const text = await unlessMissing(readFile(file, "utf8"));
  if (text === null) {
    return null;
  }
  const manifest = parseOrNull(manifestFileSchema, text);
  if (manifest === null) {
    log.warn(`Not used, because it is not JSON with a "name": ${file}`);
  }
  return manifest;
}

const summarize = (slug: string, manifest: AppManifest | null) => ({
  slug,
  name: manifest?.name ?? slug,
  icon: manifest?.icon ?? PLAIN_ICON,
});

async function findApp(slug: string) {
  const page = await unlessMissing(stat(getFile(slug, "index.html")));
  if (!page?.isFile()) {
    return null;
  }
  const manifest = await readManifest(slug);
  return { ...summarize(slug, manifest), description: manifest?.description ?? null };
}

const findApps = Effect.promise(async () => {
  const folders = await unlessMissing(readdir(getFolder()));
  const apps = await Promise.all((folders ?? []).filter((name) => isSlug(name)).map(findApp));
  return apps.filter((app) => app !== null).toSorted((a, b) => a.name.localeCompare(b.name));
});

export const listApps = Effect.map(findApps, (apps) =>
  apps.map(({ slug, name, icon }) => ({ slug, name, icon })),
);

const MAX_LINE = 500;

/** For the assistant, which calls an app by the name of its folder. */
export const describeApps = Effect.map(findApps, (apps) =>
  apps.map(({ slug, name, icon, description }) => ({
    name: slug,
    title: name,
    icon,
    description: description?.replaceAll(/\s+/g, " ").slice(0, MAX_LINE) ?? null,
  })),
);

const readSource = (slug: string) =>
  Effect.promise(() => unlessMissing(readFile(getFile(slug, "index.html"), "utf8")));

export const readApp = Effect.fnUntraced(function* (slug: string) {
  const source = isSlug(slug) ? yield* readSource(slug) : null;
  if (source === null) {
    return yield* Effect.fail(new AppNotFound(slug));
  }
  const manifest = yield* Effect.promise(() => readManifest(slug));
  return { ...summarize(slug, manifest), source };
});

/** The page that a change starts from, or null for a new app. */
export const readCurrentSource = Effect.fnUntraced(function* ({ action, name }: SaveAppInput) {
  const source = yield* readSource(name);
  if (action === "change" && source === null) {
    return yield* Effect.fail(new AppNotFound(name));
  }
  if (action === "create" && source !== null) {
    return yield* Effect.fail(new AppExists(name));
  }
  return source;
});

const describeSaved = (
  current: AppManifest | null,
  { name, brief, icon }: SaveAppInput,
): AppManifest => ({
  name: current?.name ?? toReadableName(name),
  // What an app is for is in the first brief, which a change does not repeat.
  description: current?.description ? `${current.description}\nChanged later: ${brief}` : brief,
  icon: icon ?? current?.icon ?? PLAIN_ICON,
});

/** One write at a time, so that no other comes between looking at an app and replacing it. */
const writing = Semaphore.makeUnsafe(1);

/** Each file appears at once and complete. The page comes last, because it makes a folder an app. */
async function putFiles(name: string, manifest: AppManifest, source: string | null) {
  const files = [
    ["app.json", `${JSON.stringify(manifest, null, 2)}\n`],
    ...(source === null ? [] : [["index.html", source] as const]),
  ] as const;
  await mkdir(getFolder(), { recursive: true });
  // Not the name of an app, so it is never shown.
  const draft = await mkdtemp(join(getFolder(), ".draft-"));
  try {
    for (const [file, text] of files) {
      await writeFile(join(draft, file), text);
    }
    await mkdir(join(getFolder(), name), { recursive: true });
    for (const [file] of files) {
      await rename(join(draft, file), getFile(name, file));
    }
    announce([topics.apps, topics.app(name)]);
  } finally {
    await rm(draft, { recursive: true, force: true });
  }
}

/** Or the guests of a space would also see the next app with this name. */
const takeOutOfSpace = (slug: string) =>
  query((db) => db.delete(spaceApps).where(eq(spaceApps.slug, slug)));

/**
 * Saves a page, unless the app is no longer what it was when the page was begun, minutes ago. `began`
 * is what `readCurrentSource` gave then.
 */
export const writeApp = Effect.fnUntraced(function* (
  input: SaveAppInput,
  source: string,
  began: string | null,
) {
  const { action, name } = input;
  const current = yield* readSource(name);
  if (current !== began) {
    return yield* Effect.fail(
      began === null
        ? new AppExists(name)
        : new AppChanged(name, current === null ? "deleted" : "changed"),
    );
  }
  if (action === "create") {
    // The owner can have deleted the folder of the one before.
    yield* takeOutOfSpace(name);
  }
  yield* Effect.promise(async () => {
    const manifest = action === "change" ? await readManifest(name) : null;
    await putFiles(name, describeSaved(manifest, input), source);
  });
}, Semaphore.withPermit(writing));

export const setAppIcon = Effect.fnUntraced(function* ({ name: slug, icon }: SetAppIconInput) {
  const { name } = yield* readApp(slug);
  yield* Effect.promise(async () => {
    const manifest = await readManifest(slug);
    await putFiles(slug, { ...manifest, name, icon }, null);
  });
}, Semaphore.withPermit(writing));

export const deleteApp = Effect.fnUntraced(function* (slug: string) {
  yield* readApp(slug);
  yield* takeOutOfSpace(slug);
  yield* Effect.promise(async () => {
    // Gone at once, also when a file in it cannot be removed.
    const trash = await mkdtemp(join(getFolder(), ".deleted-"));
    await rename(join(getFolder(), slug), join(trash, slug));
    announce([topics.apps, topics.app(slug)]);
    await rm(trash, { recursive: true, force: true });
  });
}, Semaphore.withPermit(writing));
