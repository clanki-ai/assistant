import { isAppError } from "#/lib/errors.ts";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";

export type OntologyToolError = {
  error: {
    code: string;
    message: string;
  };
};

export type OntologyToolSuccess<T> = {
  data: T;
};

export type OntologyToolResult<T> = OntologyToolSuccess<T> | OntologyToolError;

export async function runOntologyTool<T>(fn: () => Promise<T>): Promise<OntologyToolResult<T>> {
  try {
    const data = await fn();
    return { data };
  } catch (error) {
    if (isAppError(error)) {
      return { error: { code: error.code, message: error.message } };
    }

    captureUnexpectedError(error, { source: "ontology_tool" });
    return {
      error: {
        code: "internal_error",
        message: "An unexpected error occurred",
      },
    };
  }
}
