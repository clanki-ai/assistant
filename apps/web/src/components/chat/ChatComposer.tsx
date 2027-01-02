import { ArrowUp, FileText, Paperclip, X } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";

import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { ChatFileError, type ChatFileMimeType, readChatFile } from "@clanki/contracts/chats/files";
import {
  CHAT_IMAGE_ACCEPT,
  ChatImageError,
  MAX_CHAT_ATTACHMENTS_PER_MESSAGE,
  readChatImage,
} from "@clanki/contracts/chats/images";
import type { UserMessageInput } from "@clanki/contracts/chats/types";
import { Button } from "@/components/ui/button";

type Pending = { id: string } & (
  | { type: "image"; image: UserMessageInput["images"][number] }
  | { type: "file"; file: UserMessageInput["files"][number] }
);

const readPending = async (
  file: File,
  fileTypes: readonly ChatFileMimeType[],
): Promise<Pending> => {
  const id = crypto.randomUUID();
  return file.type.startsWith("image/")
    ? { id, type: "image", image: await readChatImage(file) }
    : { id, type: "file", file: await readChatFile(file, fileTypes) };
};

type ChatComposerProps = {
  modelPicker: ReactNode;
  /** What the chosen AI can read, besides images. */
  fileTypes: readonly ChatFileMimeType[];
  /** A message that the user took back, to go on writing it. */
  returned: { text: string } | null;
  isSending: boolean;
  onSend: (
    message: UserMessageInput,
    callbacks: { onSent: () => void; onFailed: () => void },
  ) => void;
};

export function ChatComposer({
  modelPicker,
  fileTypes,
  returned,
  isSending,
  onSend,
}: ChatComposerProps) {
  const [input, setInput] = useState("");
  const [lastReturned, setLastReturned] = useState(returned);
  if (returned !== lastReturned) {
    setLastReturned(returned);
    if (returned && input.trim() === "") {
      setInput(returned.text);
    }
  }
  const [pending, setPending] = useState<Pending[]>([]);
  const [attachError, setAttachError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const canSend = (input.trim().length > 0 || pending.length > 0) && !isSending;

  const handleSelection = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])];
    event.target.value = "";
    const availableSlots = MAX_CHAT_ATTACHMENTS_PER_MESSAGE - pending.length;
    setAttachError(
      files.length > availableSlots
        ? `Only ${availableSlots} more file(s) can be added to this message.`
        : null,
    );

    const added: Pending[] = [];
    for (const file of files.slice(0, availableSlots)) {
      try {
        added.push(await readPending(file, fileTypes));
      } catch (readError) {
        setAttachError(
          readError instanceof ChatImageError || readError instanceof ChatFileError
            ? readError.message
            : `Could not read ${file.name}.`,
        );
      }
    }
    setPending((current) => [...current, ...added]);
  };

  const handleSubmit = (event: React.SubmitEvent) => {
    event.preventDefault();
    if (!canSend) {
      return;
    }
    setAttachError(null);
    const text = input.trim();
    setInput("");
    onSend(
      {
        text,
        images: pending.flatMap((item) => (item.type === "image" ? item.image : [])),
        files: pending.flatMap((item) => (item.type === "file" ? item.file : [])),
      },
      {
        onSent: () => {
          // It is back in the field when it seemed to fail. The user can have gone on writing.
          setInput((current) => (current.trim() === text ? "" : current));
          setPending((current) => current.filter((item) => !pending.includes(item)));
        },
        onFailed: () =>
          setInput((current) => [text, current].filter((part) => part.trim() !== "").join("\n\n")),
      },
    );
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-2">
      <ErrorAlert title="Could not attach the file" error={attachError} />

      <div className="rounded-4xl border border-control bg-card transition-colors has-[textarea:focus-visible]:border-ring has-[textarea:focus-visible]:ring-2 has-[textarea:focus-visible]:ring-ring">
        {pending.length > 0 ? (
          <div className="flex flex-wrap gap-2 px-4 pt-4">
            {pending.map((item) => (
              <div
                key={item.id}
                className="relative overflow-hidden rounded-xl border border-border"
              >
                {item.type === "image" ? (
                  <img
                    src={`data:${item.image.mimeType};base64,${item.image.data}`}
                    alt="Pending upload"
                    className="size-20 object-cover"
                  />
                ) : (
                  <div className="flex h-20 max-w-60 items-center gap-2 pr-9 pl-3 text-sm">
                    <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    <span className="truncate">{item.file.name}</span>
                  </div>
                )}
                <Button
                  size="icon-xs"
                  variant="secondary"
                  className="absolute top-1 right-1"
                  aria-label={item.type === "image" ? "Remove image" : `Remove ${item.file.name}`}
                  onClick={() =>
                    setPending((current) => current.filter(({ id }) => id !== item.id))
                  }
                >
                  <X className="size-3" aria-hidden />
                </Button>
              </div>
            ))}
          </div>
        ) : null}

        <textarea
          value={input}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            // Enter also ends a word in Japanese and other input methods.
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
          aria-label="Message"
          placeholder="Message Clanki…"
          enterKeyHint="send"
          rows={2}
          className="block field-sizing-content max-h-[40dvh] min-h-18 w-full resize-none bg-transparent px-4 pt-4 pb-2 text-base outline-none placeholder:text-muted-foreground md:text-[0.9375rem] pointer-coarse:text-base"
        />

        <div className="flex items-center gap-1 px-2 pb-2">
          <input
            ref={fileInputRef}
            type="file"
            accept={[CHAT_IMAGE_ACCEPT, ...fileTypes].join(",")}
            multiple
            hidden
            onChange={(event) => {
              void handleSelection(event);
            }}
          />
          <Button
            variant="ghost"
            size="icon"
            className="text-muted-foreground"
            disabled={isSending || pending.length >= MAX_CHAT_ATTACHMENTS_PER_MESSAGE}
            aria-label="Attach file"
            title="Attach file"
            onClick={() => fileInputRef.current?.click()}
          >
            <Paperclip aria-hidden />
          </Button>
          <div className="flex min-w-0 flex-1 justify-end">{modelPicker}</div>
          <Button
            type="submit"
            size="icon"
            className="rounded-full disabled:bg-secondary disabled:text-muted-foreground disabled:opacity-100"
            disabled={!canSend}
            aria-label="Send message"
            title="Send message"
          >
            <ArrowUp aria-hidden />
          </Button>
        </div>
      </div>
    </form>
  );
}
