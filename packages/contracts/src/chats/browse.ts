/** The tools with which the AI of a chat uses a browser. An element is always the number in the page. */
import * as Schema from "effect/Schema";

import { positiveIntSchema } from "../schema.ts";
import { readPageSchema } from "./read-page.ts";

export const OPEN_PAGE_TOOL = "open_page";
export const LOOK_AT_PAGE_TOOL = "look_at_page";
export const CLICK_TOOL = "click";
export const FILL_TOOL = "fill";
export const PRESS_KEY_TOOL = "press_key";
export const BROWSE_TOOLS: readonly string[] = [
  OPEN_PAGE_TOOL,
  LOOK_AT_PAGE_TOOL,
  CLICK_TOOL,
  FILL_TOOL,
  PRESS_KEY_TOOL,
];

/**
 * What an element was when it was inspected. Every action needs one, and fails when the page or the
 * element is different by then.
 */
const targetSchema = Schema.Struct({
  /** A new browser starts counting its elements again. */
  browser: Schema.String,
  element: positiveIntSchema,
  address: Schema.String,
  /** The website of the page. */
  host: Schema.String,
  role: Schema.String,
  /** As the page names it, so from a stranger. Empty without a name. */
  label: Schema.String,
  /** The closest texts before and after an element without a name, to know it by. */
  nearby: Schema.Array(Schema.String),
});
export type Target = typeof targetSchema.Type;

/** Lightpanda types any other name as text, so only these may reach it. */
export const keySchema = Schema.Literals([
  "Enter",
  "Tab",
  "Escape",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
]);
export type Key = typeof keySchema.Type;

export const clickSchema = Schema.Struct({ element: positiveIntSchema });
export const pressKeySchema = Schema.Struct({ element: positiveIntSchema, key: keySchema });
export const fillSchema = Schema.Struct({
  fields: Schema.Array(Schema.Struct({ element: positiveIntSchema, value: Schema.String })).check(
    Schema.isMinLength(1),
  ),
});

/** What the user approves, and exactly what then happens. */
export const openPagePlanSchema = Schema.Struct({
  ...readPageSchema.fields,
  host: Schema.String,
  /** Whether someone else than the AI wrote the address. Only then nobody has to approve it. */
  isKnown: Schema.Boolean,
});
export const clickPlanSchema = Schema.Struct({ target: targetSchema });
export const pressKeyPlanSchema = Schema.Struct({ target: targetSchema, key: keySchema });
export const fillPlanSchema = Schema.Struct({
  fields: Schema.Array(Schema.Struct({ target: targetSchema, value: Schema.String })).check(
    Schema.isMinLength(1),
  ),
});
export type OpenPagePlan = typeof openPagePlanSchema.Type;
export type ClickPlan = typeof clickPlanSchema.Type;
export type PressKeyPlan = typeof pressKeyPlanSchema.Type;
export type FillPlan = typeof fillPlanSchema.Type;
