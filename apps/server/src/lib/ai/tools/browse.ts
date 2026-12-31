import {
  CLICK_TOOL,
  clickPlanSchema,
  clickSchema,
  FILL_TOOL,
  fillPlanSchema,
  fillSchema,
  LOOK_AT_PAGE_TOOL,
  OPEN_PAGE_TOOL,
  openPagePlanSchema,
  PRESS_KEY_TOOL,
  pressKeyPlanSchema,
  pressKeySchema,
  type Target,
} from "@clanki/contracts/chats/browse";
import { readPageSchema } from "@clanki/contracts/chats/read-page";
import { AppError } from "@clanki/contracts/errors";
import { jsonRecordSchema } from "@clanki/contracts/parse";
import { toToolInput } from "@clanki/contracts/tool-input";
import type { Db } from "@clanki/db/service";
import { Browsers } from "@clanki/vm/browser";
import { ActionImpossible } from "@clanki/vm/errors";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { definePlannedTool, defineTool } from "#/lib/agent-tools/define.ts";
import { untilAborted } from "#/lib/agent-tools/until-aborted.ts";
import { isApprovedWebsite } from "#/lib/approved-websites.ts";

import { asksForAddress } from "./read-page.ts";

class BrowsingStopped extends AppError {
  readonly _tag = "BrowsingStopped";

  constructor(message: string) {
    super(message, "browsing_stopped", 409);
  }
}

/** Until the turn ends, so that nothing still waits for its place in the browser after that. */
const beforeTurnEnd = <A, E, R>(turnEnd: AbortSignal, action: Effect.Effect<A, E, R>) =>
  untilAborted(
    turnEnd,
    action,
    () => new BrowsingStopped("The answer was stopped during this, so it can have happened."),
  );

const parseOpen = Schema.decodeUnknownSync(openPagePlanSchema);
const parseClick = Schema.decodeUnknownSync(clickPlanSchema);
const parsePress = Schema.decodeUnknownSync(pressKeyPlanSchema);

/**
 * The AI hears of no key: each chat and each background task has the browser that is named after it.
 * Everything that these give back is from a stranger, and can repeat what the AI typed. So it never
 * makes an address known, see `known-addresses.ts`.
 */
