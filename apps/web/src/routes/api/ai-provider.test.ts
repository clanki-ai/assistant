import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { requestHandler } from "@tanstack/react-start/server";
import { afterAll, expect, it, vi } from "vite-plus/test";
import { z } from "zod";

import { Route } from "./ai-provider.ts";

const dataDirectory = mkdtempSync(join(tmpdir(), "clanki-test-"));
vi.stubEnv("DATA_DIR", dataDirectory);
vi.stubEnv("AI_PROVIDER", "grok");
vi.stubEnv("AI_CHAT_MODEL", "my-chat-model");
vi.mock("#/lib/auth-session.ts", () => ({
  getSessionFromRequest: async () => ({ user: { id: "user-1" } }),
}));

afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(dataDirectory, { recursive: true, force: true });
});

it("reports the configured provider, the model in use and that it is signed out", async () => {
  const { GET } = z
    .object({ GET: z.custom<(context: { request: Request }) => Promise<Response>>() })
    .parse(Route.options.server?.handlers);
  const response = await requestHandler((request) => GET({ request }))(
    new Request("http://localhost/api/ai-provider"),
    {},
  );

  expect(await response.json()).toMatchObject({
    data: {
      configured: "grok",
      provider: { models: { chat: "my-chat-model" }, status: { state: "signed-out" } },
    },
  });
});
