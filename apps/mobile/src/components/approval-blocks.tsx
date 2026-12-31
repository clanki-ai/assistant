import { SymbolView } from "expo-symbols";
import { Fragment, type ReactNode, useState } from "react";
import { Pressable, Text, useWindowDimensions, View } from "react-native";

import { entitiesQuery } from "@clanki/client/data/entities";
import { DataChipText } from "#/components/data-chip-text.tsx";
import { useColors } from "#/lib/theme.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";
import { FOR_EACH_ID } from "@clanki/client/tool-approval/automation";
import {
  describeRest,
  getPieceText,
  getSpokenText,
  markTables,
  splitHidden,
  splitLongText,
} from "@clanki/client/tool-approval/text";
import type {
  ApprovalBlock,
  ApprovalChange,
  ApprovalValue,
  DiffPart,
  DiffPiece,
  Inline,
} from "@clanki/client/tool-approval/types";
import type { ApprovalView } from "@clanki/client/tool-approval/view";

/** How many parts of a long text open at once. */
const PARTS_PER_PRESS = 10;
/** iOS draws nothing at all for a text that is too high. */
const MAX_LENGTH = 1_000;
const MAX_DIFF_SIZE = 4_000;
/** A chip cannot continue on the next line, and covers the text around it when it is too long. */
const MAX_CHIP_LENGTH = 24;
const TEXT = { fontSize: 15, lineHeight: 22 };
const CODE = { fontFamily: "Menlo", fontSize: 13 };

const CHANGE_LABELS: Record<ApprovalChange, string> = { added: "New", removed: "Removed" };

function useChangeStyle(change: ApprovalChange | undefined) {
  const { added, removed } = useColors();
  return change
    ? {
        paddingVertical: 6,
        paddingHorizontal: 10,
        borderRadius: 8,
        backgroundColor: change === "added" ? added : removed,
      }
    : null;
}

export function VisibleText({ text, keepLines }: { text: string; keepLines?: boolean }) {
  const colors = useColors();
  return splitHidden(text, { keepLines }).map((piece, index) =>
    piece.isHidden ? (
      <Text
        // oxlint-disable-next-line react/no-array-index-key -- the pieces never move
        key={index}
        style={{ ...CODE, color: colors.primaryText, backgroundColor: colors.primary }}
      >
        {` ${piece.text} `}
      </Text>
    ) : (
      // oxlint-disable-next-line react/no-array-index-key -- the pieces never move
      <Fragment key={index}>{piece.text}</Fragment>
    ),
  );
}

function replaceText(piece: Inline[number], text: string): Inline[number] {
  if (typeof piece === "string") {
    return text;
  }
  return "name" in piece ? { name: text } : "table" in piece ? { table: text } : { code: text };
}

/** Each fits in one text that iOS can draw. */
function splitInline(inline: Inline): Inline[] {
  const parts: Array<Array<Inline[number]>> = [[]];
  let length = 0;
  for (const piece of inline) {
    for (const text of getPieceText(piece).match(/.{1,1000}/gsu) ?? []) {
      if (length > 0 && length + text.length > MAX_LENGTH) {
        parts.push([]);
        length = 0;
      }
      parts.at(-1)?.push(replaceText(piece, text));
      length += text.length;
    }
  }
  return parts;
}

/** Goes inside a text. */
export function InlinePieces({ text, keepLines = false }: { text: Inline; keepLines?: boolean }) {
  const colors = useColors();
  const { fontScale } = useWindowDimensions();
  return text.map((piece, index) =>
    typeof piece === "string" ? (
      // oxlint-disable-next-line react/no-array-index-key -- the pieces never move
      <VisibleText key={index} text={piece} keepLines={keepLines} />
    ) : "code" in piece ? (
      // oxlint-disable-next-line react/no-array-index-key -- the pieces never move
      <Text key={index} style={{ ...CODE, color: colors.text }}>
        <VisibleText text={piece.code} />
      </Text>
    ) : "table" in piece && getSpokenText([piece]).length * fontScale <= MAX_CHIP_LENGTH ? (
      // oxlint-disable-next-line react/no-array-index-key -- the pieces never move
      <DataChipText key={index}>
        <VisibleText text={piece.table} />
      </DataChipText>
    ) : (
      <Text
        // oxlint-disable-next-line react/no-array-index-key -- the pieces never move
        key={index}
        style={{ color: colors.text, fontWeight: "600", backgroundColor: colors.card }}
      >
        <VisibleText text={getPieceText(piece)} />
      </Text>
    ),
  );
}

type InlineTextProps = {
  text: Inline;
  prefix?: string;
  isMuted?: boolean;
  isTitle?: boolean;
  keepLines?: boolean;
};

