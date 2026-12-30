import * as Effect from "effect/Effect";

import { askFor, findHome, type IcloudLogin, NAMESPACES, request } from "./dav.ts";
import { IcloudUnreachable } from "./errors.ts";

const SERVER = "https://contacts.icloud.com/";

/** The version of each contact, by its address. */
export const listContacts = Effect.fnUntraced(function* (login: IcloudLogin) {
  const home = yield* findHome(login, SERVER, "addressbook-home-set", "<A:addressbook-home-set/>");
  const folders = yield* request(login, {
    url: home,
    method: "PROPFIND",
    depth: 1,
    body: askFor("<resourcetype/>"),
  });
  // Apple gives everyone one address book. Without it, the contacts must not look deleted.
  const addressBook =
    folders.find(
      ({ props: { resourcetype: kind } }) => typeof kind === "object" && "addressbook" in kind,
    ) ?? (yield* Effect.fail(new IcloudUnreachable()));
  const answers = yield* request(login, {
    url: addressBook.url,
    method: "PROPFIND",
    depth: 1,
    body: askFor("<getetag/><resourcetype/>"),
  });
  return new Map(
    answers.flatMap(({ url, props: { getetag: version, resourcetype } }) =>
      // The address book itself is in the answer too.
      version === undefined || typeof resourcetype === "object" ? [] : [[url, version]],
    ),
  );
});

const toHref = (url: string) =>
  `<href>${new URL(url).pathname.replaceAll("&", "&amp;").replaceAll("<", "&lt;")}</href>`;

/** Without those that are gone in the meantime. */
export const downloadContacts = Effect.fnUntraced(function* (
  login: IcloudLogin,
  urls: readonly string[],
) {
  const [first] = urls;
  if (first === undefined) {
    return [];
  }
  const answers = yield* request(login, {
    url: new URL(".", first).href,
    method: "REPORT",
    depth: 0,
    body: `<A:addressbook-multiget ${NAMESPACES}><prop><A:address-data/></prop>${urls.map((url) => toHref(url)).join("")}</A:addressbook-multiget>`,
  });
  return answers.flatMap(({ url, props }) => {
    const text = props["address-data"];
    return text === undefined ? [] : [{ url, text }];
  });
});
