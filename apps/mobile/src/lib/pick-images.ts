import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import {
  launchCameraAsync,
  launchImageLibraryAsync,
  UIImagePickerPreferredAssetRepresentationMode,
} from "expo-image-picker";

import type { UserMessageInput } from "@clanki/contracts/chats/types";

/** An image of this size stays far below what the server takes, whatever the camera made. */
const MAX_SIDE = 2048;

type ReadImage = { uri: string; image: UserMessageInput["images"][number] };

/** Shows from its own file until it is read. The ID stays the same. */
export type PickedImage = { id: string } & (ReadImage | { uri: string; image: null });

export async function readImage(source: string): Promise<ReadImage> {
  // Reads it at this size at once, because the whole photo takes seconds and much memory.
  const rendered = await ImageManipulator.manipulate(source, {
    maxWidth: MAX_SIDE,
    maxHeight: MAX_SIDE,
  }).renderAsync();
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
export async function pickImages(limit: number): Promise<string[]> {
  const { assets } = await launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsMultipleSelection: true,
    orderedSelection: true,
    selectionLimit: limit,
    // Gives the file as it is. Otherwise each photo is converted before it can show.
    preferredAssetRepresentationMode: UIImagePickerPreferredAssetRepresentationMode.Current,
  });
  return (assets ?? []).map(({ uri }) => uri);
}

/** Needs the permission for the camera. */
export async function takePhoto(): Promise<string[]> {
  const { assets } = await launchCameraAsync({ mediaTypes: ["images"] });
  return (assets ?? []).map(({ uri }) => uri);
}
