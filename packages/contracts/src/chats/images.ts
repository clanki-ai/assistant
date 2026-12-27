import * as Base64 from "effect/encoding/Base64";
import * as Schema from "effect/Schema";

import { parseOrNull } from "../parse.ts";

const CHAT_IMAGE_MIME_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;

export const CHAT_IMAGE_ACCEPT = CHAT_IMAGE_MIME_TYPES.join(",");

export const MAX_CHAT_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_CHAT_IMAGES_PER_MESSAGE = 5;

export const chatImageMimeTypeSchema = Schema.Literals(CHAT_IMAGE_MIME_TYPES);

export class ChatImageError extends Error {}

function validateChatImageFile(file: File): typeof chatImageMimeTypeSchema.Type {
  const mimeType = parseOrNull(chatImageMimeTypeSchema, file.type);
  if (mimeType === null) {
    throw new ChatImageError("Only JPEG, PNG, WebP, and GIF images are supported.");
  }

  if (file.size > MAX_CHAT_IMAGE_BYTES) {
    throw new ChatImageError("Each image must be 5 MB or smaller.");
  }

  return mimeType;
}

/** The image as `userMessageSchema` takes it. */
export async function readChatImage(file: File) {
  const mimeType = validateChatImageFile(file);
  return { mimeType, data: Base64.encode(new Uint8Array(await file.arrayBuffer())) };
}
