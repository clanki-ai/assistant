import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { createClaudeProvider } from "./index.ts";

describe("the claude program", () => {
  let directory: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "clanki-claude-program-"));
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(directory, { recursive: true, force: true });
  });

  /** A provider with a shell script in the place of Claude Code. */
  async function createProvider(
    script: string,
    {
      version = "2.1.358 (Claude Code)",
      env = {},
    }: { version?: string; env?: Record<string, string> } = {},
  ) {
    const program = join(directory, "claude");
    await writeFile(
      program,
      `#!/bin/sh\nif [ "$1" = "--version" ]; then echo '${version}'; exit; fi\ncd '${directory}'\n${script}\n`,
    );
    await chmod(program, 0o755);
    return createClaudeProvider({ dataDirectory: directory, program, env });
  }

  it.each(["2.1.100 (Claude Code)", "1.0.400", "2.2.0", "3.0.0", "nonsense"])(
    "is not used in version %s, which may ignore a part of the lockdown",
    async (version) => {
      const provider = await createProvider("exit 1", { version });

      await expect(provider.status()).resolves.toMatchObject({ state: "unavailable" });
    },
  );

  it("is reported as unavailable when it is missing", async () => {
    const provider = createClaudeProvider({
      dataDirectory: directory,
      program: join(directory, "nothing"),
    });

    await expect(provider.status()).resolves.toMatchObject({ state: "unavailable" });
  });

  it("gets only the listed variables from our environment, which holds the app's secrets", async () => {
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "app-secret");
    vi.stubEnv("SOMETHING_NEW", "not-listed");
    vi.stubEnv("HTTPS_PROXY", "http://proxy.example");
    const provider = await createProvider(`env > environment\necho '{"loggedIn":false}'\nexit 1`);

    await expect(provider.status()).resolves.toMatchObject({ state: "signed-out" });

    const environment = await readFile(join(directory, "environment"), "utf8");
    expect(environment).toContain("HTTPS_PROXY=http://proxy.example");
    expect(environment).not.toMatch(/app-secret|not-listed/);
  });

  it("is signed in the way it says it is", async () => {
    const provider = await createProvider(`echo '{"loggedIn":true,"authMethod":"some-login"}'`);

    await expect(provider.status()).resolves.toMatchObject({ state: "ready", login: "some-login" });
  });

  it("leaves out what Claude Code does not know about the login", async () => {
    const provider = await createProvider(
      `echo '{"loggedIn":true,"authMethod":null,"email":null,"loginExpiresAt":null}'`,
    );

    const { program: _, ...status } = await provider.status();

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

    await provider.signIn({ onUrl, readCode: () => Promise.resolve(" the-code\n") });

    expect(onUrl).toHaveBeenCalledExactlyOnceWith("https://claude.com/oauth/authorize?code=true");
    expect(await readFile(join(directory, "received"), "utf8")).toBe(
      "auth login --claudeai: the-code\n",
    );
  });

  it("fails the sign-in, not the server, when the page cannot be shown", async () => {
    const provider = await createProvider("echo 'https://claude.ai/login'; read code");
    const signIn = provider.signIn({
      onUrl: () => Promise.reject(new Error("The browser is gone")),
      readCode: () => Promise.resolve("code"),
    });

    await expect(signIn).rejects.toMatchObject({
      code: "failed",
      cause: { message: "The browser is gone" },
    });
  });

  it("ends a sign-in that does not want to end", async () => {
    const provider = await createProvider(
      "trap '' TERM; echo 'https://claude.ai/login'; while :; do sleep 0.1; done",
    );
    const cancel = new AbortController();

    const signIn = provider.signIn({
      onUrl: () => cancel.abort(),
      readCode: () => new Promise<string>(() => {}),
      signal: cancel.signal,
    });

    await expect(signIn).rejects.toThrow("aborted");
  });

  it("keeps the lockdown when extra environment contradicts it", async () => {
    const provider = await createProvider(`env > environment\necho '{"loggedIn":false}'`, {
      env: { CLAUDE_CODE_DISABLE_AUTO_MEMORY: "0", EXTRA: "1" },
    });

    await provider.status();

    const environment = await readFile(join(directory, "environment"), "utf8");
    expect(environment).toContain("EXTRA=1");
    expect(environment).toContain("CLAUDE_CODE_DISABLE_AUTO_MEMORY=1");
  });

  it("says so when the sign-in failed", async () => {
    const provider = await createProvider("echo 'https://claude.ai/login'; read code; exit 1");

    await expect(
      provider.signIn({ onUrl: () => {}, readCode: () => Promise.resolve("wrong") }),
    ).rejects.toMatchObject({ code: "sign-in-required" });
  });
});
