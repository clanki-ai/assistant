import { toReadableName } from "@clanki/contracts/chats/tool-approval/text";

/** `search_pages` and `searchPages` become words, for the name of a tool of a connected service. */
export const toToolWords = (name: string): string =>
  toReadableName(name.replaceAll(/([a-z0-9])([A-Z])/g, "$1_$2"));

/**
 * What to call the tools of one service. Tools whose words are the same keep their own names, because
 * the user must see which one gets permission.
 */
export function getToolLabels(names: readonly string[]): Map<string, string> {
  const timesUsed = new Map<string, number>();
  for (const name of names) {
    const words = toToolWords(name).toLowerCase();
    timesUsed.set(words, (timesUsed.get(words) ?? 0) + 1);
  }
  return new Map(
    names.map((name) => {
      const words = toToolWords(name);
      return [name, timesUsed.get(words.toLowerCase()) === 1 ? words : name];
    }),
  );
}
