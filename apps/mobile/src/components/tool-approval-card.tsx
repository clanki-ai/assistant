import { useEffect } from "react";
import { Keyboard, ScrollView, Text, View } from "react-native";

import { BodyText } from "#/components/body-text.tsx";
import { Button } from "#/components/button.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { useColors } from "#/lib/theme.ts";
import type { Approvals } from "#/lib/use-approvals.ts";
import { showHidden, toInputLines } from "#/lib/visible-text.ts";
import { getToolApprovalDescription } from "@clanki/contracts/chats/tool-approval/description";
import { parseToolApprovalDetails } from "@clanki/contracts/chats/tool-approval/parse";
import { getToolApprovalTitle } from "@clanki/contracts/chats/tool-approval/title";
import type { ToolCallPart } from "@clanki/contracts/chats/types";
import type { EntityColumn } from "@clanki/contracts/ontology/types";

/** With the rest of the card, this fits above the message field of a small iPhone. */
const INPUT_HEIGHT = 240;

/** Asks whether a call may run, and shows all of what will run. Goes away once the call moves on. */
export function ToolApprovalCard({
  call,
  approvals,
}: {
  call: ToolCallPart;
  approvals: Approvals;
}) {
  const colors = useColors();
  const { decide, canDecide, failure } = approvals;
  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- the keyboard would push the title off the screen
  useEffect(() => Keyboard.dismiss(), []);
  const details = parseToolApprovalDetails(call.name, call.input);
  const description = getToolApprovalDescription(details);
  const hasInput = details.kind.endsWith("_automation") || details.kind === "fallback";
  const lines = hasInput ? toInputLines(call.input) : [];

  return (
    <View
      style={{
        gap: 12,
        padding: 16,
        borderRadius: 14,
        borderCurve: "continuous",
        borderWidth: 1,
        borderColor: colors.border,
      }}
    >
      <View style={{ gap: 4 }}>
        <Text
          accessibilityRole="header"
          style={{ color: colors.text, fontSize: 17, lineHeight: 24, fontWeight: "600" }}
        >
          {showHidden(getToolApprovalTitle(call.name, details))}
        </Text>
        {description ? <BodyText isMuted>{showHidden(description)}</BodyText> : null}
      </View>
      {details.kind === "create_entity" && details.columns.length > 0 ? (
        <ColumnList columns={details.columns} />
      ) : null}
      {details.kind === "modify_entity" ? <ColumnList columns={details.addColumns} /> : null}
      {details.kind === "create_link" ? (
        <BodyText>
          {details.source}.{details.columnName} → {details.target} (
          {details.required ? "required" : "optional"})
        </BodyText>
      ) : null}
      {lines === null ? (
        <BodyText>
          This is too long to check on a phone. Open the chat on your computer to approve it.
        </BodyText>
      ) : null}
      {lines && lines.length > 0 ? <InputLines lines={lines} /> : null}
      <View style={{ flexDirection: "row", gap: 12 }}>
        <View style={{ flex: 1 }}>
          <Button label="Deny" isDisabled={!canDecide} onPress={() => decide(call.id, false)} />
        </View>
        <View style={{ flex: 1 }}>
          <Button
            label="Approve"
            isPrimary
            isDisabled={!canDecide || lines === null}
            onPress={() => decide(call.id, true)}
          />
        </View>
      </View>
      <ErrorAlert
        title="Could not send your decision"
        error={failure?.callId === call.id ? failure.error : null}
      />
    </View>
  );
}

function ColumnList({ columns }: { columns: readonly EntityColumn[] }) {
  return (
    <View style={{ gap: 4 }}>
      {columns.map(({ name, type, required }) => (
        <BodyText key={name}>
          • {name}: {type}, {required ? "required" : "optional"}
        </BodyText>
      ))}
    </View>
  );
}

/** Scrolls by itself, so that the title and the first lines stay on screen with the buttons. */
function InputLines({ lines }: { lines: NonNullable<ReturnType<typeof toInputLines>> }) {
  const colors = useColors();
  const font = { fontFamily: "Menlo", fontSize: 13, lineHeight: 19 };
  return (
    <View style={{ gap: 6 }}>
      <ScrollView
        nestedScrollEnabled
        style={{
          maxHeight: INPUT_HEIGHT,
          borderRadius: 12,
          borderCurve: "continuous",
          backgroundColor: colors.card,
        }}
        contentContainerStyle={{ padding: 12 }}
      >
        {lines.map(({ number, pieces }) => (
          <View key={number} style={{ flexDirection: "row", gap: 10 }}>
            <Text style={{ ...font, minWidth: 24, textAlign: "right", color: colors.mutedText }}>
              {number}
            </Text>
            <View style={{ flex: 1 }}>
              {pieces.map((piece, index) => (
                // oxlint-disable-next-line react/no-array-index-key -- the pieces never move
                <Text key={index} selectable style={{ ...font, color: colors.text }}>
                  {piece}
                </Text>
              ))}
            </View>
          </View>
        ))}
      </ScrollView>
      <BodyText isMuted>{lines.length === 1 ? "1 line" : `${lines.length} lines`}</BodyText>
    </View>
  );
}
