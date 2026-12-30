import { randomBytes } from "node:crypto";

const TAG = "outside_content";

/** How Clanki and the vendors mark their own text in a message. The `\\n` is for text in JSON. */
const LOOKALIKES =
  /<(?=(?:[\s/]|\\[nrt])*(?:outside_content|task_report|notes|brief|handover|instructions|system)\b)|\[(?=\s*note from clanki\b)/gi;

/** As long as before, so that a result that fits still fits. */
export const neutralize = (text: string): string => text.replaceAll(LOOKALIKES, "(");

/** What goes around content from outside. The content cannot know the id, so it cannot end this. */
export function createFence(): { start: string; end: string } {
  const id = randomBytes(8).toString("hex");
  return { start: `<${TAG} id="${id}">`, end: `</${TAG} id="${id}">` };
}

/** The system prompt tells the model what this means. */
export function fence(text: string): string {
  const { start, end } = createFence();
  return `${start}\n${neutralize(text)}\n${end}`;
}
