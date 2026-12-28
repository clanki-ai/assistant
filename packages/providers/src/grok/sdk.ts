/** Grok Build used to be called Cursor, and its SDK is still published under that name. */
import { Cursor } from "@cursor/sdk";

export type {
  AgentOptions,
  InteractionUpdate,
  LocalAgentStore,
  ModelSelection,
  SDKCustomTool,
  SDKModel,
} from "@cursor/sdk";
export {
  Agent,
  AuthenticationError,
  emptyFs,
  FileCredentialStore,
  JsonlLocalAgentStore,
  RUN_LIMIT_REACHED_CODE,
} from "@cursor/sdk";
export const { auth, models } = Cursor;

/** The SDK takes this only from the environment. */
export function setSdkDirectory(directory: string) {
  process.env.CURSOR_DATA_DIR = directory;
  process.env.CURSOR_CONFIG_DIR = directory;
}
