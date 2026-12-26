import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer, type TLSSocket } from "node:tls";

import { gmail } from "@clanki/contracts/integrations/mail/provider";

type FakePart = {
  type: string;
  content: string | Buffer;
  charset?: string;
  encoding?: string;
  filename?: string;
};
export type FakeMessage = {
  /** As Clanki stores it, in hexadecimal. */
  id: string;
  header: string;
  receivedAt: Date;
  parts: FakePart[];
  /** Instead of the description of `parts`, to lie about them. */
  structure?: string;
  /** Instead of what `header` and `parts` make together. */
  source?: string;
};
type Folder = {
  uidValidity: number;
  nextUid: number;
  messages: Array<FakeMessage & { uid: number }>;
};
type Client = {
  socket: TLSSocket;
  folder: Folder | null;
  idleTag: string | null;
  signInTag: string | null;
  news: string[];
};

export const ADDRESS = "ada@example.com";
/** As Google shows it. */
export const KEY = "abcd efgh ijkl mnop";

const FOLDERS = { all: String.raw`\All`, trash: String.raw`\Trash`, spam: String.raw`\Junk` };
export type FolderName = keyof typeof FOLDERS;

const CAPABILITIES =
  "IMAP4rev1 UNSELECT IDLE NAMESPACE QUOTA ID XLIST CHILDREN X-GM-EXT-1 UIDPLUS COMPRESS=DEFLATE ENABLE MOVE CONDSTORE ESEARCH UTF8=ACCEPT LIST-EXTENDED LIST-STATUS LITERAL- SPECIAL-USE AUTH=PLAIN SASL-IR";

/** Makes a certificate for this run only, so that no private key is in the repository. */
function createCertificate() {
  const directory = mkdtempSync(join(tmpdir(), "clanki-certificate-"));
  try {
    const [key, cert] = [join(directory, "key"), join(directory, "cert")];
    const subject = ["-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost"];
    const curve = ["-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes"];
    execFileSync(
      "openssl",
      ["req", "-x509", "-days", "2", ...curve, ...subject, "-keyout", key, "-out", cert],
      { stdio: "ignore" },
    );
    return { key: readFileSync(key, "utf8"), cert: readFileSync(cert, "utf8") };
  } finally {
    rmSync(directory, { recursive: true });
  }
}

const quote = (text: string | undefined) =>
  text === undefined ? "NIL" : `"${text.replaceAll(/[\\"]/g, String.raw`\$&`)}"`;

function describePart(part: FakePart): string {
  const [type, subtype] = part.type.split("/").map((word) => quote(word.toUpperCase()));
  const parameters = part.charset ? `("CHARSET" ${quote(part.charset)})` : "NIL";
  const lines = part.type.startsWith("text/") ? " 1" : "";
  const disposition = part.filename ? `("ATTACHMENT" ("FILENAME" ${quote(part.filename)}))` : "NIL";
  const size = Buffer.byteLength(part.content);
  return `(${type} ${subtype} ${parameters} NIL NIL ${quote(part.encoding ?? "7BIT")} ${size}${lines} NIL ${disposition} NIL)`;
}

function describeMessage({ parts, structure }: FakeMessage): string {
  if (structure !== undefined) {
    return structure;
  }
  return parts.length === 1
    ? describePart(parts[0])
    : `(${parts.map((part) => describePart(part)).join("")} "MIXED" ("BOUNDARY" "b") NIL NIL)`;
}

/** The message as it was sent, for as far as the tests need it. */
function writeSource({ header, parts, source }: FakeMessage): Buffer {
  if (source !== undefined) {
    return Buffer.from(source);
  }
  const written = parts.flatMap(({ type, charset = "utf-8", encoding = "7bit", content }) => [
    `--b\r\nContent-Type: ${type}; charset=${charset}\r\nContent-Transfer-Encoding: ${encoding}\r\n\r\n`,
    content,
    "\r\n",
  ]);
  const start = `${header}\r\nContent-Type: multipart/mixed; boundary=b\r\n\r\n`;
  return Buffer.concat([start, ...written, "--b--\r\n"].map((piece) => Buffer.from(piece)));
}

function formatDate(date: Date): string {
  const [, day, month, year, time] = /, (\d\d) (\w+) (\d+) (\S+)/.exec(date.toUTCString()) ?? [];
  return `"${day}-${month}-${year} ${time} +0000"`;
}

function inRange(range: string, value: number, last: number): boolean {
  return range.split(",").some((part) => {
    const [from, to = from] = part.split(":").map((end) => (end === "*" ? last : Number(end)));
    return value >= Math.min(from, to) && value <= Math.max(from, to);
  });
}

function readSection(message: FakeMessage, section: string): Buffer {
  if (section === "") {
    return writeSource(message);
  }
  return Buffer.from(
    section === "HEADER"
      ? `${message.header}\r\n\r\n`
      : (message.parts[Number(section) - 1]?.content ?? ""),
  );
}

