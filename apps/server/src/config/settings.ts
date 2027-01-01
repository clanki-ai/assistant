import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";

import { AppError } from "@clanki/contracts/errors";
import { describeIssues } from "@clanki/contracts/parse";
import { timeZoneNameSchema } from "@clanki/contracts/api/time-zone";
import { nonEmptyStringSchema, withDefault } from "@clanki/contracts/schema";
import { isProviderName } from "@clanki/providers";

import { getConfig } from "./index.ts";

const modelChoiceSchema = Schema.Struct({
  provider: Schema.String.pipe(Schema.refine(isProviderName, { message: "Unknown provider" })),
  /** Without one, the provider uses its own default. */
  model: withDefault(Schema.NullOr(nonEmptyStringSchema), null),
});

/**
 * What the owner prefers and the server uses. How devices reach this machine is in the database, and
 * what only a screen uses, such as the theme, stays on that device.
 *
 * `saveSettings()` leaves out defaults, so each one has to be null or an empty object.
 */
const settingsSchema = Schema.Struct({
  ai: withDefault(
    Schema.Struct({
      /** For a new thread. Each chat keeps its own in the database. */
      chat: withDefault(Schema.NullOr(modelChoiceSchema), null),
    }),
    {},
  ),
  /** For all of Clanki. Null follows the computer that it runs on. */
  timeZone: withDefault(Schema.NullOr(timeZoneNameSchema), null),
  /** Whether errors go to whoever built this Clanki. Null until the owner chose, and means no. */
  errorReports: withDefault(Schema.NullOr(Schema.Boolean), null),
  tailscale: withDefault(
    Schema.Struct({
      /** Whether phones reach this computer over Tailscale. Null means no. */
      isOn: withDefault(Schema.NullOr(Schema.Boolean), null),
    }),
    {},
  ),
  updates: withDefault(
    Schema.Struct({
      /** Whether it installs new versions itself. Null means yes. */
      isAutomatic: withDefault(Schema.NullOr(Schema.Boolean), null),
    }),
    {},
  ),
});

export type Settings = typeof settingsSchema.Type;

/** Not reported, because only the owner can repair the file. */
class InvalidSettings extends AppError {
  readonly _tag = "InvalidSettings";

  constructor(file: string, problem: string, options?: ErrorOptions) {
    super(`Correct the settings in ${file}. ${problem}`, "invalid_settings", 500, options);
  }
}

const getFile = () => join(getConfig().clankiHome, "settings.json");

function parseJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new InvalidSettings(file, `It is not valid JSON: ${error.message}`, { cause: error });
    }
    throw error;
  }
}

function readSettings(): Settings {
  const file = getFile();
  const parsed = Schema.decodeUnknownResult(settingsSchema)(
    existsSync(file) ? parseJson(file) : {},
    // A misspelled setting would otherwise do nothing, and be gone after the next change.
    { errors: "all", onExcessProperty: "error" },
  );
  if (Result.isFailure(parsed)) {
    throw new InvalidSettings(file, describeIssues(parsed.failure.issue));
  }
  return parsed.success;
}

function isDefault(value: unknown): boolean {
  return value === null || (typeof value === "object" && Object.keys(value).length === 0);
}

/** At once, so that a crash or a full disk cannot leave half a file. */
function saveSettings(settings: Settings): void {
  const file = getFile();
  // Visits what is inside an object first, so that one with only defaults is left out too.
  const changed: unknown = JSON.parse(JSON.stringify(settings), (_key, value: unknown) =>
    isDefault(value) ? undefined : value,
  );
  mkdirSync(getConfig().clankiHome, { recursive: true, mode: 0o700 });
  writeFileSync(`${file}.new`, `${JSON.stringify(changed ?? {}, null, 2)}\n`, { mode: 0o600 });
  renameSync(`${file}.new`, file);
}

/** From the file each time, which the owner can edit. A file that is damaged is a defect. */
export const loadSettings = Effect.sync(readSettings);

/** For Sentry, which cannot wait for an effect. */
export const mayReportErrors = () => readSettings().errorReports === true;

/** In one go, so that two changes cannot undo each other. */
export const updateSettings = (change: (settings: Settings) => Settings) =>
  Effect.sync(() => saveSettings(change(readSettings())));
