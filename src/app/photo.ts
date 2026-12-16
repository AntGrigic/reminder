import { MAX_ITEM_PHOTO, MAX_PHOTO } from './data/backend';
import { t } from './i18n';

/** The largest picture file that can be chosen. It is shrunk before it is saved, whatever its size. */
const MAX_FILE = 10 * 1024 * 1024;

/** Pictures are stored this many pixels wide and high: plenty for the largest circle the app draws. */
const SIZE = 128;

/**
 * Turns a picture someone picked into a small square one (cut from its middle) as a data: URL.
 * It is stored inside the Firestore documents themselves, which keeps the app on Firebase's free
 * plan (file storage needs the paid one), so it has to stay small: a few kilobytes.
 */
export async function toAvatar(file: Blob): Promise<string> {
  const image = await load(file);
  const side = Math.min(image.naturalWidth, image.naturalHeight);
  if (!side) throw new Error(t('That file is not a picture.'));
  return shrink(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, SIZE, SIZE, MAX_PHOTO);
}

/** Longest side of a picture on an item: enough to read a label on a phone screen. */
const ITEM_SIDE = 640;

/** The picture of "the exact thing to buy": the whole photo, scaled down, as a data: URL. */
export async function toItemPhoto(file: Blob): Promise<string> {
  const image = await load(file);
  const { naturalWidth: w, naturalHeight: h } = image;
  if (!w || !h) throw new Error(t('That file is not a picture.'));
  const scale = Math.min(1, ITEM_SIDE / Math.max(w, h));
  return shrink(image, 0, 0, w, h, Math.round(w * scale), Math.round(h * scale), MAX_ITEM_PHOTO);
}

function shrink(image: HTMLImageElement, sx: number, sy: number, sw: number, sh: number, width: number, height: number, max: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error(t('Could not read that picture.'));
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, sx, sy, sw, sh, 0, 0, width, height);
  // Lower the quality step by step in the rare case a very detailed picture comes out too big.
  for (const quality of [0.8, 0.68, 0.55, 0.4, 0.28]) {
    const url = canvas.toDataURL('image/jpeg', quality);
    if (url.length <= max) return url;
  }
  throw new Error(t('That picture could not be made small enough.'));
}

function load(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    if (file.size > MAX_FILE) return reject(new Error(t('That picture is larger than 10 MB. Choose a smaller one.')));
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(t('That file is not a picture.')));
    };
    image.src = url;
  });
}
