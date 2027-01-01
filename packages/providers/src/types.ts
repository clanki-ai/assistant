import type { ChatFileMimeType } from "@clanki/contracts/chats/files";
import type { ToolOrigin } from "@clanki/contracts/chats/tool-calls";
import type { Question, QuestionReply } from "@clanki/contracts/chats/questions";
import type { UsageLimit } from "@clanki/contracts/providers/limits";
import type { ProviderStatus } from "@clanki/contracts/providers/status";
import type * as Effect from "effect/Effect";
import type * as Scope from "effect/Scope";
import type * as Stream from "effect/Stream";
import type { z } from "zod";

import type {
  AiError,
  AnswerRefused,
  CallNotWaiting,
  ProviderUnavailable,
  QuestionNotOpen,
  SessionBusy,
  SignInRequired,
  ToolFailed,
} from "./errors.ts";
import type { ToolCallStore } from "./tool-calls.ts";

export type ProviderModel = {
  id: string;
  name: string;
  isDefault: boolean;
};

export type SignInMethod = { id: string; name: string };

export type SignInOptions = {
  /** One of `signInMethods`, or the first. */
  method?: SignInMethod | undefined;
  /** `localUrl` needs no code, but works only in a browser on this computer. */
  onUrl: (url: string, localUrl?: string) => void | Promise<void>;
  readCode: () => Promise<string>;
};

export type AgentTool = {
  name: string;
  description: string;
  inputSchema: Pick<z.ZodType, "~standard">;
  /**
   * An effect runs for each call, for what the user can change while the turn runs. A function gets the
   * input that was checked and prepared.
   */
  needsApproval: boolean | Effect.Effect<boolean> | ((input: unknown) => Effect.Effect<boolean>);
  /** Once it worked, the answer is complete, also without any text. */
  endsTurn?: boolean | undefined;
  /** Only to show and record it. */
  origin?: ToolOrigin | undefined;
  /**
   * Turns the input into what `execute` gets, before it is recorded and shown. For what the user has to
   * see but the model does not say, such as what an event is now. When it fails, nobody is asked.
   */
  prepare?: AgentTool["execute"] | undefined;
  /**
   * Nothing interrupts it, not even the end of the turn. One that takes long should end by itself when
   * `turnEnd` aborts. A text goes to the model as it is, and anything else as JSON.
   */
  execute: (
    input: unknown,
    turnEnd: AbortSignal,
    callId: string,
  ) => Effect.Effect<unknown, ToolFailed>;
};

export type SessionOptions = {
  systemPrompt: string;
  tools: readonly AgentTool[];
  toolCalls: ToolCallStore;
  /** Lets the model search the web at the vendor. It gets results, but cannot open pages. */
  webSearch?: boolean;
  /** Lets the model ask the user questions with choices, if the vendor has a tool for that. */
  questions?: boolean;
  model?: string;
  /** A UUID. */
  id?: string;
  mustExist?: boolean;
  /** How often the model may be called for one message. It can call many tools in one such step. */
  maxSteps?: number;
  /**
   * What the model must hear again once the vendor replaced the conversation with a summary. The
   * event `forgot` comes instead when the vendor takes no text at that moment.
   */
  recall?: Effect.Effect<string>;
};

export type UserMessage = {
  text: string;
  /** Base64. */
  images?: ReadonlyArray<{ data: string; mimeType: ImageType }>;
  /** Base64. Only of the `fileTypes` of the provider. */
  files?: ReadonlyArray<{ name: string; data: string; mimeType: ChatFileMimeType }>;
};

type ImageType = "image/png" | "image/jpeg" | "image/gif" | "image/webp";

export type SessionEvent =
  | { type: "text"; delta: string }
  | { type: "reasoning"; delta: string }
  /** `input` is exactly what will run. */
  | {
      type: "tool-call";
      id: string;
      name: string;
      origin?: ToolOrigin;
      input: unknown;
      needsApproval: boolean;
    }
  | { type: "tool-running"; id: string }
  | { type: "tool-finished"; id: string; outcome: ToolOutcome }
  | { type: "question"; id: string; questions: readonly Question[] }
  | { type: "question-answered"; id: string; reply: QuestionReply }
  /** A summary replaced the conversation, so the model may miss what it was told in there. */
  | { type: "forgot" }
  | { type: "done"; stopped: boolean };

export type ToolOutcome = "finished" | "failed" | "denied" | "cancelled";

export type AgentSession = {
  readonly id: string;
  readonly isSaved: boolean;
  /** Closing the scope stops the turn. Read on after that, for how the open calls ended. */
  send: (
    message: UserMessage,
  ) => Effect.Effect<Stream.Stream<SessionEvent, AiError>, SessionBusy, Scope.Scope>;
  /** An approval succeeds once the tool starts, and fails when the turn ends before that. */
  decide: (callId: string, approved: boolean) => Effect.Effect<void, CallNotWaiting>;
  answer: (
    questionId: string,
    reply: QuestionReply,
  ) => Effect.Effect<void, AnswerRefused | QuestionNotOpen>;
  /** Waits for a running tool up to 10 s, and as long again for a store that does not respond. */
  readonly stop: Effect.Effect<void>;
};

export type GenerateOptions = {
  systemPrompt: string;
  prompt: string;
  /** JSON Schema of an object. */
  schema: Record<string, unknown>;
  model?: string;
  /** None may need approval, because nobody is there to give it. */
  tools?: readonly AgentTool[];
  /** As for a session. */
  maxSteps?: number;
};

export type AiProvider = {
  readonly displayName: string;
  readonly sharesSignIn: boolean;
  /** What the vendor takes as it is, besides images. */
  readonly fileTypes: readonly ChatFileMimeType[];
  readonly needsSignInCode: boolean;
  readonly signInMethods: readonly SignInMethod[];
  readonly status: Effect.Effect<ProviderStatus>;
  /** Installs or updates the program that it needs. Null when it needs none. */
  readonly install: Effect.Effect<void, AiError> | null;
  signIn: (options: SignInOptions) => Effect.Effect<void, AiError>;
  readonly signOut: Effect.Effect<void, ProviderUnavailable>;
  readonly models: Effect.Effect<ProviderModel[], ProviderUnavailable | SignInRequired>;
  /** Empty when the plan has none, so never when they could not be read. */
  readonly limits: Effect.Effect<UsageLimit[], ProviderUnavailable | SignInRequired>;
  openSession: (options: SessionOptions) => AgentSession;
  /** The answer is not checked against `schema`. */
  generate: (options: GenerateOptions) => Effect.Effect<unknown, AiError>;
};
