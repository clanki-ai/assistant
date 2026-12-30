import { File } from "expo-file-system";

import { type ChatFileMimeType, readChatFile } from "@clanki/contracts/chats/files";
import type { UserMessageInput } from "@clanki/contracts/chats/types";

export type PickedFile = { id: string; file: UserMessageInput["files"][number] };

/** From the Files app. Offers images as well, because every AI can see those. */
export async function pickFiles(fileTypes: readonly ChatFileMimeType[]): Promise<File[]> {
  const { result } = await File.pickFileAsync({
    multipleFiles: true,
    mimeTypes: ["image/*", ...fileTypes],
  });
  return result ?? [];
}

export const isImage = ({ type }: File) => type.startsWith("image/");

export async function readFile(
  file: File,
  fileTypes: readonly ChatFileMimeType[],
): Promise<PickedFile> {
  // The picker offers all kinds of plain text, such as Markdown, which have types of their own.
  const type = file.type === "application/pdf" ? file.type : "text/plain";
  const { name, size } = file;
  const arrayBuffer = () => file.arrayBuffer();
  return { id: file.uri, file: await readChatFile({ name, size, type, arrayBuffer }, fileTypes) };
}
