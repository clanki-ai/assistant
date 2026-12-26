import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { Trash2 } from "lucide-react";
import { useState } from "react";

import { chatQueryOptions, chatsQueryOptions, deleteChat } from "#/lib/api/chats.ts";
import type { ChatSummary } from "@clanki/contracts/chats/types";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";

const ACTIVITY_LABELS = { running: "Answering", waiting: "Waiting for your approval" };

export function ChatList({ onOpen }: { onOpen: () => void }) {
  const pathname = useLocation({ select: (location) => location.pathname });
  const { data: chats, error } = useQuery(chatsQueryOptions);
  const [deleting, setDeleting] = useState<ChatSummary | null>(null);

  if (error) {
    return <p className="m-0 px-3 text-sm text-destructive">{error.message}</p>;
  }
  if (!chats) {
    return null;
  }
  if (chats.length === 0) {
    return <p className="m-0 px-3 text-sm text-muted-foreground">No chats yet</p>;
  }
  return (
    <>
      <SidebarMenu>
        {chats.map((chat) => (
          <SidebarMenuItem key={chat.id}>
            <SidebarMenuButton
              isActive={pathname === `/chats/${chat.id}`}
              render={<Link to="/chats/$chatId" params={{ chatId: chat.id }} onClick={onOpen} />}
              className="pr-8 pointer-coarse:pr-11"
            >
              {chat.activity === "idle" ? null : (
                <span
                  role="img"
                  aria-label={ACTIVITY_LABELS[chat.activity]}
                  title={ACTIVITY_LABELS[chat.activity]}
                  className={cn(
                    "size-2 shrink-0 rounded-full bg-primary",
                    chat.activity === "running" && "animate-pulse",
                  )}
                />
              )}
              <span>{chat.title}</span>
            </SidebarMenuButton>
            <SidebarMenuAction
              showOnHover
              aria-label={`Delete ${chat.title}`}
              title="Delete chat"
              onClick={() => setDeleting(chat)}
            >
              <Trash2 aria-hidden />
            </SidebarMenuAction>
          </SidebarMenuItem>
        ))}
      </SidebarMenu>
      {deleting ? (
        <DeleteChatDialog key={deleting.id} chat={deleting} onClose={() => setDeleting(null)} />
      ) : null}
    </>
  );
}

function DeleteChatDialog({ chat, onClose }: { chat: ChatSummary; onClose: () => void }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const pathname = useLocation({ select: (location) => location.pathname });
  const remove = useMutation({
    mutationFn: () => deleteChat(chat.id),
    onSuccess: async () => {
      if (pathname === `/chats/${chat.id}`) {
        await navigate({ to: "/" });
      }
      queryClient.removeQueries({ queryKey: chatQueryOptions(chat.id).queryKey });
      await queryClient.invalidateQueries({ queryKey: chatsQueryOptions.queryKey });
      onClose();
    },
  });

  return (
    <AlertDialog open onOpenChange={onClose}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete this chat?</AlertDialogTitle>
          <AlertDialogDescription>
            “{chat.title}” is deleted for good. What the assistant saved for you stays.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {remove.error ? (
          <Alert variant="destructive">
            <AlertDescription>{remove.error.message}</AlertDescription>
          </Alert>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction disabled={remove.isPending} onClick={() => remove.mutate()}>
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
