/**
 * All that can happen to a tool call. It begins as `waiting`, or as `ready` when it needs no approval.
 * Nothing leads back, so it runs at most once. A web search is `finished` from the start, because the
 * vendor runs it.
 */
export type ToolCallStep =
  /** The user approved it. */
  | [from: "waiting", to: "ready"]
  /** The user declined it. */
  | [from: "waiting", to: "denied"]
  /** The answer ended before the user decided. */
  | [from: "waiting", to: "cancelled"]
  /** The tool is about to begin. */
  | [from: "ready", to: "running"]
  /** The answer ended before that. */
  | [from: "ready", to: "cancelled"]
  | [from: "running", to: "finished"]
  /** Also when the answer or the server ended first. It may still have taken effect. */
  | [from: "running", to: "failed"]
  /** The answer ended while this was saved, so the tool did not begin after all. */
  | [from: "running", to: "cancelled"];

/**
 * All that can happen to a question, which begins as `waiting`. Its record is among those of the tool
 * calls, but no step of it makes a call run. The apps know `finished` as `answered`.
 */
export type QuestionStep =
  /** The user answered it, and the AI goes on with that. */
  | [from: "waiting", to: "finished"]
  /** The user wrote something else, so the AI goes on without an answer. */
  | [from: "waiting", to: "open"]
  /** The answer that asked it ended in another way. */
  | [from: "waiting", to: "cancelled"]
  /** The user answered it later, which the AI gets as a message. */
  | [from: "open", to: "finished"]
  /** The AI asked something new, or another provider took over. */
  | [from: "open", to: "cancelled"]
  /** That happened because of the late answer, or just before it was saved. */
  | [from: "cancelled", to: "finished"];

/** What the end of an answer, or of the server, makes of what is still busy in it. */
export const CLOSED_AS = {
  waiting: "cancelled",
  ready: "cancelled",
  running: "failed",
} as const;

export const isBusy = (state: string): state is keyof typeof CLOSED_AS =>
  Object.hasOwn(CLOSED_AS, state);
