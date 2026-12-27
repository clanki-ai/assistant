import { notesQuery } from "@clanki/client/data/notes";
import { useQuery } from "@clanki/client/react";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { SettingsGroup } from "#/components/settings/SettingsGroup.tsx";
import { Item, ItemContent, ItemTitle } from "@/components/ui/item";

export function NotesSection() {
  const { data: notes, error } = useQuery(notesQuery());

  return (
    <SettingsGroup
      title="What Clanki remembers"
      description="Clanki also knows this in a new thread. To change or remove a note, ask Clanki in the chat."
      problem={
        <ErrorAlert
          title={notes ? "Could not refresh the notes" : "Could not load the notes"}
          error={error}
        />
      }
    >
      {notes ? (
        notes.length > 0 ? (
          notes.map(({ topic, text }) => (
            <Item key={topic}>
              <ItemContent className="min-w-0">
                <ItemTitle className="line-clamp-none">{topic}</ItemTitle>
                <p className="m-0 text-sm break-words whitespace-pre-line text-muted-foreground">
                  {text}
                </p>
              </ItemContent>
            </Item>
          ))
        ) : (
          <Item className="text-muted-foreground">
            No notes yet. Tell Clanki in the chat what it should remember.
          </Item>
        )
      ) : error ? null : (
        <Item className="text-muted-foreground">Loading notes…</Item>
      )}
    </SettingsGroup>
  );
}
