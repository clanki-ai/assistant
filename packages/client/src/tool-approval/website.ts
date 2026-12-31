import type { FillPlan, OpenPagePlan, Target } from "@clanki/contracts/chats/browse";

import type { Inline } from "./types.ts";

/** A page can be without a website. */
const nameWebsite = ({ host, address }: Target) => host || address;

/**
 * The website chose these names, so they must not pass for words of Clanki. A `name` has a look of its
 * own, and a field stands in a column of its own.
 */
function describeElement({ label, nearby: [closest] }: Target): Inline {
  if (label.trim() !== "") {
    return [{ name: label }];
  }
  return closest === undefined
    ? ["something without a name"]
    : ["something next to ", { name: closest }];
}

function nameField({ label, nearby: [closest] }: Target): string {
  if (label.trim() !== "") {
    return label;
  }
  return closest === undefined ? "Field without a name" : `Next to “${closest}”`;
}

/** Of an address that the AI wrote. It asks again for the next one, also on the same website. */
export const describeOpening = ({ address, host }: OpenPagePlan) => ({
  title: [`Use ${host || address}`],
  summary: [
    "Clanki wrote this address itself. Check that it holds nothing private. After this, it can click around there.",
  ],
  blocks: [{ type: "long" as const, title: null, text: address, isCode: true, isWhole: true }],
  approveLabel: "Allow",
});

/** Of a click or a key, on a website that the user did not approve yet. */
export const describeFirstUse = (target: Target, key: string | null) => ({
  title: [`Use ${nameWebsite(target)}`],
  summary: [
    key === null ? "Clanki wants to click " : `Clanki wants to press ${key} in `,
    ...describeElement(target),
    ". After this, it can click around there. It still asks before it fills something in.",
  ],
  approveLabel: "Allow",
});

export const describeFilling = ({ fields }: FillPlan) => ({
  title: ["Fill this in on ", ...fields.slice(0, 1).map(({ target }) => nameWebsite(target))],
  blocks: [
    {
      type: "values" as const,
      title: null,
      values: fields.map(({ target, value }) => ({
        name: nameField(target),
        value: [value === "" ? "(empty)" : value],
      })),
    },
  ],
  approveLabel: "Fill in",
});
