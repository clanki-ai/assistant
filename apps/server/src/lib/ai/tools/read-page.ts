import { READ_PAGE_TOOL, readPageSchema } from "@clanki/contracts/chats/read-page";
import { AppError } from "@clanki/contracts/errors";
import { toToolInput } from "@clanki/contracts/tool-input";
import type { EntityQueries } from "@clanki/db/entity-queries";
import type { Db } from "@clanki/db/service";
import { readPage } from "@clanki/vm/read-page";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { defineTool } from "#/lib/agent-tools/define.ts";
import { untilAborted } from "#/lib/agent-tools/until-aborted.ts";
import { isKnownAddress } from "#/lib/known-addresses.ts";

class ReadingStopped extends AppError {
  readonly _tag = "ReadingStopped";

  constructor() {
    super("The page was not read, because the answer was stopped.", "reading_stopped", 409);
  }
}

const parseInput = Schema.decodeUnknownSync(readPageSchema);

/** Whether the user has to approve an address, for every tool that takes one. */
export const asksForAddress = (userId: string, address: string) =>
  isKnownAddress(userId, address).pipe(
    Effect.map((isKnown) => !isKnown),
    // The rows could not be searched in time, so the user decides.
    Effect.catchTag(["QueryTooSlow", "TooManyQueries"], () => Effect.succeed(true)),
    Effect.orDie,
  );

export const createReadPageTool = Effect.fnUntraced(function* (userId: string) {
  const services = yield* Effect.context<Db | EntityQueries>();
  return defineTool({
    name: READ_PAGE_TOOL,
    description: `Open one web page and read its text, such as a tracking page or an article. It is opened in a new browser without any sign-in, so a page that asks to sign in cannot be read. You cannot click or fill in anything on it: open_page can. The first time this can take a few minutes, because Clanki then downloads that browser.

- address: the whole address, exactly as you found it in what the user wrote, a mail, a row, a search result or another page. Then it opens at once. When a mail has it in HTML, write &amp; as &. The user has to approve an address that you made up or changed, because the website sees all of it.
- You get the text that a visitor sees, cut off when it is long, and the links on the page. address in the answer is where the page ended up.`,
    inputSchema: toToolInput(readPageSchema),
    needsApproval: (input) =>
      Effect.provideContext(asksForAddress(userId, parseInput(input).address), services),
    run: ({ address }, turnEnd) =>
      untilAborted(turnEnd, readPage(address), () => new ReadingStopped()),
  });
});
