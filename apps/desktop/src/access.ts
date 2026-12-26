import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { sessionApi } from "@clanki/contracts/api/endpoints";
import type { Credential } from "@clanki/contracts/api/schemas";
import { LOCAL_SECRET_FILE } from "@clanki/home";
import type { Cookies, OnCompletedListenerDetails, WebRequestFilter } from "electron";

/** Only types come from the contract, so that the app does not load Zod before its window opens. */
const SESSION_PATH: typeof sessionApi.path = "/api/session";
type SessionMethod = keyof typeof sessionApi.endpoints;

type AccessOptions = {
  /** The part of Electron's `Session` that this uses. */
  session: {
    cookies: Pick<Cookies, "get" | "set">;
    webRequest: {
      onCompleted: (
        filter: WebRequestFilter,
        listener: (details: Pick<OnCompletedListenerDetails, "statusCode">) => void,
      ) => void;
    };
  };
  origin: string;
  home: string;
  /** Once it has stopped, another program can answer in its place. */
  isServerRunning: () => boolean;
  /** The page was refused, and will not be when it loads now. */
  onRenewed: () => void;
  onFailed: (reason: string) => void;
};

/**
 * Lets the window use the server, without asking its owner for anything. Await it before the first
 * page is loaded. When the server later refuses a request, because the session expired or was
 * removed, it opens another. The page only ever has the cookie, which its scripts cannot read.
 */
export async function keepAccess(options: AccessOptions): Promise<void> {
  const { session, origin, onRenewed, onFailed } = options;
  await openSession(options);

  let isRenewing = false;
  const renew = async () => {
    if (await hasSession(options)) {
      return;
    }
    await openSession(options);
    onRenewed();
  };

  session.webRequest.onCompleted({ urls: [`${origin}/api/*`] }, ({ statusCode }) => {
    if (statusCode !== 401 || isRenewing || !options.isServerRunning()) {
      return;
    }
    isRenewing = true;
    renew().then(
      () => {
        isRenewing = false;
      },
      // It stays off after this, so that whatever refuses the secret gets it once. The app ends.
      (error: unknown) => {
        if (options.isServerRunning()) {
          onFailed(error instanceof Error ? error.message : String(error));
        }
      },
    );
  });
}

function checkServer({ isServerRunning }: AccessOptions): void {
  if (!isServerRunning()) {
    throw new Error("Its server has stopped.");
  }
}

async function hasSession(options: AccessOptions): Promise<boolean> {
  const { session, origin } = options;
  const stored = await session.cookies.get({ url: origin });
  checkServer(options);
  const response = await fetch(`${origin}${SESSION_PATH}`, {
    method: "GET" satisfies SessionMethod,
    headers: { cookie: stored.map(({ name, value }) => `${name}=${value}`).join("; ") },
    redirect: "error",
  });
  return response.ok;
}

/**
 * Trades the secret in the data folder for a session, unless the window still has one. Fails when
 * the new session does not work either, because the window would then ask for another forever.
 */
async function openSession(options: AccessOptions): Promise<void> {
  const { session, origin, home } = options;
  if (await hasSession(options)) {
    return;
  }

  const secret = readFileSync(join(home, "data", LOCAL_SECRET_FILE), "utf8").trim();
  checkServer(options);
  const credential: Credential = { secret };
  const response = await fetch(`${origin}${SESSION_PATH}`, {
    method: "POST" satisfies SessionMethod,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(credential),
    redirect: "error",
  });
  const cookie = /^([^=]+)=([^;]+);.*Max-Age=(\d+)/.exec(response.headers.getSetCookie()[0] ?? "");
  if (!response.ok || !cookie) {
    throw new Error(`Its server refused this app (${response.status}).`);
  }

  const [, name = "", value = "", maxAge] = cookie;
  await session.cookies.set({
    url: origin,
    name,
    value,
    httpOnly: true,
    sameSite: "lax",
    expirationDate: Date.now() / 1000 + Number(maxAge),
  });
  if (!(await hasSession(options))) {
    throw new Error("Its server keeps refusing this app.");
  }
}
