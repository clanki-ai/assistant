import * as Base64 from "effect/encoding/Base64";
import * as Schema from "effect/Schema";

import { parseOrNull } from "../parse.ts";

/** What a provider can take as it is. Which of these it takes is up to the provider. */
export const chatFileMimeTypeSchema = Schema.Literals(["application/pdf", "text/plain"]);
export type ChatFileMimeType = typeof chatFileMimeTypeSchema.Type;

export const MAX_CHAT_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_CHAT_FILE_NAME = 255;

export class ChatFileError extends Error {}

/** For what is not an image. */
export async function readChatFile(
  file: Pick<File, "name" | "type" | "size" | "arrayBuffer">,
  accepted: readonly ChatFileMimeType[],
) {
  const mimeType = parseOrNull(chatFileMimeTypeSchema, file.type);
  if (mimeType === null || !accepted.includes(mimeType)) {
    throw new ChatFileError(`The AI you chose cannot read ${file.name}.`);
  }
  if (file.size > MAX_CHAT_FILE_BYTES) {
    throw new ChatFileError(`${file.name} is larger than 5 MB.`);
  }
  const data = Base64.encode(new Uint8Array(await file.arrayBuffer()));
  return { name: file.name.slice(0, MAX_CHAT_FILE_NAME), mimeType, data };
}
