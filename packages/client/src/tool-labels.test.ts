import { expect, it } from "vite-plus/test";

import { getToolLabels } from "./tool-labels.ts";

const getLabels = (...names: string[]) => [...getToolLabels(names).values()];

it("writes the names of tools as words", () => {
  expect(getLabels("search_pages", "notion-create-page", "listIssues", "export_PDF")).toStrictEqual(
    ["Search pages", "Notion create page", "List Issues", "Export PDF"],
  );
});

it("keeps the own names of tools that would look the same", () => {
  expect(getLabels("get_user", "getUser", "delete_user")).toStrictEqual([
    "get_user",
    "getUser",
    "Delete user",
  ]);
});
