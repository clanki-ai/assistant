import { Refused } from "@clanki/client/errors";

/** For `catch`, where the page itself shows that something does not exist. */
export function ignoreApiError(code: string) {
  return (error: unknown) => {
    if (!(error instanceof Refused && error.code === code)) {
      throw error;
    }
  };
}
