import { useLayoutEffect, useRef } from "react";

import { answerAppMessage } from "@clanki/client/data/apps";
import { APP_FRAME_PATH } from "@clanki/contracts/apps/frame";
import type { App } from "@clanki/contracts/apps/types";
import { client } from "#/lib/client.ts";

/** Give it the source as its `key`, because the frame does not take another page. */
export function AppFrame({ app: { name, source } }: { app: App }) {
  const frameRef = useRef<HTMLIFrameElement>(null);

  // Before the browser paints, so that the frame cannot ask for its page first.
  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- answers the frame while it is on screen
  useLayoutEffect(() => {
    const receive = async (event: MessageEvent<unknown>) => {
      const page = frameRef.current?.contentWindow;
      if (!page || event.source !== page) {
        return;
      }
      const answer = await client.run(answerAppMessage(event.data, source));
      if (answer !== null) {
        // Its origin is its own, so there is none to name here.
        page.postMessage(answer, "*");
      }
    };
    const listener = (event: MessageEvent<unknown>) => void receive(event);
    window.addEventListener("message", listener);
    return () => window.removeEventListener("message", listener);
  }, [source]);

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
