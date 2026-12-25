import { describe, expect, it } from "vite-plus/test";

import {
  ChatImageError,
  imagePartToSrc,
  MAX_CHAT_IMAGE_BYTES,
  readImageFileAsContentPart,
  validateChatImageFile,
} from "#/lib/ai/chat-images.ts";

function createFile(type: string, size: number, name = "photo.png") {
  return new File([new Uint8Array(size)], name, { type });
}

describe("validateChatImageFile", () => {
  it("accepts supported image types within the size limit", () => {
    expect(validateChatImageFile(createFile("image/png", 1024))).toBe("image/png");
  });

  it("rejects unsupported mime types", () => {
    expect(() => validateChatImageFile(createFile("application/pdf", 1024, "doc.pdf"))).toThrow(
      ChatImageError,
    );
  });

  it("rejects images larger than the limit", () => {
    expect(() =>
      validateChatImageFile(createFile("image/jpeg", MAX_CHAT_IMAGE_BYTES + 1, "large.jpg")),
    ).toThrow(ChatImageError);
  });
});

describe("readImageFileAsContentPart", () => {
  it("returns a base64 image content part", async () => {
    const file = createFile("image/png", 3);
    const part = await readImageFileAsContentPart(file);

    expect(part.type).toBe("image");
    if (part.type !== "image") {
      throw new Error("Expected image content part");
    }
    expect(part.source.type).toBe("data");
    if (part.source.type !== "data") {
      throw new Error("Expected inline image data");
    }
    expect(part.source.mimeType).toBe("image/png");
    expect(part.source.value.length).toBeGreaterThan(0);
  });
});

describe("imagePartToSrc", () => {
  it("builds a data URL from inline image parts", () => {
    expect(
      imagePartToSrc({
        type: "image",
        source: { type: "data", value: "abc123", mimeType: "image/png" },
      }),
    ).toBe("data:image/png;base64,abc123");
  });

  it("returns URL sources unchanged", () => {
    expect(
      imagePartToSrc({
        type: "image",
        source: { type: "url", value: "https://example.com/photo.jpg" },
      }),
    ).toBe("https://example.com/photo.jpg");
  });
});
