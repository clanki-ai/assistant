import * as Effect from "effect/Effect";

import { openSession, type Session } from "#/lib/auth/index.ts";

/** Of the owner. Answers with its token, also when that would be in a cookie. */
export const openTestSession = (kind: Session["kind"]) =>
  Effect.map(
    openSession(
      new Request("http://127.0.0.1:3000"),
      [],
      kind === "app" ? { app: "iPhone" } : { kind },
      null,
    ),
    (opened) => ("token" in opened ? opened.token : opened.cookie.replaceAll(/^[^=]+=|;.*$/g, "")),
  );
