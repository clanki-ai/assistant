import { useEffect, useState } from "react";

import type { AppSummary } from "@clanki/contracts/apps/types";
import type { AutomationRecord } from "@clanki/contracts/automations/types";
import type { ToolCallPart } from "@clanki/contracts/chats/tool-calls";
import type { Task } from "@clanki/contracts/chats/tasks";
import type { Chat, ToolCallDecision } from "@clanki/contracts/chats/types";

import { appsQuery } from "./data/apps.ts";
import { automationsForApprovalQuery, automationsQuery } from "./data/automations.ts";
import { decideToolCall } from "./data/chats.ts";
import { mcpServersQuery } from "./data/mcp-servers.ts";
import type { ClientError } from "./errors.ts";
import { useMutation, useQuery } from "./react.ts";
import { parseToolApprovalDetails } from "./tool-approval/parse.ts";
import type { ToolApprovalDetails } from "./tool-approval/types.ts";
import {
  type ApprovalView,
  getApprovalView,
  getDecision,
  needsApp,
  needsAutomation,
  needsServers,
} from "./tool-approval/view.ts";

/** Longer than a double tap. */
const SETTLE_MS = 1_000;

function useIsSettled(value: string): boolean {
  const [settled, setSettled] = useState<string | null>(null);
  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- waits for the time to pass
  useEffect(() => {
    const timeout = setTimeout(() => setSettled(value), SETTLE_MS);
    return () => clearTimeout(timeout);
  }, [value]);
  return settled === value;
}

/** A background task has calls of its own, which the user approves in the thread. */
export type CallAddress = { chatId: string; callId: string };

export type Approvals = {
  decide: (call: CallAddress, decision: ToolCallDecision) => void;
  canDecide: boolean;
  getError: (call: CallAddress) => ClientError | null;
};

const toKey = ({ chatId, callId }: CallAddress) => `${chatId} ${callId}`;

/** All that the user can decide on in this chat. Nothing in a task, because the thread asks for it. */
function findWaitingCalls(chat: Chat, tasks: readonly Task[]): CallAddress[] {
  const parts = chat.messages.flatMap((message) => message.parts);
  return [
    { id: chat.id, parts: chat.parentId === null ? parts : [] },
    ...tasks.map(({ id, requests }) => ({ id, parts: requests })),
  ].flatMap(({ id: chatId, parts: asked }) =>
    asked.flatMap((part) =>
      part.type === "tool-call" && part.state === "waiting" ? { chatId, callId: part.id } : [],
    ),
  );
}

/** The next card moves to the place of one that goes away, so a second tap must not decide on it. */
export function useApprovals(
  chat: Chat | undefined,
  tasks: readonly Task[] | undefined,
  reload: () => void,
): Approvals {
  const waiting = chat ? findWaitingCalls(chat, tasks ?? []).map(toKey) : [];
  const isSettled = useIsSettled(waiting.join(","));
  const sending = useMutation(decideToolCall);
  const [decided, setDecided] = useState<string | null>(null);
  const { error } = sending;
  // Until the chat hears that the call moved on.
  const isDeciding =
    sending.isPending || (sending.isSuccess && decided !== null && waiting.includes(decided));

  return {
    decide: (call, decision) => {
      setDecided(toKey(call));
      // The call can have moved on already.
      sending.run({ ...call, decision }, { onError: reload });
    },
    canDecide: isSettled && !isDeciding,
    getError: (call) => (decided === toKey(call) ? error : null),
  };
}

/** Whether the chat shows the call by itself, apart from the other things that the AI did. */
export const isApprovalVisible = (call: ToolCallPart) =>
  call.state === "waiting" ||
  getDecision(call, parseToolApprovalDetails(call.name, call.input)) !== null;

type ApprovalState = {
  /** Null until it can say what the call changes. */
  view: ApprovalView | null;
  /** Null while the call waits. */
  decision: string | null;
  error: ClientError | null;
};

export function useApprovalView(
  call: ToolCallPart,
  { isPaused = false }: { isPaused?: boolean } = {},
): ApprovalState {
  const details = parseToolApprovalDetails(call.name, call.input);
  const decision = getDecision(call, details);
  const isWaiting = call.state === "waiting";
  const query = isWaiting ? automationsForApprovalQuery(call.id) : automationsQuery();
  const { data, error } = useQuery(needsAutomation(details) ? query : null, { isPaused });
  const current = findAutomation(data, details);
  const usesServers = needsServers(details, current);
  const connected = useQuery(usesServers ? mcpServersQuery() : null, { isPaused });
  const servers = usesServers ? connected.data : [];
  // Once the app is saved, there is nothing left to compare with.
  const comparesApp = isWaiting && needsApp(details);
  const apps = useQuery(comparesApp ? appsQuery() : null, { isPaused });
  const isKnown =
    (!needsAutomation(details) || !isWaiting || data !== undefined) &&
    (!comparesApp || apps.data !== undefined);
  return {
    view:
      isKnown && servers
        ? getApprovalView(call, details, current, servers, findApp(apps.data, details))
        : null,
    decision,
    // The number of the automation is enough for a call that is over.
    error: (isWaiting ? error : null) ?? connected.error ?? apps.error,
  };
}

const findApp = (apps: readonly AppSummary[] | undefined, details: ToolApprovalDetails) =>
  details.kind === "save_app"
    ? (apps?.find(({ slug }) => slug === details.input.name) ?? null)
    : null;

function findAutomation(
  automations: readonly AutomationRecord[] | undefined,
  details: ToolApprovalDetails,
): AutomationRecord | null {
  if (details.kind !== "update_automation" && details.kind !== "delete_automation") {
    return null;
  }
  return automations?.find(({ id }) => id === details.input.id) ?? null;
}
