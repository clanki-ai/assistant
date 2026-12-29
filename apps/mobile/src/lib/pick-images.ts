import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { launchCameraAsync, launchImageLibraryAsync } from "expo-image-picker";

import type { UserMessageInput } from "@clanki/contracts/chats/types";

/** An image of this size stays far below what the server takes, whatever the camera made. */
const MAX_SIDE = 2048;

export type PickedImage = { uri: string; image: UserMessageInput["images"][number] };

async function shrink(source: string): Promise<PickedImage> {
  const original = await ImageManipulator.manipulate(source).renderAsync();
  const { width, height } = original;
  const rendered =
    Math.max(width, height) > MAX_SIDE
      ? await ImageManipulator.manipulate(original)
          .resize(width > height ? { width: MAX_SIDE } : { height: MAX_SIDE })
          .renderAsync()
      : original;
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

export async function readImages(uris: readonly string[]): Promise<PickedImage[]> {
  const images: PickedImage[] = [];
  // One at a time, because a few large photos together do not fit in memory.
  for (const uri of uris) {
    images.push(await shrink(uri));
  }
  return images;
}

/** The picker of iOS runs outside of the app, so it needs no permission. */
export async function pickImages(limit: number): Promise<PickedImage[]> {
  const { assets } = await launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsMultipleSelection: true,
    orderedSelection: true,
    selectionLimit: limit,
  });
  return readImages((assets ?? []).map(({ uri }) => uri));
}

/** Needs the permission for the camera. */
export async function takePhoto(): Promise<PickedImage[]> {
  const { assets } = await launchCameraAsync({ mediaTypes: ["images"] });
  return readImages((assets ?? []).map(({ uri }) => uri));
}
