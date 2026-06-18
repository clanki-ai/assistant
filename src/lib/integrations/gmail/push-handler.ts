import { decodeGmailPushNotification, parsePubSubPushBody, verifyGmailPushToken } from "./push.ts";
import { handleGmailPushNotification } from "../sync.ts";

type PushExecutionContext = Pick<ExecutionContext, "waitUntil">;

export async function handleGmailPushHttpRequest(
  request: Request,
  ctx: PushExecutionContext,
): Promise<Response> {
  if (!verifyGmailPushToken(request)) {
    const requestToken = new URL(request.url).searchParams.get("token");
    console.warn("Gmail push rejected: verification token mismatch", {
      hasRequestToken: requestToken !== null,
      requestTokenLength: requestToken?.length ?? 0,
    });
    return new Response("Unauthorized", { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return new Response("Invalid JSON", { status: 400 });
  }

  const pushBody = parsePubSubPushBody(body);
  if (!pushBody) {
    return new Response("Invalid push payload", { status: 400 });
  }

  const notification = decodeGmailPushNotification(pushBody);
  if (!notification) {
    return new Response("Invalid push payload", { status: 400 });
  }

  ctx.waitUntil(
    (async () => {
      try {
        const result = await handleGmailPushNotification(notification);
        console.info("Gmail push handled", {
          emailAddress: notification.emailAddress,
          historyId: notification.historyId,
          result,
        });
      } catch (error) {
        console.error("Gmail push sync failed", {
          emailAddress: notification.emailAddress,
          historyId: notification.historyId,
          error,
        });
      }
    })(),
  );

  return new Response(null, { status: 204 });
}
