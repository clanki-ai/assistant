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
