export class OntologyError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "OntologyError";
  }
}

export function isOntologyError(error: unknown): error is OntologyError {
  return error instanceof OntologyError;
}
