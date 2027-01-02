import { toReadableName } from "@clanki/contracts/names";
import type { AutomationStep } from "@clanki/contracts/automations/types";
import { BROWSER_SERVICE } from "@clanki/contracts/integrations/browser";

/** Has the full reason, for the assistant. */
export const formatStepFailure = ({ key, type }: AutomationStep, reason: string) =>
  `automation step "${key}" (${type}) failed: ${reason}`;

const STEP_FAILURE = /^automation step "([^"]+)" \(\w+\) failed: (.*)$/s;

/** The first pattern that is in the reason decides. */
type Explanations = ReadonlyArray<readonly [pattern: RegExp, text: string]>;

const AI_FAILURES: Explanations = [
  [/sign-in|not signed in/i, "The AI is not signed in. Sign in again in Settings, under AI"],
  [/reached its usage limit/, "Your AI plan reached its usage limit"],
  [/entity_row/, "A row that the AI has to read does not exist"],
  [/^output\b|requested shape/, "The AI did not give the answer that this step asks for"],
];

const SERVICE_FAILURES: Explanations = [
  [
    /app-specific password/,
    "iCloud does not accept the password any more. Enter a new one in Settings, under Connections",
  ],
  [/has guests/, "The event has guests. Apple may mail them, so Clanki leaves such an event alone"],
  [/changed somewhere else/, "The event was changed somewhere else in the meantime"],
  [/did not accept this change/, "iCloud did not accept this. Maybe the calendar can only be read"],
  [/not in your calendars any more/, "The event does not exist any more"],
  [/not connected any more/, "The service that it uses is not connected any more"],
  [
    /access to this server has ended/,
    "The access to the service has ended. Sign in again in Settings, under Connections",
  ],
  [
    /input\.calendar must be one of/,
    "The calendar is turned off in Settings, under Connections, or does not exist any more",
  ],
  [/was not called/, "The service was not used, because the data did not fit"],
  [/ran, but its answer/, "The service did its work, but gave an answer that does not fit"],
  [
    /may (still )?have taken effect/,
    "The service did not confirm that this worked. It may have worked, so look there first",
  ],
  [/could not reach|too long to answer/, "The service could not be reached"],
];

const PAGE_FAILURES: Explanations = [
  [/input\.address is missing|no web address/, "The item has no web address to open"],
  [/no website at this address/, "There is no website at this address"],
  [/a file to download/, "This address gives a file to download, and not a page to read"],
  [/shows no text/, "The page opened, but shows no text"],
  [
    /kind of computer|needs macOS|virtual machine \(/,
    "The computer that runs Clanki cannot open web pages",
  ],
];

const explain = (explanations: Explanations, reason: string) =>
  explanations.find(([pattern]) => pattern.test(reason))?.[1];

function explainWebhook(url: string, reason: string): string {
  const { host } = new URL(url);
  if (reason.startsWith("Webhook failed with status")) {
    return `${host} did not accept the data`;
  }
  return reason.startsWith("Webhook did not answer")
    ? `${host} did not answer in time`
    : `${host} could not be reached`;
}

function explainStep(step: AutomationStep, reason: string): string {
  switch (step.type) {
    case "webhook":
      return explainWebhook(step.url, reason);
    case "run_agent":
      return explain(AI_FAILURES, reason) ?? "The AI could not answer";
    case "start_task":
      return "The background task could not be started";
    case "call_tool":
      if (step.serverId === BROWSER_SERVICE.id) {
        return explain(PAGE_FAILURES, reason) ?? "The page could not be opened";
      }
      return explain(SERVICE_FAILURES, reason) ?? "The service could not do this";
    case "use_website":
      return explain([...PAGE_FAILURES, ...AI_FAILURES], reason) ?? "The website could not be used";
    case "send_notification":
      return reason.includes("has no text")
        ? "The notification had no text"
        : "The notification could not be sent";
    default: {
      const table = `“${toReadableName(step.entity)}”`;
      if (/^Row with id \d+ not found|^Invalid row id/.test(reason)) {
        return `The row to change in ${table} does not exist`;
      }
      return reason.includes("to match on")
        ? `There was nothing to find the row in ${table} with`
        : `The row could not be saved in ${table}`;
    }
  }
}

/** For the user. Reads the saved text, so that it also explains the runs from before it existed. */
export function describeRunFailure(steps: readonly AutomationStep[], error: string): string {
  const [, key, reason = ""] = STEP_FAILURE.exec(error) ?? [];
  const index = steps.findIndex((step) => step.key === key);
  const step = steps[index];
  return step
    ? `Step ${index + 1} failed: ${explainStep(step, reason)}.`
    : "Something went wrong in Clanki. Ask in a chat why this run failed.";
}
