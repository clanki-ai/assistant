import { expect, it } from "vite-plus/test";

import { chooseTextParts } from "./message.ts";

it("does not take the text of an attached email for that of the message", () => {
  const text = { part: "1", type: "text/plain", size: 12 };
  const attached = {
    part: "2",
    type: "message/rfc822",
    childNodes: [{ part: "2.1", type: "text/plain", size: 900 }],
  };

  expect(chooseTextParts({ type: "multipart/mixed", childNodes: [text, attached] })).toStrictEqual([
    { path: "1", type: "text/plain", part: text },
  ]);
});
