import { useLayoutEffect, useRef } from "react";

import { serveApp } from "@clanki/client/data/apps";
import { APP_FRAME_PATH } from "@clanki/contracts/apps/frame";
import type { App } from "@clanki/contracts/apps/types";
import { client } from "#/lib/client.ts";

function whileVisible(start: () => () => void): () => void {
  let stop: (() => void) | null = null;
  const follow = () => {
    if (document.visibilityState === "visible") {
      stop ??= start();
    } else {
      stop?.();
      stop = null;
    }
  };
  follow();
  document.addEventListener("visibilitychange", follow);
  return () => {
    document.removeEventListener("visibilitychange", follow);
    stop?.();
  };
}

/** Give it the source as its `key`, because the frame does not take another page. */
export function AppFrame({ app: { slug, name, source } }: { app: App }) {
  const frameRef = useRef<HTMLIFrameElement>(null);

  // Before the browser paints, so that the frame cannot ask for its page first.
  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- answers the frame while it is on screen
  useLayoutEffect(() => {
    const getPage = () => frameRef.current?.contentWindow;
    return client.start(
      serveApp({
        slug,
        source,
        listen: (receive) => {
          const listener = (event: MessageEvent<unknown>) => {
            if (event.source === getPage()) {
              receive(event.data);
            }
          };
          window.addEventListener("message", listener);
          return () => window.removeEventListener("message", listener);
        },
        // Its origin is its own, so there is none to name here.
        send: (message) => getPage()?.postMessage(message, "*"),
        whileVisible,
      }),
      () => undefined,
    );
  }, [slug, source]);

  return (
    <iframe
      ref={frameRef}
      title={name}
      src={APP_FRAME_PATH}
      // Its own policy says so too. This one stays when the page goes elsewhere.
      sandbox="allow-scripts"
      className="block min-h-0 w-full flex-1 border-0"
    />
  );
}
