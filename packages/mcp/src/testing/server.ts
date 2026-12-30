import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

import { jsonRecordSchema, parseJsonRecord, parseOrNull } from "@clanki/contracts/parse";

type Tool = {
  name: string;
  description?: string;
  inputSchema: object;
  outputSchema?: object;
  annotations?: { readOnlyHint?: boolean };
};

const TOOLS: Tool[] = [
  {
    name: "search_notes",
    description: "Finds notes by their text.",
    inputSchema: {},
    annotations: { readOnlyHint: true },
  },
  { name: "create_note", description: "Writes a new note in a notebook.", inputSchema: {} },
  { name: "list_notebooks", inputSchema: {} },
];

const MODERN_VERSION = "2026-07-28";

/** The inputs that a tool marks with `x-mcp-header` must also be in the headers, as GitHub wants. */
function findHeaderMismatch(tool: Tool | undefined, input: unknown, request: IncomingMessage) {
  const properties = parseOrNull(jsonRecordSchema, tool?.inputSchema)?.properties;
  const values = parseOrNull(jsonRecordSchema, input);
  return Object.entries(parseOrNull(jsonRecordSchema, properties) ?? {}).find(([key, property]) => {
    const header = parseOrNull(jsonRecordSchema, property)?.["x-mcp-header"];
    return (
      typeof header === "string" &&
      values?.[key] !== undefined &&
      request.headers[`mcp-param-${header.toLowerCase()}`] !== values[key]
    );
  })?.[0];
}

type ToolCall = { name: unknown; input: unknown };

async function readText(request: IncomingMessage): Promise<string> {
  let text = "";
  for await (const chunk of request) {
    text += String(chunk);
  }
  return text;
}

function sendJson(response: ServerResponse, status: number, value: unknown): void {
  response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value));
}

type Options = {
  port?: number;
  needsSignIn?: boolean;
  /** Refuses clients that do not speak the version of 2026-07-28. */
  isModern?: boolean;
  /** With one, it is like GitHub: no app can register itself, and users sign in with a code. */
  clientId?: string;
  /** In seconds, between two questions whether the user typed the code. */
  interval?: number;
};

