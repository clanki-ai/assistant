import { isOntologyError } from "#/lib/ontology/errors.ts";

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
    if (isOntologyError(error)) {
      return { error: { code: error.code, message: error.message } };
    }

    console.error(error);
    return {
      error: {
        code: "internal_error",
        message: "An unexpected error occurred",
      },
    };
  }
}
