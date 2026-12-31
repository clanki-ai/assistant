import type { ProviderStatus } from "@clanki/contracts/providers/status";
import type { AiProvider, ProviderName } from "@clanki/providers";
import { createScriptedProvider, LimitReached } from "@clanki/providers/testing";
import * as Effect from "effect/Effect";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { stopServices } from "#/lib/services.ts";
import { callApi } from "#/test/api.ts";
import { setUpTestHome } from "#/test/home.ts";
import { setUpTestDatabase } from "@clanki/db/testing";
import { testSession } from "#/test/session.ts";

import { aiProvidersRoute as providersRoute } from "./ai-provider.ts";
import { aiSettingsRoute as settingsRoute } from "./ai-settings.ts";
import { checkAnswerRoute as checkRoute } from "./ai-provider/$provider/check.ts";
import { signInCodeRoute as codeRoute } from "./ai-provider/$provider/sign-in-code.ts";
import { usageLimitsRoute as limitsRoute } from "./ai-provider/$provider/limits.ts";
import { installRoute } from "./ai-provider/$provider/install.ts";
import { signInRoute } from "./ai-provider/$provider/sign-in.ts";

const providers = vi.fn<(name: ProviderName) => AiProvider>();
vi.mock(import("@clanki/providers"), async (importOriginal) => ({
  ...(await importOriginal()),
  createProvider: (name: ProviderName) => providers(name),
}));
vi.mock(import("#/lib/auth/index.ts"), async (importOriginal) => ({
  ...(await importOriginal()),
  getSessionFromRequest: () => Effect.succeed(testSession),
}));
setUpTestHome();

setUpTestDatabase();
beforeEach(() => {
  providers.mockReturnValue(createScriptedProvider({}));
});
afterEach(() => stopServices());

const params = { provider: "claude" };
const readProviders = async (): Promise<unknown> => (await callApi(providersRoute, "GET")).json();

const check = async (): Promise<unknown> => (await callApi(checkRoute, "POST", { params })).json();

const loadModel = async (): Promise<unknown> => (await callApi(settingsRoute, "GET")).json();

it("saves the model for new chats, from a provider that exists", async () => {
  const chat = { provider: "claude", model: "big" };
  await callApi(settingsRoute, "PATCH", { body: { chat } });

  const unknown = { chat: { provider: "x", model: null } };
  expect((await callApi(settingsRoute, "PATCH", { body: unknown })).status).toBe(404);
  expect(await (await callApi(settingsRoute, "GET")).json()).toMatchObject({
    data: { chat },
  });
});

it("takes the first AI that is signed in, until the owner chooses a model", async () => {
  const states: Record<ProviderName, ProviderStatus["state"]> = {
    claude: "signed-out",
    grok: "signed-out",
  };
  providers.mockImplementation((name) =>
    createScriptedProvider({
      status: Effect.sync(() =>
        states[name] === "ready" ? { state: "ready" } : { state: states[name], message: "" },
      ),
    }),
  );

  expect(await loadModel()).toMatchObject({ data: { chat: null } });
  states.claude = "unknown";
  expect(await loadModel()).toMatchObject({ data: { chat: { provider: "claude", model: null } } });
  states.grok = "ready";
  expect(await loadModel()).toMatchObject({ data: { chat: { provider: "grok", model: null } } });
  states.claude = "ready";
  expect(await loadModel()).toMatchObject({ data: { chat: { provider: "claude", model: null } } });

  const chat = { provider: "grok", model: "small" };
  await callApi(settingsRoute, "PATCH", { body: { chat } });
  states.grok = "signed-out";
  expect(await loadModel()).toMatchObject({ data: { chat } });
});

it("signs in from the user's browser, with the page and the code of the vendor", async () => {
  const signedIn = vi.fn<(code: string, method?: string) => void>();
  providers.mockReturnValue(
    createScriptedProvider({
      signIn: async ({ method, onUrl, readCode }) => {
        await onUrl("https://vendor.example/login", "https://vendor.example/local");
        signedIn(await readCode(), method?.id);
      },
    }),
  );
  const step = {
    url: "https://vendor.example/login",
    needsCode: true,
    localUrl: "https://vendor.example/local",
  };

  const start = (method: string) => callApi(signInRoute, "POST", { params, body: { method } });
  expect((await start("unknown")).status).toBe(400);
  expect(await (await start("api")).json()).toStrictEqual({
    data: step,
  });
  expect(await (await callApi(providersRoute, "GET")).json()).toMatchObject({
    data: [{ signIn: step }, {}],
  });
  const outcome = callApi(signInRoute, "GET", { params });
  await callApi(codeRoute, "POST", { params, body: { code: " the-code " } });

  expect((await outcome).status).toBe(200);
  expect(signedIn).toHaveBeenCalledExactlyOnceWith("the-code", "api");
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
  await callApi(signInRoute, "POST", { params, body: { method: null } });
  const outcome = callApi(signInRoute, "GET", { params });
  expect((await callApi(signInRoute, "DELETE", { params })).status).toBe(200);

  expect(await (await outcome).json()).toMatchObject({
    error: { message: "The sign-in was cancelled." },
  });
  expect(await (await callApi(providersRoute, "GET")).json()).toMatchObject({
    data: [{ signIn: null }, {}],
  });
});

