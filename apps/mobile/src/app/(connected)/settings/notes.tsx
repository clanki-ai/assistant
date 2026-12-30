import { ActivityIndicator } from "react-native";

import { notesQuery } from "@clanki/client/data/notes";
import { BodyText } from "#/components/body-text.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { Page } from "#/components/page.tsx";
import { InfoRow, RowGroup, Section } from "#/components/section.tsx";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

export default function NotesScreen() {
  const { data: notes, error, reload, isReloading } = useScreenQuery(notesQuery());

  return (
    <Page>
      {!notes && !error ? <ActivityIndicator accessibilityLabel="Loading the notes" /> : null}
      <LoadError
        title={notes ? "Could not refresh the notes" : "Could not load the notes"}
        error={error}
        isRetrying={isReloading}
        onRetry={reload}
      />
      {notes && notes.length > 0 ? (
        <Section
          title="What Clanki remembers"
          hint="To change or remove a note, ask Clanki in the chat."
        >
          <RowGroup>
            {notes.map(({ topic, text }) => (
              <InfoRow key={topic} title={topic} text={text} />
            ))}
          </RowGroup>
        </Section>
      ) : null}
      {notes?.length === 0 ? (
        <BodyText isMuted>No notes yet. Tell Clanki in the chat what it should remember.</BodyText>
      ) : null}
    </Page>
  );
}
