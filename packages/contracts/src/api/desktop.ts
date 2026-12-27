/** What the desktop app itself answers, to its page that chooses a server. No server has these. */
import * as Schema from "effect/Schema";

import { strictStruct } from "../schema.ts";
import { defineApi, endpoint, noContent, readEndpoint } from "./contract.ts";

const linkSchema = strictStruct({ link: Schema.String });

export const desktopConnectionApi = defineApi("/api/desktop-connection", {
  GET: readEndpoint({
    data: Schema.Struct({
      /** The link that opened the app. */
      link: Schema.NullOr(Schema.String),
      /** Why the app does not show the server that it is connected to. */
      problem: Schema.NullOr(Schema.Struct({ title: Schema.String, message: Schema.String })),
      /** Whether the app uses a server on another computer. */
      isElsewhere: Schema.Boolean,
    }),
    // The page asks only when it opens.
    topics: "none",
  }),
  /** Connects. */
  PUT: endpoint({ body: linkSchema, data: noContent }),
  /** Tries the server again. */
  POST: endpoint({ data: noContent }),
  /** Goes back to the server on this computer. */
  DELETE: endpoint({ data: noContent }),
});

/** Tells where a link leads, for the question before it is used. */
export const desktopLinkApi = defineApi("/api/desktop-link", {
  POST: endpoint({ body: linkSchema, data: Schema.Struct({ server: Schema.String }) }),
});