export const createBrowseTools = Effect.fnUntraced(function* (userId: string, chatId: string) {
  const services = yield* Effect.context<Db>();
  const asksForWebsite = ({ host }: Target) =>
    isApprovedWebsite(chatId, host).pipe(
      Effect.map((isApproved) => !isApproved),
      Effect.provideContext(services),
    );
  const inspect = (element: number) =>
    Browsers.use((browsers) => browsers.inspect(chatId, element));

  return [
    definePlannedTool({
      name: OPEN_PAGE_TOOL,
      description: `Open a web page in a browser that stays open, to use it with ${CLICK_TOOL}, ${FILL_TOOL} and ${PRESS_KEY_TOOL}. When you only want to read a page, use read_page. The browser has no sign-in anywhere, and the first time it can take a few minutes, because Clanki then downloads it.

- address: the whole address, exactly as you found it. The user has to approve an address that you made up or changed, because the website sees all of it.
- You get the page as text, with a line for each element: its number, [i] when it can surely be used, its role, its label in quotes, and the value of a field. The other tools take that number. A field or button without [i] often works too.
- You see one page at a time: opening another leaves this one, with all that was filled in. The browser closes when it is not used for 5 minutes, and then you have to open the page again.
- The page does not show what is in a frame of another page, nor a PDF. isCutOff says that there was more text, which you cannot reach. A website can open in English.`,
      inputSchema: toToolInput(readPageSchema),
      prepare: ({ address }) =>
        Effect.map(asksForAddress(userId, address), (asks) => ({
          address,
          host: URL.parse(address)?.host ?? "",
          isKnown: !asks,
        })),
      planSchema: toToolInput(openPagePlanSchema),
      needsApproval: (plan) => Effect.succeed(!parseOpen(plan).isKnown),
      run: ({ address }, turnEnd) =>
        untilAborted(
          turnEnd,
          Browsers.use((browsers) => browsers.open(chatId, address)),
          () => new BrowsingStopped("The page was not opened, because the answer was stopped."),
        ),
    }),
    defineTool({
      name: LOOK_AT_PAGE_TOOL,
      description:
        "See the page that is open in the browser as it is now, with what was filled in. For when something can have appeared later, or another tool says that the page changed. When it is still what you saw last, this waits up to 12 seconds for something new. Do this when a page that you opened misses what should be there, because some show it only after 10 seconds.",
      inputSchema: toToolInput(jsonRecordSchema),
      run: (_input, turnEnd) =>
        beforeTurnEnd(
          turnEnd,
          Browsers.use((browsers) => browsers.look(chatId)),
        ),
    }),
    definePlannedTool({
      name: CLICK_TOOL,
      description: `Click on one element of the open page, such as a button, a link, a checkbox, a radio button or a plain text. You get the page as it is after that. hasChanged says whether anything on it is different now. The user approves each website once.

- element: its number in the page that you got last.
- When a click on a row or another large element changes nothing, click on the text in it that says what to do, such as "Choose".
- A link that opens a new window opens in this browser instead. When the page asks "are you sure?" in a window of the browser, the answer is always no.`,
      inputSchema: toToolInput(clickSchema),
      prepare: ({ element }) => Effect.map(inspect(element), (target) => ({ target })),
      planSchema: toToolInput(clickPlanSchema),
      needsApproval: (plan) => asksForWebsite(parseClick(plan).target),
      run: ({ target }, turnEnd) =>
        beforeTurnEnd(
          turnEnd,
          Browsers.use((browsers) => browsers.click(chatId, target)),
        ),
    }),
    definePlannedTool({
      name: FILL_TOOL,
      description: `Fill in one or more fields of the open page. This replaces what is in them, and sends nothing yet, although a website can see what is typed. You get the page as it is after that. The user approves each call and sees every field with its text, so give all fields that you can fill in at once.

- element: the number of the field in the page that you got last. value: the whole text for it.
- For a dropdown (combobox), value is one of the texts in options=[…], exactly as it is there. The label has the names that a visitor sees, in the same order. Any other value empties the choice.
- A checkbox or a radio button needs ${CLICK_TOOL} instead.
- Look at the values in the page that you get, because a website can change or refuse them.`,
      inputSchema: toToolInput(fillSchema),
      prepare: Effect.fnUntraced(function* ({ fields }) {
        const planned = yield* Effect.forEach(fields, ({ element, value }) =>
          Effect.map(inspect(element), (target) => ({ target, value })),
        );
        // Nobody should approve what cannot work.
        const ticked = planned.find(
          ({ target: { role } }) => role === "checkbox" || role === "radio",
        );
        if (ticked) {
          return yield* Effect.fail(
            new ActionImpossible(
              `Nothing was filled in: element ${ticked.target.element} is a ${ticked.target.role}, which needs ${CLICK_TOOL}.`,
            ),
          );
        }
        return { fields: planned };
      }),
      planSchema: toToolInput(fillPlanSchema),
      run: ({ fields }, turnEnd) =>
        beforeTurnEnd(
          turnEnd,
          Browsers.use((browsers) => browsers.fill(chatId, fields)),
        ),
    }),
    definePlannedTool({
      name: PRESS_KEY_TOOL,
      description: `Press one key in an element of the open page, such as Enter in a search field without a button, or an arrow in a list. It cannot type text: use ${FILL_TOOL} for that. You get the page as it is after that, and hasChanged as with ${CLICK_TOOL}. The user approves each website once.

- element: its number in the page that you got last.`,
      inputSchema: toToolInput(pressKeySchema),
      prepare: ({ element, key }) => Effect.map(inspect(element), (target) => ({ target, key })),
      planSchema: toToolInput(pressKeyPlanSchema),
      needsApproval: (plan) => asksForWebsite(parsePress(plan).target),
      run: ({ target, key }, turnEnd) =>
        beforeTurnEnd(
          turnEnd,
          Browsers.use((browsers) => browsers.press(chatId, target, key)),
        ),
    }),
  ];
});
