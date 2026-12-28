import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { withDefault } from "../schema.ts";

/** The AI picks by these names. Each device draws them with the symbols that it has. */
const APP_SYMBOLS = [
  "app",
  "money",
  "card",
  "wallet",
  "bank",
  "receipt",
  "chart",
  "trend",
  "cart",
  "bag",
  "gift",
  "tag",
  "package",
  "truck",
  "mail",
  "chat",
  "phone",
  "person",
  "people",
  "calendar",
  "clock",
  "bell",
  "checklist",
  "check",
  "file",
  "folder",
  "book",
  "school",
  "work",
  "news",
  "idea",
  "computer",
  "code",
  "tools",
  "food",
  "cooking",
  "coffee",
  "wine",
  "cake",
  "home",
  "bed",
  "sofa",
  "plant",
  "tree",
  "pet",
  "car",
  "bike",
  "train",
  "plane",
  "suitcase",
  "map",
  "place",
  "globe",
  "mountain",
  "sun",
  "rain",
  "moon",
  "heart",
  "medicine",
  "doctor",
  "fitness",
  "trophy",
  "game",
  "music",
  "film",
  "tv",
  "camera",
  "photo",
  "art",
  "ticket",
  "star",
  "energy",
  "water",
  "key",
  "shield",
] as const;

const APP_COLORS = ["gray", "red", "orange", "green", "teal", "blue", "purple", "pink"] as const;

export const appIconSchema = Schema.Struct({
  symbol: Schema.Literals(APP_SYMBOLS),
  color: Schema.Literals(APP_COLORS),
});

export type AppIcon = typeof appIconSchema.Type;
export type AppSymbol = AppIcon["symbol"];

/** Behind a white symbol, in light and dark. */
export const APP_COLOR_VALUES: Record<AppIcon["color"], string> = {
  gray: "#6b7280",
  red: "#d13c3c",
  orange: "#d9632b",
  green: "#2f8f64",
  teal: "#16858f",
  blue: "#3b72d9",
  purple: "#7a54c7",
  pink: "#c9437f",
};

export const PLAIN_ICON: AppIcon = { symbol: "app", color: "gray" };

/** Plain for an app without an icon, or with one that this version of the phone app does not know. */
export const shownAppIconSchema = withDefault(
  appIconSchema.pipe(Schema.catchDecoding(() => Effect.succeed(Option.some(PLAIN_ICON)))),
  PLAIN_ICON,
);
