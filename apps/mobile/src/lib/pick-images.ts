import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { launchImageLibraryAsync } from "expo-image-picker";

import type { UserMessageInput } from "@clanki/contracts/chats/types";

/** An image of this size stays far below what the server takes, whatever the camera made. */
const MAX_SIDE = 2048;

export type PickedImage = { uri: string; image: UserMessageInput["images"][number] };

async function shrink(asset: { uri: string; width: number; height: number }): Promise<PickedImage> {
  const context = ImageManipulator.manipulate(asset.uri);
  if (Math.max(asset.width, asset.height) > MAX_SIDE) {
    context.resize(asset.width > asset.height ? { width: MAX_SIDE } : { height: MAX_SIDE });
  }
  const rendered = await context.renderAsync();
  // Photos of an iPhone are HEIC, which the server does not take.
  const { uri, base64 } = await rendered.saveAsync({
    base64: true,
    compress: 0.8,
    format: SaveFormat.JPEG,
  });
  if (!base64) {
    throw new Error("The photo could not be converted.");
  }
  return { uri, image: { mimeType: "image/jpeg", data: base64 } };
}

/** The picker of iOS runs outside of the app, so it needs no permission. */
export async function pickImages(limit: number): Promise<PickedImage[]> {
  const { assets } = await launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsMultipleSelection: true,
    orderedSelection: true,
    selectionLimit: limit,
  });
  const images: PickedImage[] = [];
  // One at a time, because a few large photos together do not fit in memory.
  for (const asset of assets ?? []) {
    images.push(await shrink(asset));
  }
  return images;
}
