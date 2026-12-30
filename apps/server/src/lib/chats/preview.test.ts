import { expect, it } from "vite-plus/test";

import { previewAnswer } from "./preview.ts";

const text = (value: string) => ({ type: "text" as const, text: value });

it("shows the last text of an answer without its Markdown", () => {
  const answer = [
    "## Today",
    "You have **two** meetings, see [the agenda](https://example.com/a).",
    "- `10:00` Dentist\n- 14:00 snake_case",
    "| Day | Rain |\n| --- | --- |\n| Monday | 2 mm |",
  ].join("\n\n");

  expect(previewAnswer([text("Let me look."), text(answer), text(" ")])).toBe(
    [
      "Today",
      "You have two meetings, see the agenda.",
      "• 10:00 Dentist",
      "• 14:00 snake_case",
      "Day · Rain",
      "Monday · 2 mm",
    ].join("\n"),
  );
});
