import { expect, it } from "vite-plus/test";

import { ChatFileError, MAX_CHAT_FILE_BYTES, readChatFile } from "./files.ts";

const createFile = (type: string, size: number) =>
  new File([new Uint8Array(size)], "bill", { type });

it("encodes a file", async () => {
  expect(await readChatFile(createFile("text/plain", 3), ["text/plain"])).toStrictEqual({
    name: "bill",
    mimeType: "text/plain",
    data: "AAAA",
  });
});

it.each([
  ["a type that the AI cannot read", createFile("application/pdf", 3)],
  ["a file over the limit", createFile("text/plain", MAX_CHAT_FILE_BYTES + 1)],
])("refuses %s", async (_, file) => {
  await expect(readChatFile(file, ["text/plain"])).rejects.toThrow(ChatFileError);
});