export function InlineText({
  text,
  prefix,
  isMuted = false,
  isTitle = false,
  keepLines = false,
}: InlineTextProps) {
  const colors = useColors();
  return splitInline(text).map((part, partIndex) => (
    <Text
      // oxlint-disable-next-line react/no-array-index-key -- the parts never move
      key={partIndex}
      selectable
      accessibilityLabel={`${partIndex === 0 && prefix ? prefix : ""}${getSpokenText(part)}`}
      style={{
        ...TEXT,
        color: isMuted ? colors.mutedText : colors.text,
        fontWeight: isTitle ? "600" : "400",
      }}
    >
      {partIndex === 0 ? prefix : null}
      <InlinePieces text={part} keepLines={keepLines} />
    </Text>
  ));
}

export function ApprovalWarning({ text }: { text: Inline }) {
  const colors = useColors();
  return (
    <View style={{ flexDirection: "row", gap: 8 }}>
      <SymbolView
        name="exclamationmark.triangle.fill"
        size={15}
        tintColor={colors.link}
        style={{ width: 18, height: TEXT.lineHeight }}
      />
      <View style={{ flex: 1 }}>
        <InlineText text={text} />
      </View>
    </View>
  );
}

function Box({ change, children }: { change?: ApprovalChange | undefined; children: ReactNode }) {
  const colors = useColors();
  const changeStyle = useChangeStyle(change);
  return (
    <View
      accessibilityHint={change && CHANGE_LABELS[change]}
      style={{
        gap: 4,
        paddingVertical: 10,
        paddingHorizontal: 12,
        borderRadius: 10,
        borderCurve: "continuous",
        backgroundColor: colors.card,
        ...changeStyle,
      }}
    >
      {children}
    </View>
  );
}

/** Keeps the words of the AI apart from ours, with less weight than a box. */
function Quote({ children }: { children: ReactNode }) {
  return (
    <View
      style={{
        gap: 4,
        paddingLeft: 12,
        borderLeftWidth: 2,
        borderLeftColor: useColors().border,
      }}
    >
      {children}
    </View>
  );
}

function LongText({ text, isCode, isWhole, change }: Extract<ApprovalBlock, { type: "long" }>) {
  const colors = useColors();
  // Without the names of the tables, only the chips are missing.
  const { data: entities } = useScreenQuery(isCode ? null : entitiesQuery());
  const tables = entities ? entities.map(({ name }) => name) : [];
  const parts = splitLongText(text);
  const [shown, setShown] = useState(isWhole ? parts.length : 1);
  const rest = parts.slice(shown);
  const Around = isCode || change ? Box : Quote;
  return (
    <Around change={change}>
      <View>
        {change ? <InlineText text={[CHANGE_LABELS[change]]} isMuted /> : null}
        {parts.slice(0, shown).map((part, index) => (
          <Text
            // oxlint-disable-next-line react/no-array-index-key -- the parts never move
            key={index}
            selectable
            accessibilityLabel={getSpokenText([part])}
            style={{ ...TEXT, ...(isCode ? CODE : null), color: colors.text }}
          >
            <InlinePieces text={markTables(part.replace(/\n$/, ""), tables)} keepLines />
          </Text>
        ))}
      </View>
      {rest.length > 0 ? (
        <Pressable
          accessibilityRole="button"
          hitSlop={12}
          onPress={() => setShown(shown + PARTS_PER_PRESS)}
        >
          <Text style={{ ...TEXT, color: colors.link, fontWeight: "600" }}>
            {describeRest(rest)}
          </Text>
        </Pressable>
      ) : null}
    </Around>
  );
}

/** Each fits in one text that iOS can draw. */
function splitPieces(pieces: readonly DiffPiece[]): DiffPiece[][] {
  const groups: DiffPiece[][] = [[]];
  let size = 0;
  for (const { text: whole, change } of pieces) {
    for (const text of splitLongText(whole)) {
      // A line break takes as much room as a line of text.
      const added = text.length + text.split("\n").length * 40;
      if (size > 0 && size + added > MAX_DIFF_SIZE) {
        groups.push([]);
        size = 0;
      }
      groups.at(-1)?.push({ text, change });
      size += added;
    }
  }
  return groups;
}

/** The next text starts on a new line already. */
const withoutLastBreak = (pieces: DiffPiece[]) =>
  pieces.map((piece, index) =>
    index === pieces.length - 1 && !piece.change
      ? { ...piece, text: piece.text.replace(/\n$/, "") }
      : piece,
  );

