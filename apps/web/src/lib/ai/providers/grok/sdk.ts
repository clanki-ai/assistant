/**
 * The only file that names the vendor's package. Grok Build used to be called
 * Cursor, and its SDK is still published under that name.
 */
import { Agent, Cursor } from "@cursor/sdk";

export type {
  AgentOptions,
  InteractionUpdate,
  LocalAgentStore,
  ModelSelection,
  RunResult,
  SDKCustomTool,
  SDKModel,
} from "@cursor/sdk";
export {
  AuthenticationError,
  emptyFs,
  FileCredentialStore,
  JsonlLocalAgentStore,
} from "@cursor/sdk";
export { Agent };
export const { auth, models } = Cursor;

/** Moves the SDK's own files out of the user's home. It takes this only from the environment. */
export function setSdkDirectory(directory: string) {
  process.env.CURSOR_DATA_DIR = directory;
  process.env.CURSOR_CONFIG_DIR = directory;
}
