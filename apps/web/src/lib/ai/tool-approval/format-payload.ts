export function formatApprovalPayload(value: unknown) {
  return JSON.stringify(value, null, 2);
}
