import { notesQuery } from "@clanki/client/data/notes";
import { useQuery } from "@clanki/client/react";
import { CollectionStatusCard } from "#/components/collection/CollectionPage.tsx";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { Item, ItemContent, ItemGroup, ItemTitle } from "@/components/ui/item";

export function NotesSection() {
  const { data: notes, error } = useQuery(notesQuery());

  return (
    <>
      <p className="m-0 text-sm text-muted-foreground">
        What Clanki remembers in every chat. To change or remove a note, ask Clanki in a chat.
      </p>
      <ErrorAlert
        title={notes ? "Could not refresh the notes" : "Could not load the notes"}
        error={error}
      />
      {notes ? (
        notes.length > 0 ? (
          <ItemGroup>
            {notes.map(({ topic, text }) => (
              <Item key={topic}>
                <ItemContent className="min-w-0">
                  <ItemTitle className="line-clamp-none">{topic}</ItemTitle>
                  <p className="m-0 text-sm break-words whitespace-pre-line text-muted-foreground">
                    {text}
                  </p>
                </ItemContent>
              </Item>
            ))}
          </ItemGroup>
        ) : (
          <CollectionStatusCard message="No notes yet. Tell Clanki in a chat what it should remember." />
        )
      ) : error ? null : (
        <CollectionStatusCard message="Loading notes…" />
      )}
    </>
  );
}
