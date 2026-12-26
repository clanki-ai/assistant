import { describe, expect, it } from "vite-plus/test";

import { getListColumns, toPieces } from "./row-display.ts";

const text = (name: string) => ({ name, type: "text" as const, required: false });
const integer = (name: string) => ({ name, type: "integer" as const, required: false });

describe("the columns of a list", () => {
  it("leaves out the text of a mail", () => {
    const columns = [integer("id"), text("body_text"), text("subject"), text("body_html")];
    expect(
      getListColumns([...columns, text("sender"), integer("size"), text("label")]),
    ).toStrictEqual({
      title: "subject",
      details: ["sender", "size"],
    });
  });

  it("has no title without a text column", () => {
    expect(getListColumns([integer("id"), integer("steps")])).toStrictEqual({
      title: undefined,
      details: ["steps"],
    });
  });
});

describe("the pieces of a long text", () => {
  it("keeps every character and stays low enough to draw", () => {
    const lines = Array.from({ length: 500 }, (_, index) => (index % 7 ? `line ${index}` : ""));
    const pieces = toPieces(lines.join("\r\n"));
    expect(pieces.join("\n")).toBe(lines.join("\n"));
    expect(Math.max(...pieces.map((piece) => piece.split("\n").length))).toBeLessThanOrEqual(40);

    const line = "😀".repeat(2500);
    expect(toPieces(line).join("")).toBe(line);
    expect(toPieces(line)).not.toContain("");
  });
});
