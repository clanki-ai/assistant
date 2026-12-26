import { buildPath } from "@clanki/contracts/api/contract";
import { chatImageApi } from "@clanki/contracts/api/endpoints";
import type { Session } from "#/lib/session.ts";

/** What an image needs to load. The session goes only to the server that it is of. */
export const chatImageSource = ({ origin, token }: Session, chatId: string, imageId: string) => ({
  uri: `${origin}${buildPath(chatImageApi.path, { chatId, imageId })}`,
  headers: { authorization: `Bearer ${token}` },
});
