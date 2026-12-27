import { nativeApplicationVersion, nativeBuildVersion } from "expo-application";
import { useRouter } from "expo-router";
import { createdAt, isEmbeddedLaunch, updateId } from "expo-updates";

import { Page } from "#/components/page.tsx";
import { ActionRow, InfoRow, RowGroup, Section } from "#/components/section.tsx";
import { formatTime } from "#/lib/format-time.ts";

/** Enough to find it on expo.dev. */
const SHORT_ID = 8;

export default function AboutScreen() {
  const router = useRouter();
  return (
    <Page>
      <Section title="Version">
        <RowGroup>
          {/* Not the version in the configuration, which an update brings along. */}
          <InfoRow title="App" value={`${nativeApplicationVersion} (${nativeBuildVersion})`} />
          <UpdateRow />
        </RowGroup>
      </Section>
      <Section title="Legal">
        <RowGroup>
          <ActionRow
            isLink
            icon="doc.text"
            title="Open source licenses"
            onPress={() => router.push("/settings/licenses")}
          />
        </RowGroup>
      </Section>
    </Page>
  );
}

/** Which JavaScript runs, because an update replaces it without changing the version of the app. */
function UpdateRow() {
  if (__DEV__) {
    return <InfoRow title="Update" value="From a development server" />;
  }
  if (isEmbeddedLaunch || !updateId) {
    return <InfoRow title="Update" value="Came with the app" />;
  }
  return (
    <InfoRow
      title="Update"
      detail={createdAt ? formatTime(createdAt) : undefined}
      value={updateId.slice(0, SHORT_ID)}
    />
  );
}
