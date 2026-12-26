import type { AutomationRecord } from "@clanki/contracts/automations/types";

type WithCreatedAt = {
  createdAt: Date;
};

export function serializeCreatedAt<T extends WithCreatedAt>(
  record: T,
): Omit<T, "createdAt"> & { createdAt: string } {
  return {
    ...record,
    createdAt: record.createdAt.toISOString(),
  };
}

export function serializeAutomation(record: AutomationRecord): Omit<
  AutomationRecord,
  "createdAt" | "updatedAt"
> & {
  createdAt: string;
  updatedAt: string;
} {
  return {
    ...record,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}
