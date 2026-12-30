import { ArrowUp, Paperclip, Square, X } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";

import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import {
  CHAT_IMAGE_ACCEPT,
  ChatImageError,
  MAX_CHAT_IMAGES_PER_MESSAGE,
  readChatImage,
} from "@clanki/contracts/chats/images";
import type { UserMessageInput } from "@clanki/contracts/chats/types";
import { Button } from "@/components/ui/button";

type PendingImage = { id: string; image: UserMessageInput["images"][number] };

type ChatComposerProps = {
  modelPicker: ReactNode;
  /** A message that the user took back, to go on writing it. */
  returned: { text: string } | null;
  isRunning: boolean;
  isSending: boolean;
  isStopping: boolean;
  onSend: (message: UserMessageInput, onSent: () => void) => void;
  onStop: () => void;
};

export function ChatComposer({
  modelPicker,
  returned,
  isRunning,
  isSending,
  isStopping,
  onSend,
  onStop,
}: ChatComposerProps) {
  const [input, setInput] = useState("");
  const [lastReturned, setLastReturned] = useState(returned);
  if (returned !== lastReturned) {
    setLastReturned(returned);
    if (returned && input.trim() === "") {
      setInput(returned.text);
    }
  }
  const [pendingImages, setPendingImages] = useState<PendingImage[]>([]);
  const [imageError, setImageError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const canSend = (input.trim().length > 0 || pendingImages.length > 0) && !isSending;

  const handleImageSelection = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])];
    event.target.value = "";
    const availableSlots = MAX_CHAT_IMAGES_PER_MESSAGE - pendingImages.length;
    setImageError(
      files.length > availableSlots
        ? `Only ${availableSlots} more image(s) can be added to this message.`
        : null,
    );

    const added: PendingImage[] = [];
    for (const file of files.slice(0, availableSlots)) {
      try {
        added.push({ id: crypto.randomUUID(), image: await readChatImage(file) });
      } catch (readError) {
        setImageError(
          readError instanceof ChatImageError
            ? readError.message
            : "Could not read the selected image.",
        );
      }
    }
    setPendingImages((current) => [...current, ...added]);
  };

  const handleSubmit = (event: React.SubmitEvent) => {
    event.preventDefault();
    if (!canSend) {
      return;
    }
    setImageError(null);
    const text = input.trim();
    onSend({ text, images: pendingImages.map(({ image }) => image) }, () => {
      // It can seem to fail first, and then the user can have gone on writing.
      setInput((current) => (current.trim() === text ? "" : current));
      setPendingImages((current) => current.filter((image) => !pendingImages.includes(image)));
    });
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-2">
      <ErrorAlert title="Could not attach the image" error={imageError} />

      <div className="rounded-4xl border border-ring/50 bg-card transition-colors has-[textarea:focus-visible]:border-ring has-[textarea:focus-visible]:ring-1 has-[textarea:focus-visible]:ring-ring">
        {pendingImages.length > 0 ? (
          <div className="flex flex-wrap gap-2 px-4 pt-4">
            {pendingImages.map(({ id, image }) => (
              <div key={id} className="relative overflow-hidden rounded-xl border border-border">
                <img
                  src={`data:${image.mimeType};base64,${image.data}`}
                  alt="Pending upload"
                  className="size-20 object-cover"
                />
                <Button
                  size="icon-xs"
                  variant="secondary"
                  className="absolute top-1 right-1"
                  aria-label="Remove image"
                  onClick={() =>
                    setPendingImages((current) => current.filter((item) => item.id !== id))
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
          // Not disabled, which would take the focus away from a user who goes on typing.
          readOnly={isSending}
          className="block field-sizing-content max-h-[40dvh] min-h-18 w-full resize-none bg-transparent px-4 pt-4 pb-2 text-base outline-none placeholder:text-muted-foreground read-only:opacity-50 md:text-[0.9375rem] pointer-coarse:text-base"
        />

        <div className="flex items-center gap-1 px-2 pb-2">
          <input
            ref={fileInputRef}
            type="file"
            accept={CHAT_IMAGE_ACCEPT}
            multiple
            hidden
            onChange={(event) => {
              void handleImageSelection(event);
            }}
          />
          <Button
            variant="ghost"
            size="icon"
            className="text-muted-foreground"
            disabled={isSending || pendingImages.length >= MAX_CHAT_IMAGES_PER_MESSAGE}
            aria-label="Attach image"
            title="Attach image"
            onClick={() => fileInputRef.current?.click()}
          >
            <Paperclip aria-hidden />
          </Button>
          <div className="flex min-w-0 flex-1 justify-end">{modelPicker}</div>
          {isRunning ? (
            <Button
              size="icon"
              variant="secondary"
              className="rounded-full"
              disabled={isStopping}
              onClick={onStop}
              aria-label="Stop"
              title="Stop"
            >
              <Square className="size-3.5 fill-current" aria-hidden />
            </Button>
          ) : null}
          <Button
            type="submit"
            size="icon"
            className="rounded-full"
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
