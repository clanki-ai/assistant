/** Looks like a connected server to automations, but Clanki does the work itself. */
export const BROWSER_SERVICE = { id: "browser", name: "Browser" } as const;

const ROW_ADDRESS = /^\{\{\s*((?:trigger|each)\.row\.[^\s.{}]+)\s*\}\}$/;

/** The path, when the address is exactly one column of the row that starts an automation, or that it runs for. */
export const readRowAddress = (address: string): string | null =>
  ROW_ADDRESS.exec(address)?.[1] ?? null;
