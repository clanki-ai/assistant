import { describe, expect, it } from "vite-plus/test";

import { ChatImageError, MAX_CHAT_IMAGE_BYTES, readChatImage } from "./images.ts";

const createFile = (type: string, size: number) =>
  new File([new Uint8Array(size)], "photo", { type });

describe("readChatImage", () => {
  it("encodes an image", async () => {
    expect(await readChatImage(createFile("image/png", 3))).toStrictEqual({
      mimeType: "image/png",
      data: "AAAA",
    });
  });

  it.each([
    ["other files", createFile("application/pdf", 3)],
    ["images over the limit", createFile("image/jpeg", MAX_CHAT_IMAGE_BYTES + 1)],
  ])("refuses %s", async (_, file) => {
    await expect(readChatImage(file)).rejects.toThrow(ChatImageError);
  });
});
