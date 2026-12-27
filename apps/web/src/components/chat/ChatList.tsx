import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { CornerDownRight, Trash2 } from "lucide-react";
import { useState } from "react";

import { chatsQuery, deleteChat } from "@clanki/client/data/chats";
import { useMutation, useQuery } from "@clanki/client/react";
import { TASK_STATE_LABELS } from "@clanki/client/tasks";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import type { ChatSummary } from "@clanki/contracts/chats/types";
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

const ACTIVITY_LABELS = {
  running: "Answering",
  waiting: "Waiting for your approval",
  asking: "Has a question for you",
};

export function ChatList({ onOpen }: { onOpen: () => void }) {
  const pathname = useLocation({ select: (location) => location.pathname });
  const { data: chats, error } = useQuery(chatsQuery());
  const [deleting, setDeleting] = useState<ChatSummary | null>(null);

  if (!chats) {
    return <ErrorAlert title="Could not load the chats" error={error} />;
  }
  if (chats.length === 0) {
    return error ? (
      <ErrorAlert title="Could not refresh the chats" error={error} />
    ) : (
      <p className="m-0 px-3 text-sm text-muted-foreground">No chats yet</p>
    );
  }
  return (
    <>
      <div className="pb-2 empty:hidden">
        <ErrorAlert title="Could not refresh the chats" error={error} />
      </div>
      <SidebarMenu>
        {chats.map((chat) => (
          <SidebarMenuItem key={chat.id}>
            <SidebarMenuButton
              isActive={pathname === `/chats/${chat.id}`}
              render={<Link to="/chats/$chatId" params={{ chatId: chat.id }} onClick={onOpen} />}
              className={chat.task ? "pl-6" : "pr-8 pointer-coarse:pr-11"}
            >
              {chat.task ? (
                <CornerDownRight
                  role="img"
                  aria-label="Background task"
                  className="text-muted-foreground"
                />
              ) : null}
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
              <span className="min-w-0 flex-1 truncate">{chat.title}</span>
              {chat.task ? (
                <span className="text-xs text-muted-foreground">
                  {TASK_STATE_LABELS[chat.task.state]}
                </span>
              ) : null}
            </SidebarMenuButton>
            {/* A task is deleted together with the chat that started it. */}
            {chat.task ? null : (
              <SidebarMenuAction
                aria-label={`Delete ${chat.title}`}
                title="Delete chat"
                onClick={() => setDeleting(chat)}
              >
                <Trash2 aria-hidden />
              </SidebarMenuAction>
            )}
          </SidebarMenuItem>
        ))}
      </SidebarMenu>
      {deleting ? <DeleteChatDialog chat={deleting} onClose={() => setDeleting(null)} /> : null}
    </>
  );
}

function DeleteChatDialog({ chat, onClose }: { chat: ChatSummary; onClose: () => void }) {
  const navigate = useNavigate();
  const pathname = useLocation({ select: (location) => location.pathname });
  const remove = useMutation(deleteChat);
  const handleDeleted = () => {
    if (pathname === `/chats/${chat.id}`) {
      void navigate({ to: "/" });
    }
    onClose();
  };

  return (
    <AlertDialog open onOpenChange={onClose}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete this chat?</AlertDialogTitle>
          <AlertDialogDescription>
            “{chat.title}” is deleted for good. What the assistant saved for you stays.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <ErrorAlert title="Could not delete the chat" error={remove.error} />
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={remove.isPending}
            onClick={() => remove.run(chat.id, { onSuccess: handleDeleted })}
          >
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
