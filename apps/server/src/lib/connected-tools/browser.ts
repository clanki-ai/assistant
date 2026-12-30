import { READ_PAGE_TOOL, readPageSchema } from "@clanki/contracts/chats/read-page";
import { AppError } from "@clanki/contracts/errors";
import { BROWSER_SERVICE } from "@clanki/contracts/integrations/browser";
import { parseOrNull } from "@clanki/contracts/parse";
import { toToolInput } from "@clanki/contracts/tool-input";
import { pageSchema, readPage } from "@clanki/vm/read-page";
import * as Effect from "effect/Effect";

import type { ToolSource } from "./source.ts";

const { id: serverId, name: server } = BROWSER_SERVICE;

class InvalidPageCall extends AppError {
  readonly _tag = "InvalidPageCall";

  constructor() {
    super("This is not a page that Clanki can open.", "invalid_page_call", 400);
  }
}

/** An address can carry data away, so the owner approves the exact one with the automation. */
function checkInput({ address }: Record<string, unknown>): string | null {
  if (typeof address === "string" && address.includes("{{")) {
    return "input.address must be fixed text without templates, because the user approves the exact address once. Write out the whole address, and make an automation for each page";
  }
  return parseOrNull(readPageSchema, { address })
    ? null
    : "input.address must be a whole address, such as https://example.com/news";
}

const readPageTool = {
  server,
  description:
    "Open one web page and read its text, in a new browser without any sign-in. The address must be fixed text without templates, because the user approves the exact address with the automation. The text of the answer is the title and the text of the page, and the links are only in its output.",
  input: toToolInput(readPageSchema)["~standard"].jsonSchema.input(),
  output: toToolInput(pageSchema)["~standard"].jsonSchema.output(),
  checkInput,
};

/** Only for automations. A chat has a tool of its own, which asks first for some addresses. */
export const browserTools: ToolSource = {
  findByName: (_userId, name) =>
    Effect.succeed(name === READ_PAGE_TOOL ? { serverId, tool: name } : null),
  describe: (_userId, { tool }) => Effect.succeed(tool === READ_PAGE_TOOL ? readPageTool : null),
  call: Effect.fnUntraced(function* ({ tool, input }) {
    const parsed = tool === READ_PAGE_TOOL ? parseOrNull(readPageSchema, input) : null;
    if (!parsed) {
      return yield* Effect.fail(new InvalidPageCall());
    }
    // A step cannot be interrupted, and the time limit of a page and a stop of Clanki need that.
    const page = yield* Effect.interruptible(readPage(parsed.address));
    // Without the links, because this has to stay the same while the page does.
    return { text: `${page.title}\n\n${page.text}`.trim(), structured: page };
  }),
  // Reading a page twice does no harm.
  canCallAgain: () => true,
};
