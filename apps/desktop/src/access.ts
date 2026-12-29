import { readFileSync } from "node:fs";
import { join } from "node:path";

import { sessionApi } from "@clanki/contracts/api/endpoints";
import type { Credential } from "@clanki/contracts/api/schemas";
import { LOCAL_SECRET_FILE } from "@clanki/home";
import type { Cookies, OnCompletedListenerDetails, WebRequestFilter } from "electron";

type SessionMethod = keyof typeof sessionApi.endpoints;

type AccessOptions = {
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
  isServerRunning: () => boolean | Promise<boolean>;
  onRenewed: () => void;
  onFailed: (reason: string) => void;
};

/** Await it before the first page loads. The page only has the cookie, which its scripts cannot read. */
export async function keepAccess(options: AccessOptions): Promise<void> {
  const { session, origin, onRenewed, onFailed } = options;
  await openSession(options);

  let isRenewing = false;
  session.webRequest.onCompleted({ urls: [`${origin}/api/*`] }, ({ statusCode }) => {
    if (statusCode !== 401 || isRenewing) {
      return;
    }
    isRenewing = true;
    openSession(options).then(
      (isNew) => {
        isRenewing = false;
        if (isNew) {
          onRenewed();
        }
      },
      // `isRenewing` stays true, so that whatever refuses the secret gets it only once.
      async (error: unknown) => {
        if (await options.isServerRunning()) {
          onFailed(error instanceof Error ? error.message : String(error));
        } else {
          isRenewing = false;
        }
      },
    );
  });
}

async function checkServer({ isServerRunning }: AccessOptions): Promise<void> {
  if (!(await isServerRunning())) {
    throw new Error("Its server has stopped.");
  }
}

async function hasSession(options: AccessOptions): Promise<boolean> {
  const { session, origin } = options;
  const stored = await session.cookies.get({ url: origin });
  await checkServer(options);
  const response = await fetch(`${origin}${sessionApi.path}`, {
    method: "GET" satisfies SessionMethod,
    headers: { cookie: stored.map(({ name, value }) => `${name}=${value}`).join("; ") },
    redirect: "error",
  });
  return response.ok;
}

async function openSession(options: AccessOptions): Promise<boolean> {
  const { session, origin, home } = options;
  if (await hasSession(options)) {
    return false;
  }

  const secret = readFileSync(join(home, "data", LOCAL_SECRET_FILE), "utf8").trim();
  await checkServer(options);
  const credential: Credential = { secret };
  const response = await fetch(`${origin}${sessionApi.path}`, {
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
  // Otherwise the window would ask for another one forever.
  if (!(await hasSession(options))) {
    throw new Error("Its server keeps refusing this app.");
  }
  return true;
}
