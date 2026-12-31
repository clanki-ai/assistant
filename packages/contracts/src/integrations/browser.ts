/** Looks like a connected server to automations, but Clanki does the work itself. */
export const BROWSER_SERVICE = { id: "browser", name: "Browser" } as const;

const ROW_COLUMN = /^\{\{\s*((?:trigger|each)\.row\.[^\s.{}]+)\s*\}\}$/;

/** The path, when the text is exactly one column of the row that starts an automation, or that it runs for. */
export const readRowColumn = (text: string): string | null => ROW_COLUMN.exec(text)?.[1] ?? null;