function DiffPartText({ pieces, isFolded, isCode }: DiffPart & { isCode: boolean }) {
  const colors = useColors();
  const [isOpen, setIsOpen] = useState(!isFolded);

  if (!isOpen) {
    return (
      <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setIsOpen(true)}>
        <Text style={{ ...TEXT, color: colors.link, fontWeight: "600" }}>
          {describeRest(
            pieces.map(({ text }) => text),
            "unchanged",
          )}
        </Text>
      </Pressable>
    );
  }
  return splitPieces(pieces).map((group, groupIndex) => (
    <Text
      // oxlint-disable-next-line react/no-array-index-key -- the groups never move
      key={groupIndex}
      selectable
      accessibilityLabel={group
        .map(({ text, change }) => (change ? `${CHANGE_LABELS[change]}: ${text}.` : text))
        .join(" ")}
      style={{ ...TEXT, ...(isCode ? CODE : null), color: colors.text }}
    >
      {withoutLastBreak(group).map(({ text, change }, index) => (
        // oxlint-disable-next-line react/no-array-index-key -- the pieces never move
        <Fragment key={index}>
          {change === "added" && group[index - 1]?.change === "removed" ? " " : null}
          <Text
            style={
              change && {
                backgroundColor: colors[change],
                textDecorationLine: change === "removed" ? "line-through" : "none",
              }
            }
          >
            <VisibleText
              // A change of only line breaks would show nothing.
              text={change && text.trim() === "" ? text.replaceAll("\n", "↵\n") : text}
              keepLines
            />
          </Text>
        </Fragment>
      ))}
    </Text>
  ));
}

function Value({ name, value, change }: ApprovalValue) {
  const changeStyle = useChangeStyle(change);
  return (
    <View style={{ flexDirection: "row", gap: 12, ...changeStyle }}>
      <View style={{ flex: 2 }}>
        <InlineText
          text={[name]}
          isMuted
          {...(change ? { prefix: `${CHANGE_LABELS[change]}: ` } : null)}
        />
      </View>
      <View style={{ flex: 3 }}>
        <InlineText text={value} keepLines />
      </View>
    </View>
  );
}

function Block({ block }: { block: ApprovalBlock }) {
  switch (block.type) {
    case "text":
      return block.change ? (
        <Box change={block.change}>
          <InlineText text={block.text} prefix={`${CHANGE_LABELS[block.change]}: `} />
        </Box>
      ) : (
        <InlineText text={block.text} isMuted />
      );
    case "warning":
      return <ApprovalWarning text={block.text} />;
    case "long":
      return (
        <View style={{ gap: 4 }}>
          {block.title ? <InlineText text={[block.title]} isMuted /> : null}
          <LongText {...block} />
        </View>
      );
    case "diff":
      return (
        <View style={{ gap: 4 }}>
          {block.title ? <InlineText text={[block.title]} isMuted /> : null}
          <Box>
            {block.parts.map((part, index) => (
              // oxlint-disable-next-line react/no-array-index-key -- the parts never move
              <DiffPartText key={index} {...part} isCode={block.isCode} />
            ))}
          </Box>
        </View>
      );
    case "values":
      return (
        <View style={{ gap: 4 }}>
          {block.title ? <InlineText text={[block.title]} isMuted /> : null}
          <Quote>
            {block.values.map((value, index) => (
              // oxlint-disable-next-line react/no-array-index-key -- the values never move
              <Value key={index} {...value} />
            ))}
          </Quote>
        </View>
      );
  }
}

function Blocks({ blocks }: { blocks: ApprovalBlock[] }) {
  // oxlint-disable-next-line react/no-array-index-key -- the blocks never move
  return blocks.map((block, index) => <Block key={index} block={block} />);
}

type ApprovalBlocksProps = Pick<ApprovalView, "steps" | "blocks"> & {
  /** Where the circles need another colour than the card. */
  isOnCard?: boolean;
};

export function ApprovalBlocks({ steps, blocks, isOnCard = false }: ApprovalBlocksProps) {
  const colors = useColors();
  const { fontScale } = useWindowDimensions();
  return (
    <>
      <Blocks blocks={blocks} />
      {steps.map(({ id, number, title, blocks: inside, change }, index) => (
        <View key={`${change} ${id}`} style={{ flexDirection: "row", gap: 12 }}>
          <View style={{ alignItems: "center" }}>
            <View
              style={{
                width: 24,
                height: 24,
                alignItems: "center",
                justifyContent: "center",
                // In the middle of the first line of the title.
                marginTop: Math.max(0, (TEXT.lineHeight * fontScale - 24) / 2),
                borderRadius: 12,
                backgroundColor: isOnCard ? colors.background : colors.card,
              }}
            >
              {number === null ? (
                <SymbolView
                  name={id === FOR_EACH_ID ? "repeat" : "bolt.fill"}
                  size={12}
                  tintColor={colors.link}
                />
              ) : (
                <Text
                  maxFontSizeMultiplier={1.2}
                  style={{ color: colors.text, fontSize: 13, fontWeight: "600" }}
                >
                  {number}
                </Text>
              )}
            </View>
            {index === steps.length - 1 ? null : (
              // Leads to the next step, across the gap between them.
              <View
                style={{
                  flex: 1,
                  width: 1,
                  marginTop: 4,
                  marginBottom: -12,
                  backgroundColor: colors.border,
                }}
              />
            )}
          </View>
          <View style={{ flex: 1, gap: 6 }}>
            <InlineText
              text={title}
              isTitle
              {...(change ? { prefix: `${CHANGE_LABELS[change]}: ` } : null)}
            />
            <Blocks blocks={inside} />
          </View>
        </View>
      ))}
    </>
  );
}
