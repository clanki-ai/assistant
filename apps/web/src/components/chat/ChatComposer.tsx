import { ArrowUp, Paperclip, Square, X } from "lucide-react";
import { useRef, useState } from "react";

import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import {
  CHAT_IMAGE_ACCEPT,
  ChatImageError,
  MAX_CHAT_IMAGES_PER_MESSAGE,
  readChatImage,
} from "@clanki/contracts/chats/images";
import type { UserMessageInput } from "@clanki/contracts/chats/types";
import { Button } from "@/components/ui/button";

import { ModelPicker } from "./ModelPicker.tsx";

type PendingImage = { id: string; image: UserMessageInput["images"][number] };

type ChatComposerProps = {
  /** The provider that a saved chat stays with. Null until it is known. */
  providerName?: string | null | undefined;
  isRunning: boolean;
  isSending: boolean;
  isStopping: boolean;
  /** Calls `onSent` once the server has the message, so that a failure does not lose it. */
  onSend: (message: UserMessageInput, onSent: () => void) => void;
  onStop: () => void;
};

export function ChatComposer({
  providerName,
  isRunning,
  isSending,
  isStopping,
  onSend,
  onStop,
}: ChatComposerProps) {
  const [input, setInput] = useState("");
  const [pendingImages, setPendingImages] = useState<PendingImage[]>([]);
  const [imageError, setImageError] = useState<string | null>(null);
  const [modelError, setModelError] = useState<Error | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const isBusy = isRunning || isSending;
  const canSend = (input.trim().length > 0 || pendingImages.length > 0) && !isBusy;

  const handleImageSelection = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])];
    event.target.value = "";
    if (files.length === 0) {
      return;
    }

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
    onSend({ text: input.trim(), images: pendingImages.map(({ image }) => image) }, () => {
      setInput("");
      setPendingImages([]);
    });
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-2">
      <ErrorAlert title="Could not attach the image" error={imageError} />
      <ErrorAlert title="Could not change the model" error={modelError} />

      <div className="rounded-4xl border border-border bg-card shadow-lg shadow-black/5 transition-colors focus-within:border-ring">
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
                  type="button"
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
          disabled={isBusy}
          className="block field-sizing-content max-h-[40dvh] min-h-18 w-full resize-none bg-transparent px-4 pt-4 pb-2 text-base outline-none placeholder:text-muted-foreground disabled:opacity-50 md:text-sm pointer-coarse:text-base"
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
            type="button"
            variant="ghost"
            size="icon"
            className="text-muted-foreground"
            disabled={isBusy || pendingImages.length >= MAX_CHAT_IMAGES_PER_MESSAGE}
            aria-label="Attach image"
            title="Attach image"
            onClick={() => fileInputRef.current?.click()}
          >
            <Paperclip aria-hidden />
          </Button>
          <div className="flex min-w-0 flex-1 justify-end">
            {providerName === null ? null : (
              <ModelPicker providerName={providerName} onErrorChange={setModelError} />
            )}
          </div>
          {isRunning ? (
            <Button
              type="button"
              size="icon"
              className="rounded-full"
              disabled={isStopping}
              onClick={onStop}
              aria-label="Stop"
              title="Stop"
            >
              <Square className="size-3.5 fill-current" aria-hidden />
            </Button>
          ) : (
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
          )}
        </div>
      </div>
    </form>
  );
}
