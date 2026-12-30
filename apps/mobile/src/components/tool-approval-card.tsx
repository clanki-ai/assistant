import { useRouter } from "expo-router";
import { useEffect } from "react";
import { Keyboard, Text, View } from "react-native";

import { type Approvals, type CallAddress, useApprovalView } from "@clanki/client/approvals";
import { AppIcon } from "#/components/app-icon.tsx";
import {
  ApprovalBlocks,
  ApprovalWarning,
  InlinePieces,
  InlineText,
  VisibleText,
} from "#/components/approval-blocks.tsx";
import { BodyText } from "#/components/body-text.tsx";
import { ButtonPair } from "#/components/button-pair.tsx";
import { Button } from "#/components/button.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { Fold } from "#/components/fold.tsx";
import { useColors } from "#/lib/theme.ts";
import { useIsOnScreen } from "#/lib/use-is-on-screen.ts";
import { getSpokenText } from "@clanki/client/tool-approval/text";
import type { ApprovalView } from "@clanki/client/tool-approval/view";
import type { ToolCallPart } from "@clanki/contracts/chats/tool-calls";

type ToolApprovalCardProps = {
  chatId: string;
  call: ToolCallPart;
  approvals: Approvals;
  /** Not for a background task, which can ask while the user writes. */
  hidesKeyboard?: boolean;
};

export function ToolApprovalCard({
  chatId,
  call,
  approvals,
  hidesKeyboard = true,
}: ToolApprovalCardProps) {
  const { view, decision, error } = useApprovalView(call, {
    isPaused: !useIsOnScreen(),
  });
  return view && decision !== null ? (
    <DecidedCall view={view} decision={decision} />
  ) : (
    <WaitingCall
      address={{ chatId, callId: call.id }}
      view={view}
      error={error}
      approvals={approvals}
      hidesKeyboard={hidesKeyboard}
    />
  );
}

type WaitingCallProps = {
  address: CallAddress;
  view: ApprovalView | null;
  error: Error | null;
  approvals: Approvals;
  hidesKeyboard: boolean;
};

function WaitingCall({ address, view, error, approvals, hidesKeyboard }: WaitingCallProps) {
  const colors = useColors();
  const { decide, canDecide, getError } = approvals;
  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- the keyboard would push the title off the screen
  useEffect(() => {
    if (hidesKeyboard) {
      Keyboard.dismiss();
    }
  }, [hidesKeyboard]);

  return (
    <View
      style={{
        gap: 16,
        padding: 16,
        borderRadius: 26,
        borderCurve: "continuous",
        borderWidth: 1,
        borderColor: colors.border,
      }}
    >
      <View style={{ gap: 4 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          {view?.icon ? <AppIcon icon={view.icon} /> : null}
          <Text
            accessibilityRole="header"
            accessibilityLabel={view ? describeTitle(view) : undefined}
            style={{
              flex: 1,
              color: colors.text,
              fontSize: 18,
              lineHeight: 24,
              fontWeight: view && view.server !== null ? "400" : "600",
            }}
          >
            <Title view={view} />
          </Text>
        </View>
        {view && view.summary.length > 0 ? <InlineText text={view.summary} /> : null}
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
      {view && view.server === null ? <WaitingContent view={view} /> : null}
      <ErrorAlert title="Could not load what this changes" error={error} />
      <ButtonPair
        main={
          <Button
            label={view?.approveLabel ?? "Approve"}
            isPrimary
            isSmall
            isDestructive={view?.isDestructive ?? false}
            isDisabled={!canDecide || !view || error !== null}
            onPress={() => decide(address, "approve")}
          />
        }
        other={
          <Button
            label="Deny"
            isSmall
            isDisabled={!canDecide}
            onPress={() => decide(address, "deny")}
          />
        }
      />
      {view && view.server !== null ? (
        <Button
          label="Always allow"
          isPlain
          isSmall
          isDisabled={!canDecide || error !== null}
          onPress={() => decide(address, "always")}
        />
      ) : null}
      <ErrorAlert title="Could not send your decision" error={getError(address)} />
    </View>
  );
}

const describeTitle = ({ server, title }: ApprovalView) =>
  server === null ? getSpokenText([...title, "?"]) : getSpokenText([server, ": ", ...title]);

function Title({ view }: { view: ApprovalView | null }) {
  if (!view) {
    return "Clanki wants to change an automation";
  }
  return view.server === null ? (
    <InlinePieces text={[...view.title, "?"]} />
  ) : (
    <>
      <Text style={{ fontWeight: "600" }}>
        <VisibleText text={view.server} />:
      </Text>{" "}
      <InlinePieces text={view.title} />
    </>
  );
}

const Warnings = ({ warnings }: Pick<ApprovalView, "warnings">) =>
  // oxlint-disable-next-line react/no-array-index-key -- two steps can read the same
  warnings.map((warning, index) => <ApprovalWarning key={index} text={warning} />);

function WaitingContent({ view }: { view: ApprovalView }) {
  if (!view.hasFoldedSteps) {
    return <ApprovalContent view={view} />;
  }
  return (
    <>
      <ApprovalBlocks steps={[]} blocks={view.blocks} />
      <Warnings warnings={view.warnings} />
      <View style={{ gap: 8 }}>
        <Fold title="Details">
          <ApprovalBlocks steps={view.steps} blocks={[]} />
        </Fold>
      </View>
    </>
  );
}

function ApprovalContent({ view }: { view: ApprovalView }) {
  return (
    <>
      <Warnings warnings={view.warnings} />
      {view.names.length > 0 ? <NameList names={view.names} /> : null}
      <ApprovalBlocks steps={view.steps} blocks={view.blocks} />
    </>
  );
}

function NameList({ names }: { names: string[] }) {
  const colors = useColors();
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
      {names.map((name, index) => (
        <Text
          // oxlint-disable-next-line react/no-array-index-key -- two columns can read the same
          key={index}
          style={{
            paddingVertical: 4,
            paddingHorizontal: 10,
            borderRadius: 8,
            overflow: "hidden",
            backgroundColor: colors.card,
            color: colors.text,
            fontSize: 15,
            lineHeight: 21,
          }}
        >
          {name}
        </Text>
      ))}
    </View>
  );
}

function DecidedCall({ view, decision }: { view: ApprovalView; decision: string }) {
  const router = useRouter();
  const { progress, openApp } = view;
  return (
    <View style={{ gap: 12 }}>
      <Fold
        label={`${decision}: ${getSpokenText(view.title)}`}
        title={
          <>
            {decision}: <InlinePieces text={view.title} />
          </>
        }
      >
        <ApprovalContent view={view} />
      </Fold>
      {progress === null ? null : <BodyText isMuted>{progress}</BodyText>}
      {openApp === null ? null : (
        <Button
          label="Open app"
          isSmall
          onPress={() => router.push({ pathname: "/apps/[slug]", params: { slug: openApp } })}
        />
      )}
    </View>
  );
}
