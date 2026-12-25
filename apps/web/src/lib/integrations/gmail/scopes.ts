export const GMAIL_READONLY_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";

export function accountHasGmailScope(scope: string | null | undefined): boolean {
  if (!scope) {
    return false;
  }

  return scope.split(/[\s,]+/).includes(GMAIL_READONLY_SCOPE);
}
