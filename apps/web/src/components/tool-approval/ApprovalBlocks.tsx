import { ChevronDown, Repeat, TriangleAlert, Zap } from "lucide-react";
import { type ReactNode, useState } from "react";

import { entitiesQuery } from "@clanki/client/data/entities";
import { useQuery } from "@clanki/client/react";
import {
  describeRest,
  markTables,
  splitHidden,
  splitLongText,
} from "@clanki/client/tool-approval/text";
import type {
  ApprovalBlock,
  ApprovalChange,
  DiffPart,
  DiffPiece,
  Inline,
} from "@clanki/client/tool-approval/types";
import { FOR_EACH_ID } from "@clanki/client/tool-approval/automation";
import type { ApprovalView } from "@clanki/client/tool-approval/view";
import { DataChip } from "#/components/entities/DataChip.tsx";
import { cn } from "@/lib/utils";

/** How many parts of a long text open at once. */
const PARTS_PER_CLICK = 10;

const CHANGE_LABELS: Record<ApprovalChange, string> = { added: "New", removed: "Removed" };

const getChangeStyle = (change: ApprovalChange | undefined) =>
  change &&
  cn(
    "rounded-md px-2 py-1 text-foreground",
    change === "added" ? "bg-success/15" : "bg-destructive/10 dark:bg-destructive/20",
  );

export function VisibleText({ text, keepLines }: { text: string; keepLines?: boolean }) {
  return splitHidden(text, { keepLines }).map((piece, index) =>
    piece.isHidden ? (
      <mark
        // oxlint-disable-next-line react/no-array-index-key -- the pieces never move
        key={index}
        className="mx-0.5 rounded bg-foreground px-1 font-mono text-[11px] text-background"
      >
        {piece.text}
      </mark>
    ) : (
      piece.text
    ),
  );
}

export function InlineText({ text, keepLines = false }: { text: Inline; keepLines?: boolean }) {
  return text.map((piece, index) =>
    typeof piece === "string" ? (
      // oxlint-disable-next-line react/no-array-index-key -- the pieces never move
      <VisibleText key={index} text={piece} keepLines={keepLines} />
    ) : "table" in piece ? (
      // oxlint-disable-next-line react/no-array-index-key -- the pieces never move
      <DataChip key={index}>
        <VisibleText text={piece.table} />
      </DataChip>
    ) : "name" in piece ? (
      <span
        // oxlint-disable-next-line react/no-array-index-key -- the pieces never move
        key={index}
        className="rounded border border-border bg-background px-1 py-0.5 font-medium text-foreground"
      >
        <VisibleText text={piece.name} />
      </span>
    ) : (
      <code
        // oxlint-disable-next-line react/no-array-index-key -- the pieces never move
        key={index}
        className="rounded bg-muted px-1 py-0.5 font-mono text-xs font-normal text-foreground"
      >
        <VisibleText text={piece.code} />
      </code>
    ),
  );
}

export function ApprovalWarning({ text }: { text: Inline }) {
  return (
    <p className="m-0 flex gap-2 text-foreground">
      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-foreground" aria-hidden />
      <span>
        <InlineText text={text} />
      </span>
    </p>
  );
}

export function Fold({
  title,
  className,
  children,
}: {
  title: ReactNode;
  /** Of the content. */
  className?: string;
  children: ReactNode;
}) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        className="touch-target flex max-w-full items-center gap-1.5 self-start justify-self-start text-left text-muted-foreground transition-colors hover:text-foreground"
        aria-expanded={isOpen}
        onClick={() => setIsOpen(!isOpen)}
      >
        <span className="min-w-0 wrap-anywhere">{title}</span>
        <ChevronDown
          className={cn("size-3.5 shrink-0 transition-transform", isOpen && "rotate-180")}
          aria-hidden
        />
      </button>
      {isOpen ? (
        <div className={cn("animate-in duration-150 ease-out fade-in-0", className)}>
          {children}
        </div>
      ) : null}
    </>
  );
}

function ChangeLabel({ change }: { change: ApprovalChange | undefined }) {
  return change ? <span className="font-sans text-sm">{CHANGE_LABELS[change]}: </span> : null;
}

function LongText({ text, isCode, isWhole, change }: Extract<ApprovalBlock, { type: "long" }>) {
  // Without the names of the tables, only the icons are missing.
  const { data: entities } = useQuery(isCode ? null : entitiesQuery());
  const tables = entities ? entities.map(({ name }) => name) : [];
  const parts = splitLongText(text);
  const [shown, setShown] = useState(isWhole ? parts.length : 1);
  const rest = parts.slice(shown);

  return (
    <div
      className={cn(
        "rounded-lg bg-muted px-3 py-2 text-foreground",
        isCode && "font-mono text-xs",
        getChangeStyle(change),
      )}
    >
      <ChangeLabel change={change} />
      {parts.slice(0, shown).map((part, index) => (
        // oxlint-disable-next-line react/no-array-index-key -- the parts never move
        <p key={index} className="m-0 min-h-lh whitespace-pre-wrap">
          <InlineText text={markTables(part, tables)} keepLines />
        </p>
      ))}
      {rest.length > 0 ? (
        <button
          type="button"
          className={cn(
            "touch-target font-sans text-sm font-medium",
            change ? "underline" : "text-link hover:underline",
          )}
          onClick={() => setShown(shown + PARTS_PER_CLICK)}
        >
          {describeRest(rest)}
        </button>
      ) : null}
    </div>
  );
}

