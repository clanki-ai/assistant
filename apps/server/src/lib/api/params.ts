import { AppError } from "@clanki/contracts/errors";

export function requirePositiveIntParam(raw: string, label: string): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError(`Invalid ${label}`, "validation_error", 400);
  }
  return id;
}
