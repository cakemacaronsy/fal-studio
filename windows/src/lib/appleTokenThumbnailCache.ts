// Usage: cache low-resolution previews for AppleToken assets on this device.
// The original file is fingerprint-matched locally and is never uploaded here.

import { base64Encode, imageThumbnail } from "./imageEncoding";
import {
  ensureDir,
  fileDisplayURL,
  isTauri,
  readBytes,
  writeBytes,
} from "./platform";

const THUMBNAIL_DIR = "appletoken-thumbnails";
const BROWSER_KEY_PREFIX = "fal-studio.appletoken-thumbnail.v1.";

function safeAssetID(assetID: string): string {
  return assetID.replace(/[^a-zA-Z0-9_-]/g, "_");
}

function thumbnailPath(assetID: string): string {
  return `${THUMBNAIL_DIR}/${safeAssetID(assetID)}.jpg`;
}

function browserKey(assetID: string): string {
  return `${BROWSER_KEY_PREFIX}${safeAssetID(assetID)}`;
}

export async function appleTokenThumbnailURL(assetID: string): Promise<string | null> {
  if (!isTauri) {
    try {
      const encoded = window.localStorage.getItem(browserKey(assetID));
      return encoded ? `data:image/jpeg;base64,${encoded}` : null;
    } catch {
      return null;
    }
  }
  const bytes = await readBytes(thumbnailPath(assetID));
  return bytes ? fileDisplayURL(thumbnailPath(assetID)) : null;
}

export async function cacheAppleTokenThumbnail(
  assetID: string,
  sourceBytes: Uint8Array
): Promise<string | null> {
  const thumbnail = await imageThumbnail(sourceBytes, 160);
  if (!thumbnail) return null;

  if (!isTauri) {
    try {
      const encoded = base64Encode(thumbnail);
      window.localStorage.setItem(browserKey(assetID), encoded);
      return `data:image/jpeg;base64,${encoded}`;
    } catch {
      return URL.createObjectURL(new Blob([thumbnail.slice().buffer], { type: "image/jpeg" }));
    }
  }

  await ensureDir(THUMBNAIL_DIR);
  await writeBytes(thumbnailPath(assetID), thumbnail);
  return fileDisplayURL(thumbnailPath(assetID));
}
