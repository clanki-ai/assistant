import { useEffect } from "react";
import { Keyboard, Text, View } from "react-native";

import { type Approvals, useApprovalView } from "@clanki/client/approvals";
import {
  ApprovalBlocks,
  ApprovalWarning,
  InlineText,
  VisibleText,
} from "#/components/approval-blocks.tsx";
import { BodyText } from "#/components/body-text.tsx";
import { Button } from "#/components/button.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { Fold } from "#/components/fold.tsx";
import { useColors } from "#/lib/theme.ts";
import { useIsOnScreen } from "#/lib/use-is-on-screen.ts";
import type { ToolApprovalDetails } from "@clanki/contracts/chats/tool-approval/types";
import type { ApprovalView } from "@clanki/contracts/chats/tool-approval/view";
import type { ToolCallPart } from "@clanki/contracts/chats/types";
import type { EntityColumn } from "@clanki/contracts/ontology/types";

type ToolApprovalCardProps = { call: ToolCallPart; approvals: Approvals };

export function ToolApprovalCard({ call, approvals }: ToolApprovalCardProps) {
  const { details, view, decision, error } = useApprovalView(call, {
    isPaused: !useIsOnScreen(),
  });
  return view && decision !== null ? (
    <DecidedCall details={details} view={view} decision={decision} />
  ) : (
    <WaitingCall
      callId={call.id}
      details={details}
      view={view}
      error={error}
      approvals={approvals}
    />
  );
}

type WaitingCallProps = {
  callId: string;
  details: ToolApprovalDetails;
  view: ApprovalView | null;
  error: Error | null;
  approvals: Approvals;
};

function WaitingCall({ callId, details, view, error, approvals }: WaitingCallProps) {
  const colors = useColors();
  const { decide, canDecide, failure } = approvals;
  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- the keyboard would push the title off the screen
  useEffect(() => Keyboard.dismiss(), []);

  return (
    <View
      style={{
        gap: 12,
        padding: 14,
        borderRadius: 14,
        borderCurve: "continuous",
        borderWidth: 1,
        borderColor: colors.border,
      }}
    >
      <View style={{ gap: 4 }}>
        <Text
          accessibilityRole="header"
          style={{
            color: colors.text,
            fontSize: 16,
            lineHeight: 22,
            fontWeight: view && view.server !== null ? "400" : "600",
          }}
        >
          <Title view={view} />
        </Text>
        {view && view.summary.length > 0 ? <InlineText text={view.summary} isMuted /> : null}
      </View>
      {view && view.server !== null ? (
        <>
          <Warnings warnings={view.warnings} />
          <View style={{ gap: 8 }}>
            <Fold title="Details">
              <ApprovalBlocks steps={view.steps} blocks={view.blocks} />
            </Fold>
          </View>
        </>
      ) : null}
      {view && view.server === null ? <ApprovalContent details={details} view={view} /> : null}
      <ErrorAlert title="Could not load what this changes" error={error} />
      <View style={{ flexDirection: "row", gap: 12 }}>
        <View style={{ flex: 1 }}>
          <Button
            label="Deny"
            isSmall
            isDisabled={!canDecide}
            onPress={() => decide(callId, false)}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Button
            label={view?.isDestructive ? "Delete" : "Approve"}
            isPrimary
            isSmall
            isDestructive={view?.isDestructive ?? false}
            isDisabled={!canDecide || !view || error !== null}
            onPress={() => decide(callId, true)}
          />
        </View>
      </View>
      <ErrorAlert
        title="Could not send your decision"
        error={failure?.callId === callId ? failure.error : null}
      />
    </View>
  );
}

function Title({ view }: { view: ApprovalView | null }) {
  if (!view) {
    return "Clanki wants to change an automation";
  }
  return view.server === null ? (
    <VisibleText text={`${view.title}?`} />
  ) : (
    <>
      <Text style={{ fontWeight: "600" }}>
        <VisibleText text={view.server} />:
      </Text>{" "}
      <VisibleText text={view.title} />
    </>
  );
}

const Warnings = ({ warnings }: Pick<ApprovalView, "warnings">) =>
  warnings.map((warning) => <ApprovalWarning key={warning} text={warning} />);

type ContentProps = { details: ToolApprovalDetails; view: ApprovalView };

function ApprovalContent({ details, view }: ContentProps) {
  return (
    <>
      <Warnings warnings={view.warnings} />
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
      <ApprovalBlocks steps={view.steps} blocks={view.blocks} />
    </>
  );
}

function DecidedCall({ details, view, decision }: ContentProps & { decision: string }) {
  return (
    <View style={{ gap: 12 }}>
      <Fold
        title={
          <>
            {decision}: <VisibleText text={view.title} />
          </>
        }
      >
        <ApprovalContent details={details} view={view} />
      </Fold>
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
