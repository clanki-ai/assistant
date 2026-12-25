import { runApiHandler } from "#/lib/api/response.ts";
import { requireUserId } from "#/lib/integrations/session.ts";

/** Checks the session itself, so a gap in the request middleware does not expose data. */
export async function runAuthenticatedApiHandler(
  request: Request,
  fn: (userId: string) => Promise<Response>,
): Promise<Response> {
  return runApiHandler(async () => {
    return fn(await requireUserId(request));
  });
}
