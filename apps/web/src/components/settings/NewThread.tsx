import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";

import { startNewThread, threadQuery } from "@clanki/client/data/chats";
import { useMutation, useQuery } from "@clanki/client/react";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { ConfirmDialog } from "#/components/settings/ConfirmDialog.tsx";
import { Button } from "@/components/ui/button";
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from "@/components/ui/item";

export function NewThread() {
  const navigate = useNavigate();
  const { data: thread } = useQuery(threadQuery());
  const [isConfirming, setIsConfirming] = useState(false);
  const start = useMutation(startNewThread);

  return (
    <>
      <Item>
        <ItemContent>
          <ItemTitle>Start over</ItemTitle>
          <ItemDescription>For when the chat stops working, or to use another AI.</ItemDescription>
          <ErrorAlert title="Could not start a new thread" error={start.error} />
        </ItemContent>
        <ItemActions>
          <Button
            variant="outline"
            size="sm"
            disabled={start.isPending || thread === null}
            onClick={() => setIsConfirming(true)}
          >
            Start a new thread
          </Button>
        </ItemActions>
      </Item>
      <ConfirmDialog
        open={isConfirming}
        onOpenChange={setIsConfirming}
        title="Start a new thread?"
        action="Start a new thread"
        onConfirm={() => start.run(undefined, { onSuccess: () => void navigate({ to: "/" }) })}
      >
        You cannot open this chat again, and its background tasks stop. Clanki keeps your notes,
        everything it made for you, and the tasks that start later.
      </ConfirmDialog>
    </>
  );
}
