import { Fragment, type ReactNode, useState } from "react";
import { Pressable, Text, View } from "react-native";

import { useColors } from "#/lib/theme.ts";
import {
  describeRest,
  splitHidden,
  splitLongText,
} from "@clanki/contracts/chats/tool-approval/text";
import type {
  ApprovalBlock,
  ApprovalChange,
  ApprovalValue,
  Inline,
} from "@clanki/contracts/chats/tool-approval/types";
import type { ApprovalView } from "@clanki/contracts/chats/tool-approval/view";

/** How many parts of a long text open at once. */
const PARTS_PER_PRESS = 10;
/** iOS draws nothing at all for a text that is too high. */
const MAX_LENGTH = 1_000;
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

/** Each fits in one text that iOS can draw. */
function splitInline(inline: Inline): Inline[] {
  const parts: Array<Array<Inline[number]>> = [[]];
  let length = 0;
  for (const piece of inline) {
    const kind = typeof piece === "string" ? null : "name" in piece ? "name" : "code";
    const whole = typeof piece === "string" ? piece : "name" in piece ? piece.name : piece.code;
    for (const text of whole.match(/.{1,1000}/gsu) ?? []) {
      if (length > 0 && length + text.length > MAX_LENGTH) {
        parts.push([]);
        length = 0;
      }
      parts.at(-1)?.push(kind === null ? text : kind === "name" ? { name: text } : { code: text });
      length += text.length;
    }
  }
  return parts;
}

type InlineTextProps = { text: Inline; prefix?: string; isMuted?: boolean; isTitle?: boolean };

export function InlineText({ text, prefix, isMuted = false, isTitle = false }: InlineTextProps) {
  const colors = useColors();
  return splitInline(text).map((part, partIndex) => (
    <Text
      // oxlint-disable-next-line react/no-array-index-key -- the parts never move
      key={partIndex}
      selectable
      style={{
        ...TEXT,
        color: isMuted ? colors.mutedText : colors.text,
        fontWeight: isTitle ? "600" : "400",
      }}
    >
      {partIndex === 0 ? prefix : null}
      {part.map((piece, index) =>
        typeof piece === "string" ? (
          // oxlint-disable-next-line react/no-array-index-key -- the pieces never move
          <VisibleText key={index} text={piece} />
        ) : "name" in piece ? (
          <Text
            // oxlint-disable-next-line react/no-array-index-key -- the pieces never move
            key={index}
            style={{ color: colors.text, fontWeight: "600", backgroundColor: colors.card }}
          >
            <VisibleText text={piece.name} />
          </Text>
        ) : (
          // oxlint-disable-next-line react/no-array-index-key -- the pieces never move
          <Text key={index} style={{ ...CODE, color: colors.text }}>
            <VisibleText text={piece.code} />
          </Text>
        ),
      )}
    </Text>
  ));
}

export function ApprovalWarning({ text }: { text: string }) {
  const colors = useColors();
  return (
    <View style={{ paddingLeft: 10, borderLeftWidth: 3, borderLeftColor: colors.primary }}>
      <InlineText text={[text]} />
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

function LongText({ text, isCode, isWhole, change }: Extract<ApprovalBlock, { type: "long" }>) {
  const colors = useColors();
  const parts = splitLongText(text);
  const [shown, setShown] = useState(isWhole ? parts.length : 1);
  const rest = parts.slice(shown);
  return (
    <Box change={change}>
      <View>
        {change ? <InlineText text={[CHANGE_LABELS[change]]} isMuted /> : null}
        {parts.slice(0, shown).map((part, index) => (
          <Text
            // oxlint-disable-next-line react/no-array-index-key -- the parts never move
            key={index}
            selectable
            style={{ ...TEXT, ...(isCode ? CODE : null), color: colors.text }}
          >
            <VisibleText text={part.replace(/\n$/, "")} keepLines />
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
    </Box>
  );
}

function Value({ name, value, change }: ApprovalValue) {
  const changeStyle = useChangeStyle(change);
  return (
    <View style={{ flexDirection: "row", gap: 12, ...changeStyle }}>
      <View style={{ flex: 2 }}>
        <InlineText text={[name]} {...(change ? { prefix: `${CHANGE_LABELS[change]}: ` } : null)} />
      </View>
      <View style={{ flex: 3 }}>
        <InlineText text={value} isMuted />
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
    case "values":
      return (
        <View style={{ gap: 4 }}>
          {block.title ? <InlineText text={[block.title]} isMuted /> : null}
          <Box>
            {block.values.map((value) => (
              <Value key={`${value.change} ${value.name}`} {...value} />
            ))}
          </Box>
        </View>
      );
  }
}

function Blocks({ blocks }: { blocks: ApprovalBlock[] }) {
  // oxlint-disable-next-line react/no-array-index-key -- the blocks never move
  return blocks.map((block, index) => <Block key={index} block={block} />);
}

export function ApprovalBlocks({ steps, blocks }: Pick<ApprovalView, "steps" | "blocks">) {
  const colors = useColors();
  return (
    <>
      <Blocks blocks={blocks} />
      {steps.map(({ id, number, title, blocks: inside, change }) => (
        <View key={`${change} ${id}`} style={{ flexDirection: "row", gap: 10 }}>
          <View
            style={{
              width: 24,
              height: 24,
              alignItems: "center",
              justifyContent: "center",
              borderRadius: 12,
              backgroundColor: colors.card,
            }}
          >
            <Text style={{ color: colors.text, fontSize: 13 }}>{number ?? "⚡︎"}</Text>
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
