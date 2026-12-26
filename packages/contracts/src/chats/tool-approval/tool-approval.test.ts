import { expect, it } from "vite-plus/test";

import { getToolApprovalDescription } from "./description.ts";
import { parseToolApprovalDetails } from "./parse.ts";
import { getToolApprovalTitle } from "./title.ts";

it("describes create_link with derived column name", () => {
  const details = parseToolApprovalDetails("create_link", {
    source: "email",
    target: "person",
    linkName: "sender",
    required: false,
  });

  expect(getToolApprovalDescription(details)).toBe(
    "Adds a foreign-key column “sender_id” pointing to “person”.",
  );
});

it("falls back to a generic title when input is invalid", () => {
  const details = parseToolApprovalDetails("create_entity", { name: "Bad-Name" });

  expect(details).toStrictEqual({ kind: "fallback" });
  expect(getToolApprovalTitle("create_entity", details)).toBe("Approve create entity?");
});
