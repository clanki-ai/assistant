import { parsePositiveId } from "@clanki/contracts/api/schemas";
import { AppError } from "@clanki/contracts/errors";

export function requirePositiveIntParam(raw: string, label: string): number {
  const id = parsePositiveId(raw);
  if (id === null) {
    throw new AppError(`Invalid ${label}`, "validation_error", 400);
  }
  return id;
}