/** An MCP server for made-up notes, with its own sign-in that approves everybody at once. */
export async function startNotesServer({
  port = 0,
  needsSignIn = true,
  isModern = false,
  clientId: knownClient,
  interval = 0.01,
}: Options = {}) {
  const clients = new Set(knownClient === undefined ? [] : [knownClient]);
  /** What it answers about each code, by the secret that belongs to it. */
  const deviceCodes = new Map<string, string>();
  const codes = new Map<string, string | null>();
  const accessTokens = new Set<string>();
  const refreshTokens = new Set<string>();
  /** Everything that must never leave the credential store. */
  const secrets: string[] = [];
  let tools = TOOLS;
  const calls: ToolCall[] = [];
  /** What the server sends back for a call, as `result` or `error`. */
  let answerCall = (call: ToolCall): Record<string, unknown> => ({
    result: { content: [{ type: "text", text: `Did ${String(call.name)}` }] },
  });
  /** What a request that is signed in waits for. */
  let holdAnswer: (() => Promise<unknown>) | null = null;
  let origin = "";

  const issue = (kind: string, valid: Set<string>) => {
    const token = `${kind}-${randomUUID()}`;
    secrets.push(token);
    valid.add(token);
    return token;
  };

  const answerMcp = async (request: IncomingMessage, response: ServerResponse) => {
    const token = request.headers.authorization?.replace("Bearer ", "") ?? "";
    if (needsSignIn && !accessTokens.has(token)) {
      const metadata = `${origin}/.well-known/oauth-protected-resource/mcp`;
      response.setHeader("www-authenticate", `Bearer resource_metadata="${metadata}"`);
      sendJson(response, 401, { error: "invalid_token" });
      return;
    }
    await holdAnswer?.();
    if (request.method !== "POST") {
      response.writeHead(405).end();
      return;
    }
    const { id, method, params } = parseJsonRecord(await readText(request));
    if (isModern && request.headers["mcp-protocol-version"] !== MODERN_VERSION) {
      const error = {
        code: -32022,
        message: "Unsupported protocol version",
        data: { supported: [MODERN_VERSION] },
      };
      sendJson(response, 400, { jsonrpc: "2.0", id, error });
      return;
    }
    const serverInfo = { name: "acme-notes", title: "Acme Notes", version: "1.0.0" };
    const complete = isModern
      ? {
          resultType: "complete",
          ttlMs: 0,
          cacheScope: "private",
          _meta: { "io.modelcontextprotocol/serverInfo": serverInfo },
        }
      : {};
    const results = new Map<unknown, unknown>([
      ...(isModern
        ? [
            [
              "server/discover",
              { ...complete, supportedVersions: [MODERN_VERSION], capabilities: { tools: {} } },
            ] as const,
          ]
        : []),
      [
        "initialize",
        {
          protocolVersion: parseOrNull(jsonRecordSchema, params)?.protocolVersion,
          capabilities: { tools: {} },
          serverInfo,
        },
      ],
      [
        "tools/list",
        {
          ...complete,
          tools: tools.map((tool) => ({
            ...tool,
            inputSchema: { type: "object", ...tool.inputSchema },
          })),
        },
      ],
    ]);
    if (id === undefined) {
      response.writeHead(202).end();
    } else if (method === "tools/call") {
      const given = parseOrNull(jsonRecordSchema, params);
      const call = { name: given?.name, input: given?.arguments };
      const mismatch = isModern
        ? findHeaderMismatch(
            tools.find(({ name }) => name === call.name),
            call.input,
            request,
          )
        : undefined;
      if (mismatch !== undefined) {
        const error = { code: -32020, message: `Header mismatch for parameter ${mismatch}` };
        sendJson(response, 400, { jsonrpc: "2.0", id, error });
        return;
      }
      calls.push(call);
      const { result, ...rest } = answerCall(call);
      const completed = { ...complete, ...parseOrNull(jsonRecordSchema, result) };
      sendJson(response, 200, {
        jsonrpc: "2.0",
        id,
        ...rest,
        ...(result === undefined ? {} : { result: completed }),
      });
    } else {
      const error = { code: -32601, message: "Method not found" };
      sendJson(response, 200, {
        jsonrpc: "2.0",
        id,
        ...(results.has(method) ? { result: results.get(method) } : { error }),
      });
    }
  };

  const authorize = (query: URLSearchParams, response: ServerResponse) => {
    const code = randomUUID();
    secrets.push(code);
    codes.set(code, query.get("code_challenge"));
    const back = new URL(query.get("redirect_uri") ?? "");
    back.searchParams.set("code", code);
    back.searchParams.set("state", query.get("state") ?? "");
    back.searchParams.set("iss", origin);
    response.writeHead(302, { location: back.href }).end();
  };

  const giveTokens = async (request: IncomingMessage, response: ServerResponse) => {
    const form = new URLSearchParams(await readText(request));
    const deviceCode = form.get("device_code") ?? "";
    const refusal = deviceCodes.get(deviceCode);
    if (refusal !== undefined && refusal !== "") {
      sendJson(response, 200, { error: refusal });
      return;
    }
    const code = form.get("code") ?? "";
    const challenge = createHash("sha256")
      .update(form.get("code_verifier") ?? "")
      .digest("base64url");
    const isAllowed =
      form.get("grant_type") === "refresh_token"
        ? refreshTokens.delete(form.get("refresh_token") ?? "")
        : deviceCodes.delete(deviceCode) || (codes.get(code) === challenge && codes.delete(code));
    if (!isAllowed || !clients.has(form.get("client_id") ?? "")) {
      sendJson(response, 400, { error: "invalid_grant", error_description: "secret-reason" });
      return;
    }
    sendJson(response, 200, {
      access_token: issue("access", accessTokens),
      refresh_token: issue("refresh", refreshTokens),
      token_type: "Bearer",
      expires_in: 3600,
    });
  };

  const giveCode = (response: ServerResponse) => {
    const deviceCode = `device-${randomUUID()}`;
    secrets.push(deviceCode);
    deviceCodes.set(deviceCode, "authorization_pending");
    sendJson(response, 200, {
      device_code: deviceCode,
      user_code: "ABCD-1234",
      verification_uri: `${origin}/device`,
      expires_in: 900,
      interval,
    });
  };

  const register = async (request: IncomingMessage, response: ServerResponse) => {
    const clientId = `client-${randomUUID()}`;
    clients.add(clientId);
    sendJson(response, 201, { ...parseJsonRecord(await readText(request)), client_id: clientId });
  };

  const answer = async (request: IncomingMessage, response: ServerResponse) => {
    const { pathname, searchParams } = new URL(request.url ?? "/", origin);
    switch (pathname) {
      case "/mcp":
        return answerMcp(request, response);
      case "/.well-known/oauth-protected-resource/mcp": {
        sendJson(response, 200, {
          resource: `${origin}/mcp`,
          authorization_servers: [origin],
        });
        return;
      }
      case "/.well-known/oauth-authorization-server": {
        sendJson(response, 200, {
          issuer: origin,
          authorization_endpoint: `${origin}/authorize`,
          token_endpoint: `${origin}/token`,
          ...(knownClient === undefined
            ? { registration_endpoint: `${origin}/register` }
            : { device_authorization_endpoint: `${origin}/device/code` }),
          response_types_supported: ["code"],
          code_challenge_methods_supported: ["S256"],
          authorization_response_iss_parameter_supported: true,
          token_endpoint_auth_methods_supported: ["none"],
        });
        return;
      }
      case "/register":
        return register(request, response);
      case "/device/code": {
        giveCode(response);
        return;
      }
      case "/authorize": {
        authorize(searchParams, response);
        return;
      }
      case "/token":
        return giveTokens(request, response);
      default: {
        sendJson(response, 404, { error: "not_found" });
      }
    }
  };

  const server = createServer((request, response) => {
    answer(request, response).catch((error: unknown) => response.destroy(new Error(String(error))));
  });
  await once(server.listen(port, "127.0.0.1"), "listening");
  const address = server.address();
  origin = `http://127.0.0.1:${typeof address === "object" ? address?.port : port}`;

  return {
    url: `${origin}/mcp`,
    secrets,
    calls,
    setTools: (names: string[]) => {
      tools = names.map(
        (name) => TOOLS.find((tool) => tool.name === name) ?? { name, inputSchema: {} },
      );
    },
    changeTool: (name: string, change: Partial<Tool>) => {
      tools = tools.map((tool) => (tool.name === name ? { ...tool, ...change } : tool));
    },
    onCall: (next: typeof answerCall) => {
      answerCall = next;
    },
    onSignedInRequest: (next: () => Promise<unknown>) => {
      holdAnswer = next;
    },
    /** What the user does with every code: `""` lets the app in, and otherwise it is the error. */
    answerCodes: (refusal: string) => {
      for (const deviceCode of deviceCodes.keys()) {
        deviceCodes.set(deviceCode, refusal);
      }
    },
    endAccess: () => accessTokens.clear(),
    /** Also the tokens that renew the access. */
    revoke: () => {
      accessTokens.clear();
      refreshTokens.clear();
    },
    close: async () => {
      server.closeAllConnections();
      server.close();
      await once(server, "close");
    },
  };
}
