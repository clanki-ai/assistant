import * as Effect from "effect/Effect";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import type { Session } from "#/lib/auth/sessions.ts";
import { stopServices } from "#/lib/services.ts";
import { testSession } from "#/test/session.ts";

import { runAuthenticatedApiHandler } from "./authenticated.ts";
import { runAuthenticatedApiEffect, runDesktopApiEffect } from "./effect.ts";
import { apiSuccess } from "./response.ts";

let session: Session | null;
vi.mock(import("#/lib/auth-session.ts"), () => ({
  getSessionFromRequest: () => Effect.succeed(session),
}));

const work = vi.fn<(userId: string) => void>();
beforeEach(() => work.mockReset());
afterEach(() => stopServices());

const request = new Request("http://127.0.0.1:3000/api/films");
const answer = (userId: string) =>
  Effect.sync(() => {
    work(userId);
    return apiSuccess("films");
  });
const wrappers = {
  runAuthenticatedApiEffect: () => runAuthenticatedApiEffect(request, answer),
  runAuthenticatedApiHandler: () =>
    runAuthenticatedApiHandler(request, (userId) => {
      work(userId);
      return Promise.resolve(apiSuccess("films"));
    }),
  runDesktopApiEffect: () => runDesktopApiEffect(request, answer),
};

it.each([
  ["runAuthenticatedApiEffect", null, 401],
  ["runAuthenticatedApiHandler", null, 401],
  ["runDesktopApiEffect", null, 401],
  ["runDesktopApiEffect", "browser", 403],
  ["runDesktopApiEffect", "app", 403],
] as const)("%s does nothing for the session %s", async (name, kind, status) => {
  session = kind && { ...testSession, kind };
  expect((await wrappers[name]()).status).toBe(status);
  expect(work).not.toHaveBeenCalled();
});

it.each([
  ["runAuthenticatedApiEffect", "browser", testSession.userId],
  ["runAuthenticatedApiHandler", "app", testSession.userId],
  ["runDesktopApiEffect", "desktop", testSession.userId],
] as const)("%s does its work for the session of a %s", async (name, kind, userId) => {
  session = { ...testSession, kind };
  expect((await wrappers[name]()).status).toBe(200);
  expect(work).toHaveBeenCalledExactlyOnceWith(userId);
});