function ChangedText({ text, change }: DiffPiece) {
  // A change of only line breaks would show nothing.
  const shown = change && text.trim() === "" ? text.replaceAll("\n", "↵\n") : text;
  const visible = <VisibleText text={shown} keepLines />;
  switch (change) {
    case "added":
      return <ins className="rounded-sm bg-success/25 no-underline [del+&]:ml-1">{visible}</ins>;
    case "removed":
      return <del className="rounded-sm bg-destructive/20">{visible}</del>;
    default:
      return visible;
  }
}

function DiffPartText({ pieces, isFolded }: DiffPart) {
  const [isOpen, setIsOpen] = useState(!isFolded);

  if (!isOpen) {
    const text = pieces.map((piece) => piece.text).join("");
    return (
      <>
        <button
          type="button"
          className="touch-target font-sans text-sm font-medium text-link hover:underline"
          onClick={() => setIsOpen(true)}
        >
          {describeRest([text], "unchanged")}
        </button>
        {text.endsWith("\n") ? "\n" : " "}
      </>
    );
  }
  return pieces.map((piece, index) => (
    // oxlint-disable-next-line react/no-array-index-key -- the pieces never move
    <ChangedText key={index} {...piece} />
  ));
}

function DiffText({ parts, isCode }: Extract<ApprovalBlock, { type: "diff" }>) {
  return (
    <div
      className={cn(
        "rounded-lg bg-muted px-3 py-2 whitespace-pre-wrap text-foreground",
        isCode && "font-mono text-xs",
      )}
    >
      {parts.map((part, index) => (
        // oxlint-disable-next-line react/no-array-index-key -- the parts never move
        <DiffPartText key={index} {...part} />
      ))}
    </div>
  );
}

function Block({ block }: { block: ApprovalBlock }) {
  switch (block.type) {
    case "text":
      return (
        <p className={cn("m-0", getChangeStyle(block.change))}>
          <ChangeLabel change={block.change} />
          <InlineText text={block.text} />
        </p>
      );
    case "warning":
      return <ApprovalWarning text={block.text} />;
    case "long":
      return (
        <div className="flex flex-col gap-1">
          {block.title ? <p className="m-0">{block.title}</p> : null}
          <LongText {...block} />
        </div>
      );
    case "diff":
      return (
        <div className="flex flex-col gap-1">
          {block.title ? <p className="m-0">{block.title}</p> : null}
          <DiffText {...block} />
        </div>
      );
    case "values":
      return (
        <div className="flex flex-col gap-1">
          {block.title ? <p className="m-0">{block.title}</p> : null}
          <dl className="m-0 flex flex-col gap-1 rounded-lg bg-muted px-3 py-2">
            {block.values.map(({ name, value, change }, index) => (
              <div
                // oxlint-disable-next-line react/no-array-index-key -- the values never move
                key={index}
                className={cn(
                  "grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-3",
                  getChangeStyle(change),
                )}
              >
                <dt className={change ? undefined : "text-muted-foreground"}>
                  <ChangeLabel change={change} />
                  <VisibleText text={name} />
                </dt>
                <dd className="m-0 whitespace-pre-wrap text-foreground">
                  <InlineText text={value} keepLines />
                </dd>
              </div>
            ))}
          </dl>
        </div>
      );
  }
}

function Blocks({ blocks }: { blocks: ApprovalBlock[] }) {
  // oxlint-disable-next-line react/no-array-index-key -- the blocks never move
  return blocks.map((block, index) => <Block key={index} block={block} />);
}

export function ApprovalBlocks({ steps, blocks }: Pick<ApprovalView, "steps" | "blocks">) {
  if (steps.length === 0 && blocks.length === 0) {
    return null;
  }
  return (
    <div className="flex flex-col gap-4 text-muted-foreground wrap-anywhere">
      <Blocks blocks={blocks} />
      {steps.length > 0 ? (
        <ol className="m-0 list-none p-0">
          {steps.map(({ id, number, title, blocks: inside, change }) => (
            <li
              key={`${change} ${id}`}
              className="relative flex gap-3 pb-4 before:absolute before:top-7 before:bottom-1 before:left-3 before:w-px before:bg-border last:pb-0 last:before:hidden"
            >
              <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs text-foreground">
                {number ??
                  (id === FOR_EACH_ID ? (
                    <Repeat className="size-3.5" aria-hidden />
                  ) : (
                    <Zap className="size-3.5" aria-hidden />
                  ))}
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <p className="m-0 font-medium text-foreground">
                  {change ? (
                    <span className={cn("mr-1.5 no-underline", getChangeStyle(change))}>
                      {CHANGE_LABELS[change]}
                    </span>
                  ) : null}
                  <InlineText text={title} />
                </p>
                <Blocks blocks={inside} />
              </div>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}
