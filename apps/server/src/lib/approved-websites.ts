import {
  CLICK_TOOL,
  FILL_TOOL,
  OPEN_PAGE_TOOL,
  PRESS_KEY_TOOL,
} from "@clanki/contracts/chats/browse";
import { chatToolCalls } from "@clanki/db/schema";
import { query } from "@clanki/db/service";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import * as Effect from "effect/Effect";

const read = (path: string) => sql`json_extract(${chatToolCalls.input}, ${path})`;

/** What the card names as the website, which is that of the first field when several are filled in. */
const HOST = sql`coalesce(${read("$.host")}, ${read("$.target.host")}, ${read("$.fields[0].target.host")})`;

/** A website often sends its visitors from one to the other. */
const withoutWww = (host: string) => host.replace(/^www\./, "");

/**
 * Whether the AI may click and press keys on this website without asking. A page can show a keyboard
 * of its own, on which clicks would type something private without the approval that `fill` needs. So
 * the user approves each website once in a chat, and a background task is a chat of its own.
 *
 * A call that went past its approval is the proof of it: the first click on a website always asked. An
 * address that was opened without asking proves nothing. An approval of a website never covers the next
 * address that the AI writes for it, which can hold as much as a field.
 */
export const isApprovedWebsite = (chatId: string, host: string) =>
  // A page without a website, such as one that a script made, would stand for all others.
  host === ""
    ? Effect.succeed(false)
    : query((db) =>
        db
          .select({ callId: chatToolCalls.callId })
          .from(chatToolCalls)
          .where(
            and(
              eq(chatToolCalls.chatId, chatId),
              or(
                inArray(chatToolCalls.name, [CLICK_TOOL, FILL_TOOL, PRESS_KEY_TOOL]),
                and(eq(chatToolCalls.name, OPEN_PAGE_TOOL), eq(read("$.isKnown"), 0)),
              ),
              // Not "cancelled", which a call can also be while it still waits for the user.
              inArray(chatToolCalls.state, ["ready", "running", "finished", "failed"]),
              inArray(HOST, [withoutWww(host), `www.${withoutWww(host)}`]),
            ),
          )
          .limit(1),
      ).pipe(Effect.map((approved) => approved.length > 0));
