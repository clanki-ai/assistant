import type { Member } from "@clanki/contracts/spaces/types";

const time = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const day = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

export function describeMember({
  lastUsedAt,
  invitedUntil,
}: Pick<Member, "lastUsedAt" | "invitedUntil">): string {
  const link = invitedUntil ? `Link works until ${time.format(invitedUntil)}` : null;
  if (lastUsedAt) {
    return [`Connected · Last used ${day.format(lastUsedAt)}`, link]
      .filter((text) => text !== null)
      .join(" · ");
  }
  return `Not connected · ${link ?? "Needs a new link"}`;
}
