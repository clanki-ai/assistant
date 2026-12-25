export function shouldBootstrapGmailSync(cursorBefore: string | null): boolean {
  return !cursorBefore;
}
