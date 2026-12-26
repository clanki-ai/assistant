import { z } from "zod";

export const CHAT_IMAGE_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
] as const;

export const CHAT_IMAGE_ACCEPT = CHAT_IMAGE_MIME_TYPES.join(",");

export const MAX_CHAT_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_CHAT_IMAGES_PER_MESSAGE = 5;

const chatImageMimeTypeSchema = z.enum(CHAT_IMAGE_MIME_TYPES);

export class ChatImageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ChatImageError";
  }
}

function validateChatImageFile(file: File): z.infer<typeof chatImageMimeTypeSchema> {
  const mimeTypeResult = chatImageMimeTypeSchema.safeParse(file.type);
  if (!mimeTypeResult.success) {
    throw new ChatImageError("Only JPEG, PNG, WebP, and GIF images are supported.");
  }

  if (file.size > MAX_CHAT_IMAGE_BYTES) {
    throw new ChatImageError("Each image must be 5 MB or smaller.");
  }

  return mimeTypeResult.data;
}

function arrayBufferToBase64(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;

  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCodePoint(...bytes.subarray(index, index + chunkSize));
  }

  return btoa(binary);
}

/** The image as `userMessageSchema` takes it. */
export async function readChatImage(file: File) {
  const mimeType = validateChatImageFile(file);
  return { mimeType, data: arrayBufferToBase64(await file.arrayBuffer()) };
}
