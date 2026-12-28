import { createHash } from "node:crypto";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createRequire, Module } from "node:module";
import { buffer } from "node:stream/consumers";

import { z } from "zod";

type Json = Record<string, unknown>;
type Message = { toBinary: () => Uint8Array; toJson: () => unknown };
type MessageClass = {
  fromJson: (json: unknown) => Message;
  fromBinary: (bytes: Uint8Array) => Message;
  $: () => unknown[];
};
type CommonJsModule = {
  exports: unknown;
  paths: string[];
  _compile: (source: string, file: string) => void;
};

const messageSchema = z.record(z.string(), z.unknown());
const toolCallSchema = z.object({ toolCallId: z.string() });
const answerSchema = z.object({ execClientMessage: z.looseObject({ id: z.number() }) });
const refusalSchema = z.object({
  execClientControlMessage: z.object({ throw: z.looseObject({ id: z.number() }) }),
});
const requestIdSchema = z.object({ requestId: z.string() });
const appendSchema = z.object({
  data: z.string().default(""),
  dataBinary: z.string().optional(),
  requestId: requestIdSchema,
});

/**
 * The SDK does not export its messages, so this loads a second copy of its bundle that does. An SDK
 * upgrade that changes the bundle fails here, so update this first.
 */
function loadProtocol() {
  const file = createRequire(import.meta.url).resolve("@cursor/sdk");
  const source = readFileSync(file, "utf8");
  const exportStatement = /module\.exports=\w+\}\)\(\);\s*(?:\/\/# sourceMappingURL=.*)?\s*$/;
  if (!exportStatement.test(source)) {
    throw new Error("The SDK bundle changed: update the fake backend");
  }

  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- not in Node's types
  const bundle = new Module(file) as unknown as CommonJsModule;
  bundle.paths = createRequire(file).resolve.paths("x") ?? [];
  // oxlint-disable-next-line eslint/no-underscore-dangle -- the loader's own method
  bundle._compile(source.replace(exportStatement, "module.exports=i})();"), file);
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the bundle's own `require`
  const load = bundle.exports as (id: string) => Record<string, Partial<MessageClass>>;

  const find = (module: string, name: string): MessageClass => {
    const match = Object.values(load(`../proto/dist/generated/${module}.js`)).find((entry) =>
      String(entry.$?.().at(0)).startsWith(name),
    );
    if (!match) {
      throw new Error(`The SDK no longer has ${name}: update the fake backend`);
    }
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- generated message class
    return match as MessageClass;
  };

  return {
    ServerMessage: find("agent/v1/agent_service_pb", "AgentServerMessage|"),
    ClientMessage: find("agent/v1/agent_service_pb", "AgentClientMessage|"),
    AppendRequest: find("aiserver/v1/bidi_pb", "BidiAppendRequest|"),
    ErrorDetails: find("aiserver/v1/utils_pb", "ErrorDetails|"),
    RequestId: find("aiserver/v1/bidi_pb", "BidiRequestId|"),
  };
}

function envelope(flags: number, data: Uint8Array): Buffer {
  const header = Buffer.alloc(5);
  header.writeUInt8(flags, 0);
  header.writeUInt32BE(data.byteLength, 1);
  return Buffer.concat([header, data]);
}

export class BackendRun {
  readonly received: Json[] = [];
  private wake: PromiseWithResolvers<void> = Promise.withResolvers();

  readonly headers: IncomingMessage["headers"];
  readonly closed: Promise<unknown>;
  /** With this, the run ends once the script is over. */
  failure: string | undefined;
  private readonly send: (message: Json) => void;

  constructor(
    headers: IncomingMessage["headers"],
    closed: Promise<unknown>,
    send: (message: Json) => void,
  ) {
    this.headers = headers;
    this.closed = closed;
    this.send = send;
  }

  saveModelMessage(content: Json[]) {
    this.save(JSON.stringify({ id: "1", role: "assistant", content }));
  }

  save(blob: string): string {
    const blobId = createHash("sha256").update(blob).digest("base64");
    this.send({
      kvServerMessage: {
        id: 1,
        setBlobArgs: { blobId, blobData: Buffer.from(blob).toString("base64") },
      },
    });
    return blobId;
  }

  /** What Grok's servers do by themselves when a conversation nears the limit of the model. */
  compact(summary: string) {
    this.update({ summaryStarted: {} });
    this.update({ summary: { summary } });
    const message = this.save(JSON.stringify({ role: "user", content: summary }));
    this.send({
      conversationCheckpointUpdate: { rootPromptMessagesJson: [message], selfSummaryCount: 1 },
    });
    this.update({ summaryCompleted: {} });
  }

  update(update: Json) {
    this.send({ interactionUpdate: update });
  }

  async exec(id: number, args: Json): Promise<Json> {
    const toolCalls = Object.values(args).map((value) => ({
      type: "tool-call",
      toolCallId: toolCallSchema.parse(value).toolCallId,
    }));
    // The SDK holds a call back until it has saved a checkpoint that lists it.
    this.send({
      conversationCheckpointUpdate: { pendingToolCalls: [JSON.stringify({ content: toolCalls })] },
    });
    this.send({ execServerMessage: { id, execId: `exec-${id}`, ...args } });

    return this.waitFor((message) => {
      const answer = answerSchema.safeParse(message).data?.execClientMessage;
      const refusal = refusalSchema.safeParse(message).data?.execClientControlMessage.throw;
      return [answer, refusal].find((candidate) => candidate?.id === id);
    });
  }

