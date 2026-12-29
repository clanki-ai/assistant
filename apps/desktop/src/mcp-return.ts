import { once } from "node:events";
import { createServer, type ServerResponse } from "node:http";

import { mcpSignInCallbackApi } from "@clanki/contracts/api/endpoints";
import { apiFailureSchema } from "@clanki/contracts/api/schemas";
import { mcpSignInAnswerSchema, type McpSignInAnswer } from "@clanki/contracts/integrations/mcp";
import { log } from "@clanki/contracts/log";
import { parseJsonRecord, parseOrNull } from "@clanki/contracts/parse";

const escapeHtml = (text: string) =>
  text.replaceAll(/[&<>"']/g, (character) => `&#${character.codePointAt(0)};`);

function showPage(response: ServerResponse, status: number, title: string, message: string): void {
  response.writeHead(status, {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
  }).end(`<!doctype html>
<html lang="en">
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Clanki</title>
  <style>
    :root { color-scheme: light dark; font: 16px/1.5 system-ui, sans-serif; }
    body { display: grid; place-content: center; min-height: 100dvh; margin: 0; }
    main { max-width: 32rem; padding: 1.5rem; }
    h1 { font-size: 1.5rem; margin: 0 0 0.5rem; }
  </style>
  <main><h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p></main>
</html>
`);
}

/**
 * Where the browser of this computer returns to after the sign-in of an MCP server, when Clanki runs
 * on another computer. Clanki there refuses every answer without the one-time `state` of the sign-in.
 */
export function createMcpReturn(
  complete: (answer: McpSignInAnswer) => Promise<Pick<Response, "ok" | "status" | "text">>,
) {
  const finish = async (response: ServerResponse, answer: McpSignInAnswer) => {
    const failed = "Clanki is not connected";
    try {
      const result = await complete(answer);
      if (result.ok) {
        showPage(response, 200, "Connected", "You can close this page and go back to Clanki.");
        return;
      }
      const failure = parseOrNull(apiFailureSchema, parseJsonRecord(await result.text()));
      const message = failure?.error.message ?? "Go back to Clanki and try again.";
      showPage(response, result.status, failed, message);
    } catch (error) {
      log.error(error);
      showPage(response, 502, failed, "Could not reach your Clanki. Go back to it and try again.");
    }
  };

  const server = createServer(({ method, url = "" }, response) => {
    const { pathname, searchParams } = new URL(url, "http://127.0.0.1");
    const answer = parseOrNull(mcpSignInAnswerSchema, Object.fromEntries(searchParams));
    if (method !== "GET" || pathname !== mcpSignInCallbackApi.path || !answer) {
      response.writeHead(404).end();
      return;
    }
    void finish(response, answer);
  });
  let listening: Promise<unknown> | null = null;

  return {
    /** Listens from the first sign-in on. */
    async getPort(): Promise<number> {
      listening ??= once(server.listen(0, "127.0.0.1"), "listening");
      await listening;
      const address = server.address();
      if (address === null || typeof address === "string") {
        throw new Error("The server for sign-ins has no port.");
      }
      return address.port;
    },
  };
}
