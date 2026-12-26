import type { ProviderStatus } from "@clanki/contracts/providers/status";
import type * as Effect from "effect/Effect";
import type * as Scope from "effect/Scope";
import type * as Stream from "effect/Stream";
import type { z } from "zod";

import type {
  AiError,
  CallNotWaiting,
  ProviderUnavailable,
  SessionBusy,
  SignInRequired,
  ToolFailed,
} from "./errors.ts";
import type { ToolCallStore } from "./tool-calls.ts";

export type ProviderModel = {
  id: string;
  name: string;
  /** Whether the vendor uses this one when no model is asked for. */
  isDefault: boolean;
};

export type SignInOptions = {
  /** Receives the vendor's sign-in page, to open or show to the user. */
  onUrl: (url: string) => void | Promise<void>;
  /** Asks the user for the code that the page shows. Not every vendor needs one. */
  readCode: () => Promise<string>;
};

/** One of the app's own tools, the only ones an agent gets. */
export type AgentTool = {
  name: string;
  description: string;
  /** Of any library that can also describe it as the JSON Schema of an object. */
  inputSchema: Pick<z.ZodType, "~standard">;
  /** Never runs before the user approved this call. */
  needsApproval: boolean;
  /**
   * Receives input that passed `inputSchema`. The result is sent to the model as JSON. Nothing
   * interrupts it: `signal` only tells it that the turn ended.
   */
  execute: (
    input: unknown,
    context: { callId: string; signal: AbortSignal },
  ) => Effect.Effect<unknown, ToolFailed>;
};

export type SessionOptions = {
  systemPrompt: string;
  tools: readonly AgentTool[];
  /** Remembers every call, so that none runs twice, also after a restart. */
  toolCalls: ToolCallStore;
  /** A model id of `models()`. The vendor's default when left out. */
  model?: string;
  /** A UUID to keep the conversation under. A new one when left out. */
  id?: string;
  /** Fails with `SessionLost` when the vendor has no such conversation, instead of starting one. */
  mustExist?: boolean;
  /** Model calls the agent may make for one message. */
  maxSteps?: number;
};

export type UserMessage = {
  text: string;
  /** Base64 data. */
  images?: ReadonlyArray<{ data: string; mimeType: ImageType }>;
};

type ImageType = "image/png" | "image/jpeg" | "image/gif" | "image/webp";

export type SessionEvent =
  | { type: "text"; delta: string }
  | { type: "reasoning"; delta: string }
  /** With `needsApproval`, the call waits for `decide()`. `input` is exactly what will run. */
  | { type: "tool-call"; id: string; name: string; input: unknown; needsApproval: boolean }
  | { type: "tool-running"; id: string }
  | { type: "tool-finished"; id: string; outcome: ToolOutcome; result?: string }
  /** Always the last event, unless the stream failed. */
  | { type: "done"; stopped: boolean };

export type ToolOutcome = "finished" | "failed" | "denied" | "cancelled";

/** A conversation that the vendor's agent keeps. */
export type AgentSession = {
  /** Save this to open the session again later. */
  readonly id: string;
  /** Whether the vendor has the conversation. Save this after each turn, for `mustExist`. */
  readonly isSaved: boolean;
  /**
   * Starts a turn, which belongs to the scope: closing that stops the turn, and waits until the
   * vendor's process or request is over. The events end with `done`, also after `stop`. They still
   * tell how the open calls ended, so read on after stopping.
   */
  send: (
    message: UserMessage,
  ) => Effect.Effect<Stream.Stream<SessionEvent, AiError>, SessionBusy, Scope.Scope>;
  /**
   * Answers a call that waits for approval. Fails unless this very call is waiting now. An approval
   * succeeds once the tool starts, and fails when the turn ends before that.
   */
  decide: (callId: string, approved: boolean) => Effect.Effect<void, CallNotWaiting>;
  /**
   * Ends the running turn and the vendor's process. The session can go on after it. Waits for a tool
   * that is running, up to 10 s, and as long again for a store that does not respond.
   */
  readonly stop: Effect.Effect<void>;
};

export type GenerateOptions = {
  systemPrompt: string;
  prompt: string;
  /** JSON Schema of an object. */
  schema: Record<string, unknown>;
  model?: string;
};

/** An AI vendor that the app can run on, signed in with the user's own account there. */
export type AiProvider = {
  readonly displayName: string;
  /** Signing out here also signs the vendor's own program out, for everything on this machine. */
  readonly sharesSignIn: boolean;
  /** Whether `signIn()` asks for a code from the vendor's page. */
  readonly needsSignInCode: boolean;
  /** Whether it can run on this machine and is signed in. */
  readonly status: Effect.Effect<ProviderStatus>;
  /** Interruption cancels it. */
  signIn: (options: SignInOptions) => Effect.Effect<void, AiError>;
  readonly signOut: Effect.Effect<void, ProviderUnavailable>;
  readonly models: Effect.Effect<ProviderModel[], ProviderUnavailable | SignInRequired>;
  openSession: (options: SessionOptions) => AgentSession;
  /** Removes what is kept of a conversation. Its session must not be running. */
  deleteSession: (id: string) => Effect.Effect<void>;
  /** One answer in the shape of `schema`, without tools or a session. Check it before use. */
  generate: (options: GenerateOptions) => Effect.Effect<unknown, AiError>;
};