  async waitFor<T>(select: (message: Json) => T | undefined): Promise<T> {
    const timeout = AbortSignal.timeout(5000);
    const hangUp = this.closed.then(() => {
      throw new Error("The SDK hung up");
    });
    for (;;) {
      for (const message of this.received) {
        const match = select(message);
        if (match !== undefined) {
          return match;
        }
      }
      if (timeout.aborted) {
        throw new Error(`No answer from the SDK. Received: ${JSON.stringify(this.received)}`);
      }
      await Promise.race([this.wake.promise, hangUp, once(timeout, "abort")]);
    }
  }

  fail(error: string) {
    this.failure = error;
  }

  receive(message: Json) {
    this.received.push(message);
    this.wake.resolve();
    this.wake = Promise.withResolvers();
  }
}

export async function startFakeBackend(script: (run: BackendRun) => Promise<void>) {
  const protocol = loadProtocol();
  const runs = new Map<string, PromiseWithResolvers<BackendRun>>();
  const started: BackendRun[] = [];
  let connections = 0;
  let refusing = false;
  let usage: Json = {};
  const usageRequests: Array<IncomingMessage["headers"]> = [];

  /** The SDK opens a run and sends its first message at the same time, in any order. */
  const getRun = (id: string) => {
    const run = runs.get(id) ?? Promise.withResolvers<BackendRun>();
    runs.set(id, run);
    return run;
  };

  const describeFailure = (error: string) => {
    // The SDK passes on the code only when there is a text as well.
    // Without `isRetryable`, which the SDK sets on its own errors, it tries again for 15 seconds.
    const details = protocol.ErrorDetails.fromJson({
      error,
      details: { title: "No", isRetryable: false },
    });
    const value = Buffer.from(details.toBinary()).toString("base64");
    return {
      error: {
        code: "resource_exhausted",
        message: "Error",
        details: [{ type: "aiserver.v1.ErrorDetails", value }],
      },
    };
  };

  const handle = async (request: IncomingMessage, response: ServerResponse) => {
    const body = await buffer(request);
    const url = request.url ?? "";
    const json = (value: unknown) => {
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify(value));
    };

    if (refusing) {
      response.statusCode = 401;
      json({ error: { code: "unauthenticated", message: "No" } });
    } else if (url.includes("exchange_user_api_key")) {
      json({ accessToken: "a.b.c", refreshToken: "r" });
    } else if (url.endsWith("/GetCurrentPeriodUsage")) {
      usageRequests.push(request.headers);
      json(usage);
    } else if (url.includes("/v1/models")) {
      json({
        items: [
          { id: "grok-test", displayName: "Grok Test" },
          { id: "grok-other", displayName: "Grok Other" },
        ],
      });
    } else if (url.endsWith("/RunSSE")) {
      const { requestId } = requestIdSchema.parse(
        protocol.RequestId.fromBinary(body.subarray(5)).toJson(),
      );
      const run = new BackendRun(request.headers, once(response, "close"), (message) => {
        response.write(envelope(0, protocol.ServerMessage.fromJson(message).toBinary()));
      });
      response.setHeader("content-type", "application/connect+proto");
      response.flushHeaders();
      started.push(run);
      connections += 1;
      response.once("close", () => {
        connections -= 1;
      });
      getRun(requestId).resolve(run);
      await script(run);
      response.end(
        envelope(2, Buffer.from(JSON.stringify(run.failure ? describeFailure(run.failure) : {}))),
      );
    } else if (url.endsWith("/BidiAppend")) {
      const append = appendSchema.parse(protocol.AppendRequest.fromBinary(body).toJson());
      const data = append.dataBinary
        ? Buffer.from(append.dataBinary, "base64")
        : Buffer.from(append.data, "hex");
      const run = await getRun(append.requestId.requestId).promise;
      run.receive(messageSchema.parse(protocol.ClientMessage.fromBinary(data).toJson()));
      response.setHeader("content-type", "application/proto");
      response.end();
    } else if (request.headers["content-type"] === "application/proto") {
      // Settings and account lookups. An empty message means the defaults.
      response.setHeader("content-type", "application/proto");
      response.end();
    } else {
      response.statusCode = 404;
      response.end();
    }
  };

  const server = createServer((request, response) => {
    handle(request, response).catch(() => response.destroy());
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = z.object({ port: z.number() }).parse(server.address());
  process.env.CURSOR_BACKEND_URL = `http://127.0.0.1:${port}`;
  process.env.CURSOR_API_BASE_URL = `http://127.0.0.1:${port}`;

  // The SDK reads these addresses when it loads, so nothing may import it before this.
  const { Cursor } = await import("@cursor/sdk");
  Cursor.configure({ local: { useHttp1ForAgent: true } });

  return {
    started,
    isConnected: () => connections > 0,
    usageRequests,
    setUsage(next: Json) {
      usage = next;
    },
    refuseSignIn(refuse: boolean) {
      refusing = refuse;
    },
    async stop() {
      server.close();
      server.closeAllConnections();
      await once(server, "close");
    },
  };
}