it("installs the program of an AI once, also when two devices ask", async () => {
  const done = Promise.withResolvers<undefined>();
  const install = vi.fn<() => Promise<undefined>>(() => done.promise);
  providers.mockImplementation(() =>
    createScriptedProvider({ install: Effect.asVoid(Effect.promise(install)) }),
  );

  expect((await callApi(installRoute, "POST", { params })).status).toBe(200);
  expect((await callApi(installRoute, "POST", { params })).status).toBe(200);
  expect(await readProviders()).toMatchObject({ data: [{ install: { state: "running" } }, {}] });
  const outcome = callApi(installRoute, "GET", { params });
  done.resolve(undefined);

  expect((await outcome).status).toBe(200);
  expect(install).toHaveBeenCalledOnce();
  expect(await readProviders()).toMatchObject({ data: [{ install: null }, {}] });
});

it("keeps why an installation failed, without the words of the installer", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  providers.mockImplementation(() =>
    createScriptedProvider({ install: Effect.die(new Error("stderr with a secret")) }),
  );
  await callApi(installRoute, "POST", { params });
  expect((await callApi(installRoute, "GET", { params })).status).toBe(502);

  const listed = await (await callApi(providersRoute, "GET")).text();
  expect(listed).toContain("Something went wrong while installing");
  expect(listed).not.toContain("secret");
});

it("forgets an installation that the user cancelled", async () => {
  providers.mockImplementation(() => createScriptedProvider({ install: Effect.never }));
  await callApi(installRoute, "POST", { params });
  const outcome = callApi(installRoute, "GET", { params });
  expect((await callApi(installRoute, "DELETE", { params })).status).toBe(200);

  expect((await outcome).status).toBe(502);
  expect(await (await callApi(providersRoute, "GET")).json()).toMatchObject({
    data: [{ install: null }, {}],
  });
});

it("lists an AI that still needs a program after the others", async () => {
  providers.mockImplementation((name) =>
    createScriptedProvider(
      name === "claude"
        ? {
            status: Effect.succeed({ state: "unavailable", message: "Missing", setup: "install" }),
          }
        : {},
    ),
  );

  expect(await (await callApi(providersRoute, "GET")).json()).toMatchObject({
    data: [{ name: "grok" }, { name: "claude" }],
  });
});

it("tells the limits of a plan, and never takes a failure for a plan without any", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const limit = { id: "week", name: "Weekly", usedPercent: 38 };
  const resetsAt = new Date("2026-01-08T15:00:00Z");
  providers.mockReturnValue(
    createScriptedProvider({ limits: Effect.succeed([{ ...limit, resetsAt }]) }),
  );
  expect(await (await callApi(limitsRoute, "GET", { params })).json()).toStrictEqual({
    data: [{ ...limit, resetsAt: resetsAt.toISOString() }],
  });

  providers.mockReturnValue(
    createScriptedProvider({ limits: Effect.die(new Error("the vendor changed this")) }),
  );
  const failed = await callApi(limitsRoute, "GET", { params });
  expect(failed.status).toBe(502);
  expect(await failed.text()).not.toContain("the vendor changed this");
});

it("does not pass on a sign-in page that is not a web page", async () => {
  providers.mockReturnValue(
    createScriptedProvider({ signIn: async ({ onUrl }) => onUrl("javascript:alert(1)") }),
  );

  expect((await callApi(signInRoute, "POST", { params, body: { method: null } })).status).toBe(502);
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
  await callApi(signInRoute, "POST", { params, body: { method: null } });
  const failed = await vi.waitFor(async () => {
    const response = await callApi(signInRoute, "GET", { params });
    expect(response.status).toBe(502);
    return response;
  });

  expect(await failed.text()).not.toContain("secret");
});

it("checks that the AI answers with the chosen model, and tells why it does not", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const generate = vi.fn<() => Promise<unknown>>().mockResolvedValue({ answer: "ready" });
  providers.mockReturnValue(createScriptedProvider({ generate }));
  await callApi(settingsRoute, "PATCH", { body: { chat: { provider: "claude", model: "big" } } });

  expect(await check()).toStrictEqual({ data: { problem: null } });
  expect(generate).toHaveBeenCalledWith(expect.objectContaining({ model: "big" }));

  providers.mockReturnValue({
    ...createScriptedProvider({}),
    generate: () => Effect.fail(new LimitReached("Claude")),
  });
  expect(await check(), "a used up plan is still set up").toStrictEqual({
    data: { problem: null },
  });

  generate.mockRejectedValue(new Error("a secret of the vendor"));
  providers.mockReturnValue(createScriptedProvider({ generate }));
  const failed = await check();
  expect(failed).toMatchObject({ data: { problem: { code: "no_answer" } } });
  expect(JSON.stringify(failed)).not.toContain("secret");
});
