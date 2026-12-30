import { Image, type ImageRequireSource, Text, View } from "react-native";

import airtable from "@clanki/client/service-icons/airtable.png";
import atlassian from "@clanki/client/service-icons/atlassian.png";
import cal from "@clanki/client/service-icons/cal.png";
import clickup from "@clanki/client/service-icons/clickup.png";
import evernote from "@clanki/client/service-icons/evernote.png";
import fireflies from "@clanki/client/service-icons/fireflies.png";
import github from "@clanki/client/service-icons/github.png";
import gmail from "@clanki/client/service-icons/gmail.png";
import granola from "@clanki/client/service-icons/granola.png";
import homey from "@clanki/client/service-icons/homey.png";
import icloud from "@clanki/client/service-icons/icloud.png";
import linear from "@clanki/client/service-icons/linear.png";
import miro from "@clanki/client/service-icons/miro.png";
import monday from "@clanki/client/service-icons/monday.png";
import notion from "@clanki/client/service-icons/notion.png";
import readwise from "@clanki/client/service-icons/readwise.png";
import ticktick from "@clanki/client/service-icons/ticktick.png";
import todoist from "@clanki/client/service-icons/todoist.png";
import { useColors } from "#/lib/theme.ts";

/** By the type of a synced service, or the id in the catalog. Each is the unchanged icon of the vendor. */
const ICONS: Partial<Record<string, ImageRequireSource>> = {
  airtable,
  atlassian,
  cal,
  clickup,
  evernote,
  fireflies,
  github,
  gmail,
  granola,
  homey,
  icloud,
  linear,
  miro,
  monday,
  notion,
  readwise,
  ticktick,
  todoist,
};

const SIZE = 30;

/** A letter for a server whose address the user typed. */
export function ServiceIcon({ id, name }: { id: string | null; name: string }) {
  const colors = useColors();
  const icon = id === null ? undefined : ICONS[id];
  return (
    <View
      accessible={false}
      style={{
        width: SIZE,
        height: SIZE,
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
        borderRadius: 7,
        borderCurve: "continuous",
        borderWidth: icon === undefined ? 0 : 0.5,
        borderColor: colors.border,
        backgroundColor: icon === undefined ? colors.border : "#ffffff",
      }}
    >
      {icon === undefined ? (
        <Text style={{ color: colors.text, fontSize: 15, fontWeight: "600" }}>
          {String.fromCodePoint(name.codePointAt(0) ?? 63).toUpperCase()}
        </Text>
      ) : (
        <Image source={icon} style={{ width: SIZE, height: SIZE }} />
      )}
    </View>
  );
}
