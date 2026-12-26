import { isAppError } from "@clanki/contracts/errors";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";

/** The model gets the message of an error, so details of unexpected ones are only reported. */
export async function runAgentTool<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (isAppError(error)) {
      throw error;
    }

    captureUnexpectedError(error, { source: "agent_tool" });
    throw new Error("An unexpected error occurred", { cause: error });
  }
}
