import type { ChatPart, storedPartSchema } from "@clanki/contracts/chats/types";

export const readText = (parts: ReadonlyArray<typeof storedPartSchema.Type | ChatPart>) =>
  parts
    .flatMap((part) => (part.type === "text" && part.text.trim() !== "" ? [part.text.trim()] : []))
    .join("\n\n");
