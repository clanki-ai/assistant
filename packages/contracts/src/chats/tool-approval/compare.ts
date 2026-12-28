import type { ApprovalStep } from "./automation.ts";
import { compareTexts } from "./diff.ts";
import type { ApprovalBlock, ApprovalChange, ApprovalValue } from "./types.ts";

const isSame = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);

const without = <Item>(items: readonly Item[], others: readonly Item[]) =>
  items.filter((item) => !others.some((other) => isSame(item, other)));

function compareValues(before: ApprovalValue[], after: ApprovalValue[]): ApprovalValue[] {
  return [
    ...without(before, after).map((value) => ({ ...value, change: "removed" as const })),
    ...without(after, before).map((value) => ({ ...value, change: "added" as const })),
  ];
}

function mark(block: ApprovalBlock, change: ApprovalChange): ApprovalBlock {
  switch (block.type) {
    case "warning":
    case "diff":
      return block;
    case "values":
      return { ...block, values: block.values.map((value) => ({ ...value, change })) };
    default:
      return { ...block, change };
  }
}

type LongBlock = Extract<ApprovalBlock, { type: "long" }>;

/** One text with its changes, or both when they have too little in common. */
export function compareLong(before: LongBlock, after: LongBlock): ApprovalBlock[] {
  const parts = compareTexts(before.text, after.text);
  return parts
    ? [{ type: "diff", title: after.title, parts, isCode: after.isCode }]
    : [mark(before, "removed"), mark(after, "added")];
}

function compareBlocks(before: ApprovalBlock[], after: ApprovalBlock[]): ApprovalBlock[] {
  const removed = without(before, after).filter(({ type }) => type !== "warning");
  const added = without(after, before);
  if (removed.length === 0 && added.length === 0) {
    return [];
  }
  const compared = new Set<ApprovalBlock>();
  const changes = added.flatMap((block): ApprovalBlock[] => {
    const old = removed.find(
      (other) => "title" in block && "title" in other && other.title === block.title,
    );
    if (block.type === "values" && old?.type === "values") {
      compared.add(old);
      return [{ ...block, values: compareValues(old.values, block.values) }];
    }
    if (block.type === "long" && old?.type === "long") {
      compared.add(old);
      return compareLong(old, block);
    }
    return [mark(block, "added")];
  });
  return [
    ...removed.filter((block) => !compared.has(block)).map((block) => mark(block, "removed")),
    ...changes,
    // What a step warns about stays true when something else in it changes.
    ...after.filter((block) => block.type === "warning" && !added.includes(block)),
  ];
}

/** Only what changes. Everything, when the steps that stay change places. */
export function compareSteps(before: ApprovalStep[], after: ApprovalStep[]): ApprovalStep[] {
  const isKept = (step: ApprovalStep, others: ApprovalStep[]) =>
    others.some(({ id, title }) => id === step.id && isSame(title, step.title));
  const kept = before.filter((step) => isKept(step, after));
  const isReordered = !isSame(
    kept.map(({ id }) => id),
    after.filter((step) => isKept(step, before)).map(({ id }) => id),
  );
  if (isReordered) {
    return [
      ...before.map((step) => ({ ...step, change: "removed" as const })),
      ...after.map((step) => ({ ...step, change: "added" as const })),
    ];
  }
  return [
    ...before
      .filter((step) => !kept.includes(step))
      .map((step) => ({ ...step, change: "removed" as const })),
    ...after.flatMap((step): ApprovalStep[] => {
      const old = kept.find(({ id }) => id === step.id);
      if (!old) {
        return [{ ...step, change: "added" }];
      }
      const blocks = compareBlocks(old.blocks, step.blocks);
      return blocks.length > 0 ? [{ ...step, blocks }] : [];
    }),
  ];
}
