import { READ_PAGE_TOOL, readPageSchema } from "@clanki/contracts/chats/read-page";
import { AppError } from "@clanki/contracts/errors";
import { BROWSER_SERVICE, readRowAddress } from "@clanki/contracts/integrations/browser";
import { parseOrNull } from "@clanki/contracts/parse";
import { toToolInput } from "@clanki/contracts/tool-input";
import { pageSchema, readPage } from "@clanki/vm/read-page";
import * as Effect from "effect/Effect";

import type { ToolSource } from "./source.ts";

const { id: serverId, name: server } = BROWSER_SERVICE;

class NoWebAddress extends AppError {
  readonly _tag = "NoWebAddress";

  constructor() {
    super("There is no web address to open.", "no_web_address", 400);
  }
}

/**
 * An address can carry data away. So the owner approves the exact one with the automation, or a
 * column to take it from. The AI of a chat cannot put data in a row, because it only reads rows:
 * integrations write them, and the automations that the owner approved.
 */
function checkInput({ address }: Record<string, unknown>): string | null {
  if (typeof address === "string" && address.includes("{{")) {
    return readRowAddress(address) === null
      ? "input.address must be one of two things: the whole address as fixed text, or exactly one column of the row that starts the automation or of its forEach, such as {{trigger.row.link}} or {{each.row.link}}, with nothing before or after it"
      : null;
  }
  return parseOrNull(readPageSchema, { address })
    ? null
    : "input.address must be a whole address, such as https://example.com/news";
}

const readPageTool = {
  server,
  description:
    "Open one web page and read its text, in a new browser without any sign-in. The address is either the whole address as fixed text, or exactly one column of the row that starts the automation or of its forEach, such as {{trigger.row.link}} or {{each.row.link}}, with nothing before or after it. No other templates work, because the user approves which addresses are opened. A row without a whole web address in that column makes the run fail. The text of the answer is the title and the text of the page, and the links are only in its output.",
  input: toToolInput(readPageSchema)["~standard"].jsonSchema.input(),
  output: toToolInput(pageSchema)["~standard"].jsonSchema.output(),
  checkInput,
};

/** Only for automations. A chat has a tool of its own, which asks first for some addresses. */
export const browserTools: ToolSource = {
  findByName: (_userId, name) =>
    Effect.succeed(name === READ_PAGE_TOOL ? { serverId, tool: name } : null),
  describe: (_userId, { tool }) => Effect.succeed(tool === READ_PAGE_TOOL ? readPageTool : null),
  call: Effect.fnUntraced(function* ({ input }) {
    const parsed = parseOrNull(readPageSchema, input);
    if (!parsed) {
      return yield* Effect.fail(new NoWebAddress());
    }
    // A step cannot be interrupted, and the time limit of a page and a stop of Clanki need that.
    const page = yield* Effect.interruptible(readPage(parsed.address));
    // Without the links, because this has to stay the same while the page does.
    return { text: `${page.title}\n\n${page.text}`.trim(), structured: page };
  }),
  // Reading a page twice does no harm, but the row keeps what it has.
  canCallAgain: (error) => !(error instanceof NoWebAddress),
};
