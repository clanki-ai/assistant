import { ActivityIndicator } from "react-native";

import { notesQuery, reloadNotes } from "@clanki/client/data/notes";
import { useMutation } from "@clanki/client/react";
import { BodyText } from "#/components/body-text.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { Page } from "#/components/page.tsx";
import { InfoRow, RowGroup } from "#/components/section.tsx";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

export default function NotesScreen() {
  const { data: notes, error } = useScreenQuery(notesQuery());
  const reload = useMutation(reloadNotes);

  return (
    <Page>
      <BodyText isMuted>
        What Clanki remembers, also in a new thread. To change or remove a note, ask Clanki in the
        chat.
      </BodyText>
      {!notes && !error ? <ActivityIndicator accessibilityLabel="Loading the notes" /> : null}
      <LoadError
        title={notes ? "Could not refresh the notes" : "Could not load the notes"}
        error={error}
        isRetrying={reload.isPending}
        onRetry={reload.run}
      />
      {notes && notes.length > 0 ? (
        <RowGroup>
          {notes.map(({ topic, text }) => (
            <InfoRow key={topic} title={topic} detail={text} />
          ))}
        </RowGroup>
      ) : null}
      {notes?.length === 0 ? (
        <BodyText>No notes yet. Tell Clanki in the chat what it should remember.</BodyText>
      ) : null}
    </Page>
  );
}
