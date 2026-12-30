const ACRONYMS = new Set(["html", "id", "url"]);

export function toWords(identifier: string, separator: RegExp): string {
  const text = identifier
    .split(separator)
    .filter((word) => word !== "")
    .map((word) => (ACRONYMS.has(word) ? word.toUpperCase() : word))
    .join(" ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Turns the name of a table, column or app, such as `tracking_url`, into words. */
export const toReadableName = (identifier: string): string => toWords(identifier, /[_-]/);
