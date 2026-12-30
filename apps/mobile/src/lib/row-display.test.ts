import { describe, expect, it } from "vite-plus/test";

import { describeRow, formatNumber, getListColumns, toPieces } from "./row-display.ts";

const shape = { required: false, target: null };
const text = (name: string) => ({ ...shape, name, type: "text" as const });
const integer = (name: string) => ({ ...shape, name, type: "integer" as const });

describe("the columns of a list", () => {
  it("leaves out the text of a mail", () => {
    const columns = [text("body_text"), text("subject"), text("body_html")];
    expect(
      getListColumns([...columns, text("sender"), integer("size"), text("label")]),
    ).toStrictEqual({
      title: "subject",
      number: integer("size"),
      details: [text("sender"), text("label")],
    });
  });

  it("has no title without a text column", () => {
    expect(getListColumns([integer("steps")])).toStrictEqual({
      title: undefined,
      number: integer("steps"),
      details: [],
    });
  });

  it("never compares rows by the number of a linked row", () => {
    const link = { ...integer("made_by_id"), target: "maker" };
    expect(getListColumns([text("name"), link]).number).toBeUndefined();
  });

  it("never compares rows by a time", () => {
    expect(getListColumns([text("name"), integer("sent_at")]).number).toBeUndefined();
  });
});

it("gives numbers the decimals of the list, and leaves a number without them as it is", () => {
  const amount = { name: "amount", type: "real" as const, target: null };
  expect(formatNumber({ amount: 72.4 }, amount, 2, undefined)).toBe(
    (72.4).toLocaleString(undefined, { minimumFractionDigits: 2 }),
  );
  expect(formatNumber({ amount: null }, amount, 2, undefined)).toBeNull();
  // It can be a year.
  expect(
    formatNumber({ year: 2026 }, { ...amount, name: "year", type: "integer" }, null, undefined),
  ).toBe("2026");
});

it("names a column only where its value says nothing by itself", () => {
  const columns = [
    { ...text("category"), label: "Category" },
    { ...text("shop"), label: "Shop" },
    { ...shape, name: "is_shared", type: "boolean" as const, label: "Shared" },
  ];
  expect(
    describeRow({ category: "Gifts", shop: "", is_shared: 0 }, columns, undefined),
  ).toStrictEqual(["Gifts", "Shared: No"]);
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
