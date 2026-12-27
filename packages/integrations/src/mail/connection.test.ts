import { inspect } from "node:util";

import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { ImapFlow, type ListResponse } from "imapflow";
import { beforeEach, vi } from "vite-plus/test";

import type { ReportError } from "@clanki/contracts/errors";
import { gmail } from "@clanki/contracts/integrations/mail/provider";

import { connectMail, MailServer } from "./connection.ts";

const KEY = "abcdefghijklmnop";
const onError = vi.fn<ReportError>();
const mailboxOpen = vi.spyOn(ImapFlow.prototype, "mailboxOpen");
const fetch = vi.spyOn(ImapFlow.prototype, "fetch");
const fetchOne = vi.spyOn(ImapFlow.prototype, "fetchOne");

const toFolder = (use: string): ListResponse => ({
  path: use,
  pathAsListed: use,
  name: use,
  delimiter: "/",
  parent: [],
  parentPath: "",
  flags: new Set(),
  specialUse: `\\${use}`,
  listed: true,
  subscribed: true,
});

beforeEach(() => {
  vi.resetAllMocks();
  // The library itself, without a network.
  vi.spyOn(ImapFlow.prototype, "connect").mockImplementation(function connect(this: ImapFlow) {
    this.capabilities.set("X-GM-EXT-1", true);
    return Promise.resolve();
  });
  vi.spyOn(ImapFlow.prototype, "list").mockResolvedValue([toFolder("All"), toFolder("Trash")]);
});

const signIn = connectMail({ provider: gmail, address: "ada@gmail.com", key: KEY, onError });

it.effect("lists messages, and not what the server tells about a flag in between", () =>
  Effect.gen(function* () {
    fetch.mockImplementation(async function* () {
      yield await Promise.resolve({ seq: 1, uid: 7, emailId: "16", internalDate: new Date(1) });
      yield { seq: 1, uid: 7, flags: new Set(["seen"]) };
    });
    const connection = yield* signIn;
    const found: unknown[] = [];
    yield* connection.visitAllMessages((message) => {
      found.push(message);
    });

    expect(found).toStrictEqual([{ uid: 7, id: "10", receivedAt: new Date(1) }]);
  }).pipe(Effect.scoped, Effect.provide(MailServer.layer)),
);

it.effect("reports a mistake in the library at once, and asks for another connection", () =>
  Effect.gen(function* () {
    fetchOne.mockRejectedValue(new TypeError(`Cannot read LOGIN ${KEY}`));
    const connection = yield* signIn;

    expect(yield* Effect.flip(connection.readMessage(1))).toMatchObject({
      code: "mail_unreachable",
    });
    expect(onError).toHaveBeenCalledExactlyOnceWith(
      new Error("The mail library failed with a TypeError"),
      { source: "mail_connection" },
    );
    expect(inspect(onError.mock.calls, { depth: 10, showHidden: true })).not.toContain(KEY);
  }).pipe(Effect.scoped, Effect.provide(MailServer.layer)),
);

it.effect("tells when the structure of a message cannot be read, so that its source is", () =>
  Effect.gen(function* () {
    // The library leaves out a structure that nests too deep.
    fetchOne.mockResolvedValue({ seq: 1, uid: 7, emailId: "16", internalDate: new Date(1) });
    const connection = yield* signIn;

    expect(yield* connection.readMessage(7)).toMatchObject({ structure: null });
  }).pipe(Effect.scoped, Effect.provide(MailServer.layer)),
);

it.effect("tells that a message is why the connection ended", () =>
  Effect.gen(function* () {
    fetchOne.mockImplementation(function endConnection(this: ImapFlow) {
      this.emit("error", Object.assign(new Error("Too large"), { code: "LiteralTooLarge" }));
      this.close();
      return Promise.reject(Object.assign(new Error("Closed"), { code: "NoConnection" }));
    });
    const connection = yield* signIn;

    expect(yield* Effect.flip(connection.readMessage(1))).toMatchObject({
      code: "mail_message_unreadable",
    });
  }).pipe(Effect.scoped, Effect.provide(MailServer.layer)),
);

it.effect("does not leave all mail when the server hides spam", () =>
  Effect.gen(function* () {
    const connection = yield* signIn;
    expect(yield* connection.listDiscardedIds).toBeNull();
    expect(mailboxOpen).not.toHaveBeenCalled();
  }).pipe(Effect.scoped, Effect.provide(MailServer.layer)),
);
