import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { text as readText } from "node:stream/consumers";

import { z } from "zod";

/** One answer of the model. */
export type ApiAnswer =
  | { type: "text"; text: string }
  | { type: "tool_use"; id: string; name: string; input: Record<string, unknown> }
  /** Starts to answer and never finishes. */
  | { type: "hang" };

const requestSchema = z.looseObject({
  model: z.string(),
  system: z.unknown(),
  tools: z.array(z.looseObject({ name: z.string() })).default([]),
  messages: z.array(z.unknown()),
});
export type ApiRequest = z.infer<typeof requestSchema>;

/** Stands in for Anthropic's API, so the real Claude Code can run without an account. */
export async function startFakeApi() {
  let answers: Array<ApiAnswer> = [];
  let requests: Array<ApiRequest> = [];
  let status = 200;
  let connections = 0;

  const answer = async (request: IncomingMessage, response: ServerResponse) => {
    const body = await readText(request);
    if (!request.url?.startsWith("/v1/messages?") && request.url !== "/v1/messages") {
      response.writeHead(404).end("{}");
      return;
    }
    if (status !== 200) {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(
        JSON.stringify({ type: "error", error: { type: "authentication_error", message: "No" } }),
      );
      return;
    }
    const { model } = requests[requests.push(requestSchema.parse(JSON.parse(body))) - 1] ?? {};
    connections += 1;
    response.once("close", () => {
      connections -= 1;
    });

    const send = (event: { type: string } & Record<string, unknown>) => {
      response.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
    };
    const next = answers.shift() ?? { type: "text", text: "Nothing scripted." };

    response.setHeader("content-type", "text/event-stream");
    send({
      type: "message_start",
      message: {
        id: `msg_${randomUUID()}`,
        type: "message",
        role: "assistant",
        model,
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 1, output_tokens: 1 },
      },
    });
    if (next.type === "tool_use") {
      const { input, ...block } = next;
      send({ type: "content_block_start", index: 0, content_block: { ...block, input: {} } });
      send({
        type: "content_block_delta",
        index: 0,
        delta: { type: "input_json_delta", partial_json: JSON.stringify(input) },
      });
    } else {
      const text = next.type === "text" ? next.text : "Once upon a time";
      send({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
      send({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text } });
      if (next.type === "hang") {
        return;
      }
    }
    send({ type: "content_block_stop", index: 0 });
    send({
      type: "message_delta",
      delta: {
        stop_reason: next.type === "tool_use" ? "tool_use" : "end_turn",
        stop_sequence: null,
      },
      usage: { output_tokens: 1 },
    });
    send({ type: "message_stop" });
    response.end();
  };

  const server = createServer((request, response) => {
    answer(request, response).catch(() => response.destroy());
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = z.object({ port: z.number() }).parse(server.address());

  return {
    url: `http://127.0.0.1:${port}`,
    /** Sets the next answers, one for each time the model is called. */
    script(...next: Array<ApiAnswer>) {
      answers = next;
      requests = [];
      status = 200;
    },
    refuseSignIn() {
      status = 401;
    },
    requests: () => requests,
    isConnected: () => connections > 0,
    async stop() {
      server.close();
      server.closeAllConnections();
      await once(server, "close");
    },
  };
}
