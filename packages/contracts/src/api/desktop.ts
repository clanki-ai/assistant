/** What the desktop app itself answers, to the pages in its windows. No server has these. */
import * as Schema from "effect/Schema";

import { strictStruct } from "../schema.ts";
import { defineApi, endpoint, noContent, readEndpoint } from "./contract.ts";
import { desktopUpdateSchema } from "./desktop-update.ts";

/** Of the pages that come with the app. Not `clanki:`, which other programs open links with. */
export const DESKTOP_APP_ORIGIN = "clanki-app://clanki";

const linkSchema = strictStruct({ link: Schema.String });

export const desktopConnectionApi = defineApi("/api/desktop-connection", {
  GET: readEndpoint({
    data: Schema.Struct({
      /** The link that opened the app. */
      link: Schema.NullOr(Schema.String),
      /** Why the app does not show the server that it is connected to. */
      problem: Schema.NullOr(Schema.Struct({ title: Schema.String, message: Schema.String })),
      /** The server that the app uses. Nothing until the user chose at the first start. */
      uses: Schema.Literals(["nothing", "this-computer", "elsewhere"]),
    }),
    // The page asks only when it opens.
    topics: "none",
  }),
  /** Connects. */
  PUT: endpoint({ body: linkSchema, data: noContent }),
  /** Tries the server again. */
  POST: endpoint({ data: noContent }),
  /** Uses the server on this computer. */
  DELETE: endpoint({ data: noContent }),
});

/** For the settings of the server on this computer. The user connects in the window, never in that page. */
export const desktopServerChoiceApi = defineApi("/api/desktop-server-choice", {
  /** Opens the window that connects to another server. */
  POST: endpoint({ data: noContent }),
});

/** Null when it makes no difference, because this app does not run the server. */
const loginStartSchema = Schema.NullOr(Schema.Struct({ isOn: Schema.Boolean }));

/** Whether the app starts when the user logs in to this computer. */
export const desktopLoginStartApi = defineApi("/api/desktop-login-start", {
  // The user can also change it in System Settings.
  GET: readEndpoint({ data: loginStartSchema, topics: "none" }),
  PUT: endpoint({ body: strictStruct({ isOn: Schema.Boolean }), data: loginStartSchema }),
});

/** Tells where a link leads, for the question before it is used. */
export const desktopLinkApi = defineApi("/api/desktop-link", {
  POST: endpoint({ body: linkSchema, data: Schema.Struct({ server: Schema.String }) }),
});

/** The app itself, apart from the server that it shows. Null when the two get updated together. */
export const desktopAppUpdateApi = defineApi("/api/desktop-app-update", {
  GET: readEndpoint({ data: Schema.NullOr(desktopUpdateSchema), topics: "none" }),
  /** Starts the app again with the update. */
  POST: endpoint({ data: noContent }),
});

/** Looks for a newer app now. The answer comes before the result, with `isLooking`. */
export const lookForAppUpdateApi = defineApi("/api/desktop-app-update/look", {
  POST: endpoint({ data: Schema.NullOr(desktopUpdateSchema) }),
});
