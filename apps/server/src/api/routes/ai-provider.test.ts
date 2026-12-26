import type { AiProvider, ProviderName } from "@clanki/providers";
import { createScriptedProvider } from "@clanki/providers/testing";
import * as Effect from "effect/Effect";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { stopServices } from "#/lib/services.ts";
import { callApi } from "#/test/api.ts";
import { openTestDatabase } from "@clanki/db/testing";
import { testSession } from "#/test/session.ts";

import { aiProvidersRoute as providersRoute } from "./ai-provider.ts";
import { modelsRoute } from "./ai-provider/$provider/models.ts";
import { signInCodeRoute as codeRoute } from "./ai-provider/$provider/sign-in-code.ts";
import { signInRoute } from "./ai-provider/$provider/sign-in.ts";

const providers = vi.fn<(name: ProviderName) => AiProvider>();
vi.mock(import("@clanki/providers"), async (importOriginal) => ({
  ...(await importOriginal()),
  createProvider: (name: ProviderName) => providers(name),
}));
vi.mock(import("#/lib/auth-session.ts"), () => ({
  getSessionFromRequest: () => Effect.succeed(testSession),
}));
vi.stubEnv("CLANKI_HOME", "/nonexistent");

let database: Awaited<ReturnType<typeof openTestDatabase>>;
beforeEach(async () => {
  database = await openTestDatabase();
  providers.mockReturnValue(createScriptedProvider({}));
});
afterEach(async () => {
  await stopServices();
  database.dispose();
});

const params = { provider: "claude" };

it("saves the provider and its models", async () => {
  await callApi(providersRoute, "PATCH", { body: { provider: "claude" } });
  await callApi(modelsRoute, "PATCH", { params, body: { purpose: "chat", model: "big" } });
  await callApi(modelsRoute, "PATCH", { params, body: { purpose: "automation", model: "small" } });
  await callApi(modelsRoute, "PATCH", { params, body: { purpose: "chat", model: null } });

  expect(await (await callApi(providersRoute, "GET")).json()).toMatchObject({
    data: [
      { name: "claude", isChosen: true, models: { chat: null, automation: "small" } },
      { name: "grok", isChosen: false },
    ],
  });
  expect((await callApi(providersRoute, "PATCH", { body: { provider: "x" } })).status).toBe(404);
});

it("signs in from the user's browser, with the page and the code of the vendor", async () => {
  const signedIn = vi.fn<(code: string) => void>();
  providers.mockReturnValue(
    createScriptedProvider({
      signIn: async ({ onUrl, readCode }) => {
        await onUrl("https://vendor.example/login");
        signedIn(await readCode());
      },
    }),
  );
  const step = { url: "https://vendor.example/login", needsCode: true };

  expect(await (await callApi(signInRoute, "POST", { params })).json()).toStrictEqual({
    data: step,
  });
  // Also for a page that was opened again.
  expect(await (await callApi(providersRoute, "GET")).json()).toMatchObject({
    data: [{ signIn: step }, {}],
  });
  const outcome = callApi(signInRoute, "GET", { params });
  await callApi(codeRoute, "POST", { params, body: { code: " the-code " } });

  expect((await outcome).status).toBe(200);
  expect(signedIn).toHaveBeenCalledExactlyOnceWith("the-code");
  expect((await callApi(codeRoute, "POST", { params, body: { code: "again" } })).status).toBe(409);
});

it("tells whoever waits for a sign-in that the user cancelled it", async () => {
  providers.mockReturnValue(
    createScriptedProvider({
      signIn: async ({ onUrl, readCode }) => {
        await onUrl("https://vendor.example/login");
        await readCode();
      },
    }),
  );
  await callApi(signInRoute, "POST", { params });
  const outcome = callApi(signInRoute, "GET", { params });
  expect((await callApi(signInRoute, "DELETE", { params })).status).toBe(200);

  expect(await (await outcome).json()).toMatchObject({
    error: { message: "The sign-in was cancelled." },
  });
  expect(await (await callApi(providersRoute, "GET")).json()).toMatchObject({
    data: [{ signIn: null }, {}],
  });
});

it("does not pass on a sign-in page that is not a web page", async () => {
  providers.mockReturnValue(
    createScriptedProvider({ signIn: async ({ onUrl }) => onUrl("javascript:alert(1)") }),
  );

  expect((await callApi(signInRoute, "POST", { params })).status).toBe(502);
});

it("tells how a sign-in ended that was over before the page asked", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  expect((await callApi(signInRoute, "GET", { params: { provider: "grok" } })).status).toBe(409);

  providers.mockReturnValue(
    createScriptedProvider({
      signIn: async ({ onUrl }) => {
        await onUrl("https://vendor.example/login");
        throw new Error("stderr with a secret");
      },
    }),
  );
  await callApi(signInRoute, "POST", { params });
  const failed = await vi.waitFor(async () => {
    const response = await callApi(signInRoute, "GET", { params });
    expect(response.status).toBe(502);
    return response;
  });

  expect(failed.status).toBe(502);
  expect(await failed.text()).not.toContain("secret");
});
