export function parseAutomationId(raw: string) {
  const id = Number.parseInt(raw, 10);
  return id > 0 ? id : null;
}