/** An IMAP server that answers as Gmail does, as far as Clanki asks. Runs inside the test. */
export async function startFakeGmail() {
  const { key, cert } = createCertificate();
  const folders: Record<FolderName, Folder> = {
    all: { uidValidity: 1, nextUid: 1, messages: [] },
    trash: { uidValidity: 1, nextUid: 1, messages: [] },
    spam: { uidValidity: 1, nextUid: 1, messages: [] },
  };
  const clients = new Set<Client>();
  const fake = {
    commands: [] as string[],
    /** What the server says instead of letting anyone in. */
    refusal: null as string | null,
    /** Whose mailbox it is. */
    address: ADDRESS,
    /** Accepts connections, but no longer answers. */
    isSilent: false,
    /** Folders that the user has hidden from mail programs. */
    hidden: new Set<FolderName>(),
    /** Called for each message whose text is asked for. Return false to end the connection. */
    onRead: (_id: string): boolean => true,
  };

  function flush(client: Client) {
    for (const line of client.news.splice(0)) {
      client.socket.write(`* ${line}\r\n`);
    }
  }

  function tell(folder: Folder, line: string) {
    for (const client of clients) {
      if (client.folder === folder) {
        client.news.push(line);
        if (client.idleTag !== null) {
          flush(client);
        }
      }
    }
  }

  function add(name: FolderName, message: FakeMessage) {
    const folder = folders[name];
    folder.messages.push({ ...message, uid: folder.nextUid });
    folder.nextUid += 1;
    tell(folder, `${folder.messages.length} EXISTS`);
  }

  function remove(name: FolderName, id: string): FakeMessage {
    const folder = folders[name];
    const index = folder.messages.findIndex((message) => message.id === id);
    const [message] = folder.messages.splice(index, 1);
    tell(folder, `${index + 1} EXPUNGE`);
    return message;
  }

  function fetch(folder: Folder, byUid: boolean, range: string, items: string, client: Client) {
    const last = byUid ? (folder.messages.at(-1)?.uid ?? 0) : folder.messages.length;
    for (const [index, message] of folder.messages.entries()) {
      if (!inRange(range, byUid ? message.uid : index + 1, last)) {
        continue;
      }
      const pieces: Array<string | Buffer> = [
        `* ${index + 1} FETCH (UID ${message.uid} X-GM-MSGID ${BigInt(`0x${message.id}`)}`,
      ];
      if (items.includes("INTERNALDATE")) {
        pieces.push(` INTERNALDATE ${formatDate(message.receivedAt)}`);
      }
      if (items.includes("BODYSTRUCTURE")) {
        pieces.push(` BODYSTRUCTURE ${describeMessage(message)}`);
      }
      for (const [, section, start, length] of items.matchAll(
        /BODY\.PEEK\[([^\]]*)\]<(\d+)\.(\d+)>/g,
      )) {
        if (!fake.onRead(message.id)) {
          client.socket.destroy();
          return;
        }
        const whole = readSection(message, section);
        const content = whole.subarray(Number(start), Number(start) + Number(length));
        pieces.push(` BODY[${section}]<${start}> {${content.length}}\r\n`, content);
      }
      client.socket.write(Buffer.concat([...pieces, ")\r\n"].map((piece) => Buffer.from(piece))));
    }
  }

  function search(folder: Folder, criteria: string): number[] {
    const last = folder.messages.at(-1)?.uid ?? 0;
    const uids = /^UID (\S+)$/.exec(criteria)?.[1];
    const id = /^X-GM-MSGID "?(\d+)"?$/.exec(criteria)?.[1];
    const words = /^X-GM-RAW "?([^"]*)"?$/.exec(criteria)?.[1];
    return folder.messages
      .filter(
        (message) =>
          (uids !== undefined && inRange(uids, message.uid, last)) ||
          (id !== undefined && BigInt(`0x${message.id}`) === BigInt(id)) ||
          (words !== undefined && message.header.includes(words)),
      )
      .map(({ uid }) => uid);
  }

  function signIn(tag: string, credentials: string): string {
    const [, user, password] = Buffer.from(credentials, "base64").toString().split("\0");
    const isRight = user === fake.address && password === KEY.replaceAll(" ", "");
    if (isRight && fake.refusal === null) {
      return `${tag} OK authenticated (Success)`;
    }
    return `${tag} NO ${fake.refusal ?? "[AUTHENTICATIONFAILED] Invalid credentials (Failure)"}`;
  }

  function answer(client: Client, tag: string, command: string): void {
    const { socket } = client;
    const reply = (text: string) => socket.write(`${text}\r\n`);
    const done = (text = "Success") => reply(`${tag} OK ${text}`);
    const [name] = /^(?:UID )?[A-Z]+/.exec(command) ?? [""];
    const rest = command.slice(name.length + 1);

    switch (name) {
      case "CAPABILITY":
        reply(`* CAPABILITY ${CAPABILITIES}`);
        done();
        return;
      case "ID":
        reply(`* ID ("name" "GImap" "vendor" "Google, Inc.")`);
        done();
        return;
      case "AUTHENTICATE":
        client.signInTag = tag;
        reply("+ ");
        return;
      case "NAMESPACE":
        reply(`* NAMESPACE (("" "/")) NIL NIL`);
        done();
        return;
      case "LIST": {
        reply(`* LIST (\\HasNoChildren) "/" "INBOX"`);
        for (const [folder, use] of Object.entries(FOLDERS)) {
          if (![...fake.hidden].some((hidden) => hidden === folder)) {
            reply(`* LIST (\\HasNoChildren ${use}) "/" "[Gmail]/${folder}"`);
          }
        }
        done();
        return;
      }
      case "EXAMINE": {
        const folder = Object.entries(folders).find(([path]) => rest.includes(`/${path}`))?.[1];
        if (!folder) {
          reply(`${tag} NO [NONEXISTENT] Unknown Mailbox`);
          return;
        }
        client.folder = folder;
        client.news = [];
        reply(`* FLAGS (\\Seen)`);
        reply(`* OK [UIDVALIDITY ${folder.uidValidity}] UIDs valid.`);
        reply(`* ${folder.messages.length} EXISTS`);
        reply(`* OK [UIDNEXT ${folder.nextUid}] Predicted next UID.`);
        done("[READ-ONLY] selected. (Success)");
        return;
      }
      case "IDLE":
        client.idleTag = tag;
        reply("+ idling");
        flush(client);
        return;
      case "UID SEARCH":
      case "SEARCH": {
        const [, isExtended, criteria] = /^(RETURN \([^)]*\) )?(.*)$/.exec(rest) ?? [];
        const uids = client.folder ? search(client.folder, criteria) : [];
        reply(
          isExtended
            ? `* ESEARCH (TAG "${tag}") UID${uids.length > 0 ? ` ALL ${uids.join(",")}` : ""}`
            : `* SEARCH ${uids.join(" ")}`,
        );
        done();
        return;
      }
      case "UID FETCH":
      case "FETCH": {
        const [, range, items] = /^(\S+) (.*)$/.exec(rest) ?? [];
        if (client.folder) {
          fetch(client.folder, name === "UID FETCH", range, items, client);
        }
        done();
        return;
      }
      case "NOOP":
      case "ENABLE":
        flush(client);
        done();
        return;
      case "LOGOUT":
        reply("* BYE");
        done();
        socket.end();
        return;
      default:
        reply(`${tag} BAD Unknown command`);
    }
  }

  const server = createServer({ key, cert }, (socket) => {
    const client: Client = { socket, folder: null, idleTag: null, signInTag: null, news: [] };
    clients.add(client);
    socket.on("close", () => {
      clients.delete(client);
    });
    socket.on("error", () => {});
    socket.write("* OK Gimap ready for requests\r\n");
    let input = "";
    socket.on("data", (chunk) => {
      input += chunk.toString();
      for (let end = input.indexOf("\r\n"); end !== -1; end = input.indexOf("\r\n")) {
        const line = input.slice(0, end);
        input = input.slice(end + 2);
        fake.commands.push(line);
        if (fake.isSilent) {
          continue;
        }
        if (client.idleTag !== null) {
          const tag = client.idleTag;
          client.idleTag = null;
          socket.write(line === "DONE" ? `${tag} OK IDLE terminated\r\n` : `${tag} BAD\r\n`);
          continue;
        }
        if (client.signInTag !== null) {
          socket.write(`${signIn(client.signInTag, line)}\r\n`);
          client.signInTag = null;
          continue;
        }
        const space = line.indexOf(" ");
        answer(client, line.slice(0, space), line.slice(space + 1));
      }
    });
  });
  // What a client that does not trust the certificate does to it.
  server.on("tlsClientError", () => {});

  async function listen(port: number): Promise<number> {
    await new Promise<void>((resolve) => {
      server.listen(port, "127.0.0.1", resolve);
    });
    const address = server.address();
    return typeof address === "object" && address ? address.port : 0;
  }
  const disconnect = () => {
    for (const { socket } of clients) {
      socket.destroy();
    }
  };
  const port = await listen(0);

  return Object.assign(fake, {
    ca: cert,
    provider: { ...gmail, host: "localhost", port },

    deliver: (message: FakeMessage) => add("all", message),
    move: (id: string, from: FolderName, to: FolderName) => add(to, remove(from, id)),
    remove,
    /** Numbers all messages anew, as after a repair of the mailbox. */
    renumber() {
      folders.all.uidValidity += 1;
      folders.all.nextUid = 1000;
      for (const message of folders.all.messages) {
        message.uid = folders.all.nextUid;
        folders.all.nextUid += 1;
      }
      disconnect();
    },
    /** Whether a client is waiting for news. */
    isWatched: () => [...clients].some(({ idleTag }) => idleTag !== null),
    countClients: () => clients.size,
    disconnect,

    /** No longer answers, and drops who is connected. */
    async pause() {
      const closed = new Promise((resolve) => {
        server.close(resolve);
      });
      disconnect();
      await closed;
    },
    resume: () => listen(port),
    async stop() {
      if (server.listening) {
        await this.pause();
      }
    },
  });
}

export type FakeGmail = Awaited<ReturnType<typeof startFakeGmail>>;
