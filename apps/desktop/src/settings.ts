import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";

import { z } from "zod";

/** What the owner chooses for the app itself, which has to know it before or without its server. */
const settingsSchema = z.strictObject({
  tailscale: z.strictObject({ enabled: z.boolean().default(false) }).prefault({}),
});
type Settings = z.infer<typeof settingsSchema>;

export type DesktopSettings = ReturnType<typeof openDesktopSettings>;

/** At once, so that a crash or a full disk cannot leave half a file. */
export function replaceFile(file: string, content: string): void {
  writeFileSync(`${file}.new`, content, { mode: 0o600 });
  renameSync(`${file}.new`, file);
}

/** The message tells the owner what to correct. */
export class InvalidSettings extends Error {}

function readSettings(file: string): Settings {
  try {
    return settingsSchema.parse(existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {});
  } catch (error) {
    const problem =
      error instanceof z.ZodError
        ? z.prettifyError(error)
        : error instanceof SyntaxError
          ? `It is not valid JSON: ${error.message}`
          : String(error);
    throw new InvalidSettings(`Correct the settings in ${file}. ${problem}`, { cause: error });
  }
}

/** Fails when the file is damaged. Edits by the owner count from the next start. */
export function openDesktopSettings(file: string) {
  let current = readSettings(file);
  return {
    get: () => current,
    change: (changes: Partial<Settings>): void => {
      // Again from the file, to keep what the owner edited meanwhile.
      const next = { ...readSettings(file), ...changes };
      const { tailscale } = next;
      // Only what differs from the defaults.
      const content = tailscale.enabled ? { tailscale } : {};
      replaceFile(file, `${JSON.stringify(content, null, 2)}\n`);
      current = next;
    },
  };
}
