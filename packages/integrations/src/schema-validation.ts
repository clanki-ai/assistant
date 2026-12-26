import * as Effect from "effect/Effect";

import { AppError } from "@clanki/contracts/errors";
import type { EntityColumn } from "@clanki/contracts/ontology/types";

/** What the user made does not fit what the integration needs. */
export class SchemaConflict extends AppError {
  readonly _tag = "SchemaConflict";

  constructor(message: string) {
    super(message, "schema_conflict", 409);
  }
}

export const findMissingContractColumns = Effect.fnUntraced(function* (
  existingColumns: EntityColumn[],
  contractColumns: EntityColumn[],
) {
  const existingByName = new Map(existingColumns.map((column) => [column.name, column]));

  const missing: EntityColumn[] = [];

  for (const contractColumn of contractColumns) {
    const existing = existingByName.get(contractColumn.name);
    if (!existing) {
      missing.push(contractColumn);
      continue;
    }

    if (existing.type !== contractColumn.type) {
      return yield* Effect.fail(
        new SchemaConflict(
          `Entity column "${contractColumn.name}" has type ${existing.type}, expected ${contractColumn.type}`,
        ),
      );
    }

    if (contractColumn.required && !existing.required) {
      return yield* Effect.fail(
        new SchemaConflict(
          `Entity column "${contractColumn.name}" must be required for this integration contract`,
        ),
      );
    }
  }

  return missing;
});
