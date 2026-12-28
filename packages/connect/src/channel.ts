import { decodeFrame, encodeFrame, type Frame, type FrameType } from "./frames.ts";
import type { Ciphers } from "./noise.ts";

/** What carries the messages, such as a WebSocket. It must keep them whole and in order. */
export type Transport = {
  /**
   * Gets at most 64 KiB. The server reads on in the body of an answer only after the promise, so
   * give one that waits while too much is queued. It must never reject, and must also resolve when
   * the transport closes.
   */
  send: (message: Uint8Array) => void | Promise<void>;
  /** Called once, when a message was refused. The transport must be closed then. */
  close: (error: Error) => void;
};

/** What the owner of the transport calls. */
export type Incoming = {
  receive: (message: Uint8Array) => void;
  closed: () => void;
};

/** Nobody signed what this says, so only use it to tell the user what to update. */
export class OtherChannel extends Error {
  readonly isServerOlder: boolean;

  constructor(isServerOlder: boolean) {
    super("The other end has another version of the encrypted connection");
    this.isServerOlder = isServerOlder;
  }
}

type End = {
  /** Gets the first message, and throws when it is not from the right other end. */
  finishHandshake: (message: Uint8Array) => Ciphers;
  onFrame: (frame: Frame) => void;
  onClosed: (error: Error) => void;
};

/** What both ends have in common. */
export function createChannel(transport: Transport, end: End) {
  let ciphers: Ciphers | null = null;
  let closedBy: Error | null = null;
  const beforeHandshake: Uint8Array[] = [];
  /** What the last `send` returned. */
  let room: void | Promise<void>;

  const send = (message: Uint8Array) => {
    room = transport.send(message);
  };

  const stop = (error: Error) => {
    if (closedBy === null) {
      closedBy = error;
      end.onClosed(error);
    }
  };

  const sendFrame = (type: FrameType, id: number, payload: Uint8Array = new Uint8Array()) => {
    const frame = encodeFrame({ type, id, payload });
    if (closedBy !== null) {
      return;
    }
    if (ciphers === null) {
      beforeHandshake.push(frame);
    } else {
      send(ciphers.outgoing.encrypt(frame));
    }
  };

  const read = (message: Uint8Array) => {
    if (ciphers !== null) {
      end.onFrame(decodeFrame(ciphers.incoming.decrypt(message)));
      return;
    }
    ciphers = end.finishHandshake(message);
    for (const frame of beforeHandshake.splice(0)) {
      send(ciphers.outgoing.encrypt(frame));
    }
  };

  const incoming: Incoming = {
    receive(message) {
      if (closedBy !== null) {
        return;
      }
      try {
        read(message);
      } catch (error_) {
        const error =
          error_ instanceof OtherChannel
            ? error_
            : new Error("The encrypted connection was refused", { cause: error_ });
        stop(error);
        transport.close(error);
      }
    },
    closed: () => stop(new Error("The encrypted connection was closed")),
  };

  return { ...incoming, send, sendFrame, waitForRoom: async () => room, closedBy: () => closedBy };
}
