import type { AppSummary } from "@clanki/contracts/apps/types";
import { toReadableName } from "@clanki/contracts/names";
import type { Space } from "@clanki/contracts/spaces/types";

/** Without `Intl.ListFormat`, which the phone does not have. */
const list = (names: readonly string[]) =>
  [names.slice(0, -1).join(", "), ...names.slice(-1)].filter((part) => part !== "").join(" and ");

const joinTables = (names: readonly string[]) => list(names.map((name) => toReadableName(name)));

/** What the owner approved that an app reads. */
export const describeReads = ({ tables }: AppSummary) =>
  tables.length > 0 ? `Can read ${joinTables(tables)}` : "Cannot read any data";

/** What guests see through an app in the space, and what they cannot see of it. */
function describeShared({ name, tables }: AppSummary, space: Space): string {
  const shared = tables.filter((table) => space.tables.includes(table));
  const missing = tables.filter((table) => !space.tables.includes(table));
  return [
    ...(shared.length > 0 ? [`Guests can see all of ${joinTables(shared)}.`] : []),
    ...(missing.length > 0
      ? [
          `${name} ${shared.length > 0 ? "also uses" : "uses"} ${joinTables(missing)}, which guests cannot see yet.`,
        ]
      : []),
  ].join(" ");
}

/** The apps in the space that need the table. */
export const joinReaders = (table: string, space: Space) =>
  list(space.apps.filter(({ tables }) => tables.includes(table)).map(({ name }) => name));

/** What guests of other spaces lose when the tables come to this one. Null when that is nothing. */
export function describeMoves(
  tables: readonly string[],
  target: Space,
  spaces: readonly Space[],
): string | null {
  const moves = spaces.flatMap((space) => {
    const moved = tables.filter((table) => space.tables.includes(table));
    return space.id === target.id || moved.length === 0
      ? []
      : `${joinTables(moved)} will move here from ${space.name}. Guests there will no longer see that data.`;
  });
  return moves.length > 0 ? moves.join(" ") : null;
}

/** For what is not in this space. */
export const describePlace = (current: Space | undefined) =>
  current ? `Now in ${current.name}. Turn this on to move it here.` : undefined;

/** Below the app in the list of `space`. `current` is the space that it is in. */
export function describeApp(app: AppSummary, space: Space, current: Space | undefined): string {
  if (current?.id === space.id) {
    return describeShared(app, space);
  }
  return describePlace(current) ?? `${describeReads(app)}.`;
}
