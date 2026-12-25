import type { AnyTextAdapter } from "@tanstack/ai/adapters";

/** Any TanStack AI text adapter, with the model it was created for. */
export type AiTextAdapter = Omit<AnyTextAdapter, "model"> & { model: string };

export type AiProviderStatus =
  | { state: "signed-in"; account?: string; expiresAt?: Date }
  | { state: "signed-out"; message: string };

export type SignInOptions = {
  /** Receives the vendor's sign-in page, to open or show to the user. */
  onUrl: (url: string) => void;
  signal?: AbortSignal;
};

/** An AI vendor the app can run on, signed in with the user's own account there. */
export interface AiProvider {
  readonly displayName: string;
  /** Used when the config names no model. */
  readonly defaultModels: { chat: string; automation: string };
  /** Creates an adapter for one chat request or automation step. Do not share it between them. */
  createTextAdapter(model: string): AiTextAdapter;
  status(): Promise<AiProviderStatus>;
  signIn(options: SignInOptions): Promise<void>;
  signOut(): Promise<void>;
}

/** An error that trying again does not fix. */
export class AiPermanentError extends Error {}

export class AiSignInRequiredError extends AiPermanentError {
  override readonly name = "AiSignInRequiredError";
}

/** The agent stepped outside what the app allows it. */
export class AiContainmentError extends AiPermanentError {
  override readonly name = "AiContainmentError";
}
