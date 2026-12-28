import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, it } from "@effect/vitest";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Stream from "effect/Stream";
import { afterEach, beforeEach, describe, vi } from "vite-plus/test";

import { collect, inFastTime } from "../testing/session-contract.ts";
import { MemoryToolCallStore } from "../testing/memory-tool-call-store.ts";
import type { AiProvider } from "../types.ts";
import { createClaudeProvider } from "./index.ts";

/** Also opens it, like Claude Code, because the sign-in waits 2 seconds for that. */
const OPEN_PAGE = `echo 'https://claude.ai/login'; "$BROWSER" 'https://claude.ai/login'`;

const openSession = (provider: AiProvider) =>
  provider.openSession({
    systemPrompt: "You are a test.",
    tools: [],
    toolCalls: new MemoryToolCallStore(),
  });

describe("the claude program", () => {
  let directory: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "clanki-claude-program-"));
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(directory, { recursive: true, force: true });
  });

  async function createProvider(
    script: string,
    {
      version = "2.1.358 (Claude Code)",
      env = {},
    }: { version?: string; env?: Record<string, string> } = {},
  ) {
    const program = join(directory, "program");
    await writeFile(
      program,
      `#!/bin/sh\nif [ "$1" = "--version" ]; then echo '${version}'; exit; fi\ncd '${directory}'\n${script}\n`,
    );
    await chmod(program, 0o755);
    return createClaudeProvider({ dataDirectory: directory, program, env });
  }

  const readPid = () =>
    vi.waitFor(async () => {
      const written = await readFile(join(directory, "pid"), "utf8");
      expect(written).toMatch(/^\d+\n$/);
      return Number(written);
    });

  it.each(["2.1.100 (Claude Code)", "1.0.400", "2.2.0", "3.0.0", "nonsense"])(
    "is not used in version %s, which may ignore a part of the lockdown",
    async (version) => {
      const provider = await createProvider("exit 1", { version });

      await expect(Effect.runPromise(provider.status)).resolves.toMatchObject({
        state: "unavailable",
      });
    },
  );

  it("is reported as unavailable when it is missing", async () => {
    const provider = createClaudeProvider({
      dataDirectory: directory,
      program: join(directory, "nothing"),
    });

    await expect(Effect.runPromise(provider.status)).resolves.toMatchObject({
      state: "unavailable",
    });
  });

  it("gets only the listed variables from our environment, which holds the app's secrets", async () => {
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "app-secret");
    vi.stubEnv("SOMETHING_NEW", "not-listed");
    vi.stubEnv("HTTPS_PROXY", "http://proxy.example");
    const provider = await createProvider(`env > environment\necho '{"loggedIn":false}'\nexit 1`);

    await expect(Effect.runPromise(provider.status)).resolves.toMatchObject({
      state: "signed-out",
    });

    const environment = await readFile(join(directory, "environment"), "utf8");
    expect(environment).toContain("HTTPS_PROXY=http://proxy.example");
    expect(environment).not.toMatch(/app-secret|not-listed/);
  });

  it("answers on the user's own plan, also when our environment has a key for the API", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "shell-key");
    vi.stubEnv("ANTHROPIC_AUTH_TOKEN", "shell-token");
    const provider = await createProvider("env > environment\nexit 1");

    await collect(openSession(provider), { text: "Hi" });

    const environment = await readFile(join(directory, "environment"), "utf8");
    expect(environment).toContain("PATH=");
    expect(environment).not.toMatch(/shell-key|shell-token|ANTHROPIC_API_KEY/);
  });

  it.effect("is gone after a stop, also when it ignores that its input ended and signals", () =>
    Effect.gen(function* () {
      const provider = yield* Effect.promise(() =>
        createProvider("trap '' TERM INT; echo $$ > pid; while :; do sleep 0.1; done"),
      );
      const session = openSession(provider);
      yield* Effect.asVoid(session.send({ text: "Hi" }));
      const pid = yield* Effect.promise(readPid);
      expect(() => process.kill(pid, 0)).not.toThrow();

      yield* inFastTime(session.stop);

      expect(() => process.kill(pid, 0)).toThrow("ESRCH");
    }),
  );

  it.effect("is ended when its plan reached the limit, without the SDK's own wait", () =>
    Effect.gen(function* () {
      const limit = JSON.stringify({
        type: "system",
        subtype: "api_retry",
        attempt: 1,
        usage_limit: { resets_at: 60 },
      });
      const provider = yield* Effect.promise(() =>
        createProvider(`trap '' TERM; echo $$ > pid; echo '${limit}'; while :; do sleep 0.1; done`),
      );
      const answer = yield* openSession(provider)
        .send({ text: "Hi" })
        .pipe(Effect.flatMap(Stream.runDrain), Effect.scoped, Effect.flip, Effect.forkChild);
      yield* Effect.promise(readPid);
      const start = yield* Clock.currentTimeMillis;

      expect(yield* inFastTime(Fiber.join(answer))).toMatchObject({
        code: "limit-reached",
        resetsAt: new Date(60_000),
      });

      // Ours are 4 seconds of this clock. The SDK waits 2 real seconds, which are hundreds here.
      expect((yield* Clock.currentTimeMillis) - start).toBeLessThan(100_000);
    }),
  );

  it("is unavailable when it is damaged", async () => {
    const program = join(directory, "damaged");
    await writeFile(program, new Uint8Array([0xcf, 0xfa, 0xed, 0xfe, 0, 0, 0, 0]));
    await chmod(program, 0o755);
    const provider = createClaudeProvider({ dataDirectory: directory, program });

    expect(await Effect.runPromise(provider.status)).toStrictEqual({
      state: "unavailable",
      message: "Claude Code does not start on the computer that runs Clanki.",
    });
  });

  it("is signed in the way it says it is", async () => {
    const provider = await createProvider(`echo '{"loggedIn":true,"authMethod":"some-login"}'`);

    await expect(Effect.runPromise(provider.status)).resolves.toMatchObject({
      state: "ready",
      login: "some-login",
    });
  });

  it("leaves out what Claude Code does not know about the login", async () => {
    const provider = await createProvider(
      `echo '{"loggedIn":true,"authMethod":null,"email":null,"loginExpiresAt":null}'`,
    );

    const { program: _, ...status } = await Effect.runPromise(provider.status);

    expect(status).toStrictEqual({ state: "ready" });
  });

  it("signs in by itself: we pass on the page, and the code of the user", async () => {
    const provider = await createProvider(
      [
        "echo 'Docs: https://example.com/help'",
        "echo 'Visit: https://claude.com/oauth/authorize?code=true'",
        "read code",
        'echo "$*: $code" > received',
      ].join("\n"),
    );
    const onUrl = vi.fn<(url: string) => void>();

    await Effect.runPromise(
      provider.signIn({ onUrl, readCode: () => Promise.resolve(" the-code\n") }),
    );

    expect(onUrl).toHaveBeenCalledExactlyOnceWith(
      "https://claude.com/oauth/authorize?code=true",
      undefined,
    );
    expect(await readFile(join(directory, "received"), "utf8")).toBe(
      "auth login --claudeai: the-code\n",
    );
  });

  it.each([
    { redirect: "http://localhost:4321/callback", isLocal: true },
    { redirect: "https://platform.claude.com/callback", isLocal: false },
  ])("offers a page without a code only when it returns to $redirect", async (page) => {
    const opened = `https://claude.com/authorize?redirect_uri=${encodeURIComponent(page.redirect)}`;
    const provider = await createProvider(
      `"$BROWSER" '${opened}'\necho 'https://claude.ai/login'\necho "$*" > received\nread shown`,
    );
    const onUrl = vi.fn<(url: string, localUrl?: string) => void>();
    const method = provider.signInMethods.find(({ id }) => id === "console");

    await Effect.runPromise(
      provider.signIn({ method, onUrl, readCode: () => Promise.resolve("done") }),
    );

    expect(onUrl).toHaveBeenCalledExactlyOnceWith(
      "https://claude.ai/login",
      page.isLocal ? opened : undefined,
    );
    expect(await readFile(join(directory, "received"), "utf8")).toBe("auth login --console\n");
  });

  it("fails the sign-in, not the server, when the page cannot be shown", async () => {
    const provider = await createProvider(`${OPEN_PAGE}; read code`);
    const signIn = Effect.runPromise(
      provider.signIn({
        onUrl: () => Promise.reject(new Error("The browser is gone")),
        readCode: () => Promise.resolve("code"),
      }),
    );

    await expect(signIn).rejects.toMatchObject({
      code: "failed",
      cause: { message: "The browser is gone" },
    });
  });

  it.effect("ends a sign-in that does not want to end", () =>
    Effect.gen(function* () {
      const provider = yield* Effect.promise(() =>
        createProvider(
          "trap '' TERM; echo $$ > pid; echo 'https://claude.ai/login'; while :; do sleep 0.1; done",
        ),
      );
      const page = Promise.withResolvers<undefined>();
      const signIn = yield* provider
        .signIn({
          onUrl: () => page.resolve(undefined),
          readCode: () => new Promise<string>(() => {}),
        })
        .pipe(Effect.forkChild);
      const pid = yield* Effect.promise(readPid);
      yield* inFastTime(Effect.promise(() => page.promise));
      expect(() => process.kill(pid, 0)).not.toThrow();

      yield* inFastTime(Fiber.interrupt(signIn));

      expect(() => process.kill(pid, 0)).toThrow("ESRCH");
    }),
  );

  it("keeps the lockdown when extra environment contradicts it", async () => {
    const provider = await createProvider(`env > environment\necho '{"loggedIn":false}'`, {
      env: { CLAUDE_CODE_DISABLE_AUTO_MEMORY: "0", EXTRA: "1" },
    });

    await Effect.runPromise(provider.status);

    const environment = await readFile(join(directory, "environment"), "utf8");
    expect(environment).toContain("EXTRA=1");
    expect(environment).toContain("CLAUDE_CODE_DISABLE_AUTO_MEMORY=1");
  });

  it("says so when the sign-in failed", async () => {
    const provider = await createProvider(`${OPEN_PAGE}; read code; exit 1`);

    await expect(
      Effect.runPromise(
        provider.signIn({ onUrl: () => {}, readCode: () => Promise.resolve("wrong") }),
      ),
    ).rejects.toMatchObject({ code: "sign-in-required" });
  });
});
