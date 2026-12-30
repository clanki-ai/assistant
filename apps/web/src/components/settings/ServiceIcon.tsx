import atlassian from "@clanki/client/service-icons/atlassian.png";
import fireflies from "@clanki/client/service-icons/fireflies.png";
import github from "@clanki/client/service-icons/github.png";
import gmail from "@clanki/client/service-icons/gmail.png";
import granola from "@clanki/client/service-icons/granola.png";
import homey from "@clanki/client/service-icons/homey.png";
import icloud from "@clanki/client/service-icons/icloud.png";
import linear from "@clanki/client/service-icons/linear.png";
import miro from "@clanki/client/service-icons/miro.png";
import notion from "@clanki/client/service-icons/notion.png";
import readwise from "@clanki/client/service-icons/readwise.png";
import todoist from "@clanki/client/service-icons/todoist.png";
import { IconTile } from "#/components/settings/IntegrationItem.tsx";

/** By the type of a synced service, or the id in the catalog. Each is the unchanged icon of the vendor. */
const ICONS: Partial<Record<string, string>> = {
  atlassian,
  fireflies,
  github,
  gmail,
  granola,
  homey,
  icloud,
  linear,
  miro,
  notion,
  readwise,
  todoist,
};

/** A letter for a server whose address the user typed. */
export function ServiceIcon({ id, name }: { id: string | null; name: string }) {
  const icon = id === null ? undefined : ICONS[id];
  return icon ? (
    <img
      src={icon}
      alt=""
      className="size-10 shrink-0 rounded-xl bg-white outline -outline-offset-1 outline-black/10 dark:outline-white/10"
    />
  ) : (
    <IconTile>{String.fromCodePoint(name.codePointAt(0) ?? 63).toUpperCase()}</IconTile>
  );
}
