import { appSlugSchema } from "@clanki/contracts/apps/types";
import { parseOrNull } from "@clanki/contracts/parse";

const START = "clanki://apps/";

/** The link of an app on the Home Screen. */
export const getAppLink = (slug: string) => `${START}${slug}`;

/** The screen of such a link, or null for any other, which can come from every app and website. */
export function readAppLink(link: string): string | null {
  const slug = link.startsWith(START) ? parseOrNull(appSlugSchema, link.slice(START.length)) : null;
  return slug === null ? null : `/open-app/${slug}?fullScreen=true`;
}
