import { accountPath, CHALLENGE_PATH, type AccountAction } from "@clanki/contracts/connect/account";

import { CALLBACK_PATHS, createAuth, findUser, listProviders, type Env } from "./auth.ts";
import { accountPage, confirmPage, deletePage, expiredPage, signInPage, STYLES } from "./pages.ts";
import {
  answerChallenge,
  answerServer,
  connectServer,
  deleteUser,
  disconnectServer,
  findRequest,
  findServer,
} from "./servers.ts";

const ACTIONS: readonly AccountAction[] = ["request", "email", "disconnect"];
const CONNECT_PATH = /^\/connect\/([\w-]{43})$/;

/** A way to sign in besides Apple and Google. The deployed Worker has none. */
export type OtherSignIn = {
  id: string;
  label: string;
  /** The headers that set the cookies of the session. */
  signIn: (env: Env) => Promise<Headers>;
};

/** Where Apple looks for the apps that belong to a domain. */
const APP_LINKS_PATH = "/.well-known/apple-app-site-association";
/** Lets iOS give the addresses of this domain to our apps, by the ID of our team at Apple. */
const APP_LINKS = {
  webcredentials: { apps: ["R85JMPW7PW.ai.clanki.app", "R85JMPW7PW.ai.clanki.app.dev"] },
};

const refuse = (status: number) => new Response(null, { status });

/** After a form, so that loading the page again does not send it again. */
function redirect(location: string, headers = new Headers()) {
  headers.set("location", location);
  headers.set("cache-control", "no-store");
  return new Response(null, { status: 303, headers });
}

function readField(form: FormData, name: string) {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

export function createApp(otherSignIn?: OtherSignIn) {
  async function startSignIn(env: Env, id: string, form: FormData) {
    const field = readField(form, "next");
    const next = CONNECT_PATH.test(field) ? field : "/";
    if (id === otherSignIn?.id) {
      return redirect(next, await otherSignIn.signIn(env));
    }
    const provider = listProviders(env).find((known) => known.id === id);
    if (!provider) {
      return refuse(404);
    }
    const page = `${env.ORIGIN}${next}`;
    const { headers, response } = await createAuth(env).api.signInSocial({
      body: { provider: provider.id, callbackURL: page, errorCallbackURL: page },
      returnHeaders: true,
    });
    return response.url ? redirect(response.url, headers) : refuse(500);
  }

  async function answerPage(env: Env, request: Request, url: URL) {
    const { pathname } = url;
    const user = await findUser(env, request.headers);
    const requestId = CONNECT_PATH.exec(pathname)?.[1];
    if (requestId === undefined && pathname !== "/" && pathname !== "/delete") {
      return refuse(404);
    }
    const waiting = requestId === undefined ? null : await findRequest(env, requestId);
    if (requestId !== undefined && !waiting) {
      return expiredPage();
    }
    if (!user) {
      const methods = [...listProviders(env), ...(otherSignIn ? [otherSignIn] : [])];
      const next = requestId === undefined ? "/" : pathname;
      return signInPage(methods, next, url.searchParams.has("error"));
    }
    if (requestId !== undefined && waiting) {
      const server = await findServer(env, user);
      const replaced = server?.server_id === waiting.server_id ? null : server;
      return confirmPage(user, { id: requestId, code: waiting.code }, replaced);
    }
    return pathname === "/delete"
      ? deletePage(user)
      : accountPage(user, await findServer(env, user), url.searchParams.has("connected"));
  }

  async function answerForm(env: Env, request: Request, url: URL) {
    const { pathname } = url;
    // Another site can send a form too, with the cookies of the user.
    if (request.headers.get("origin") !== env.ORIGIN) {
      return refuse(403);
    }
    const form = await request.formData();
    const signInId = /^\/sign-in\/(\w+)$/.exec(pathname)?.[1];
    if (signInId !== undefined) {
      return startSignIn(env, signInId, form);
    }
    const user = await findUser(env, request.headers);
    if (!user) {
      return redirect(CONNECT_PATH.test(pathname) ? pathname : "/");
    }
    const requestId = CONNECT_PATH.exec(pathname)?.[1];
    if (requestId !== undefined) {
      const waiting = await findRequest(env, requestId);
      const server = await findServer(env, user);
      const replaced = server && server.server_id !== waiting?.server_id ? server.server_id : "";
      // The page did not say that it replaces this one.
      if (replaced !== readField(form, "replaces")) {
        return redirect(pathname);
      }
      return (await connectServer(env, user, requestId)) ? redirect("/?connected") : expiredPage();
    }
    switch (pathname) {
      case "/disconnect": {
        await disconnectServer(env, user);
        return redirect("/");
      }
      case "/delete": {
        await deleteUser(env, user);
        return redirect("/");
      }
      case "/sign-out": {
        const { headers } = await createAuth(env).api.signOut({
          headers: request.headers,
          returnHeaders: true,
        });
        return redirect("/", headers);
      }
      default: {
        return refuse(404);
      }
    }
  }

  return async function answer(request: Request, env: Env) {
    const address = request.headers.get("cf-connecting-ip") ?? "";
    if (!(await env.ATTEMPTS.limit({ key: address })).success) {
      return refuse(429);
    }
    const url = new URL(request.url);
    // The other paths of Better Auth are not reachable.
    if (CALLBACK_PATHS.includes(url.pathname)) {
      return createAuth(env).handler(request);
    }
    if (request.method === "GET" && url.pathname === APP_LINKS_PATH) {
      return Response.json(APP_LINKS);
    }
    if (request.method === "GET") {
      return url.pathname === "/styles.css"
        ? new Response(STYLES, { headers: { "content-type": "text/css; charset=utf-8" } })
        : answerPage(env, request, url);
    }
    if (request.method !== "POST") {
      return refuse(405);
    }
    if (url.pathname === CHALLENGE_PATH) {
      return answerChallenge(env);
    }
    const action = ACTIONS.find((known) => accountPath(known) === url.pathname);
    return action ? answerServer(env, action, request) : answerForm(env, request, url);
  };
}
