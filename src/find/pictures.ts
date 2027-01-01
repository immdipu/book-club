// Makes the pictures of a book ready for a PDF, which can hold a JPEG as it is.

export type Picture = {
  jpeg: Uint8Array<ArrayBuffer>;
  width: number;
  height: number;
  isGrey: boolean;
};

/** Enough for a page that fills the screen of a good phone. */
const maxWidth = 1000;

/** Reads the size from a JPEG, or returns null if it is another kind of file. */
export function readJpeg(bytes: Uint8Array<ArrayBuffer>): Picture | null {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let at = 2;
  while (at + 9 < bytes.length && bytes[at] === 0xff) {
    const mark = bytes[at + 1];
    const isSize = mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark);
    if (isSize) {
      const height = bytes[at + 5] * 256 + bytes[at + 6];
      const width = bytes[at + 7] * 256 + bytes[at + 8];
      const colours = bytes[at + 9];
      // Four colours are for a printing press, and no browser agrees with another about them.
      if (colours !== 1 && colours !== 3) return null;
      return { jpeg: bytes, width, height, isGrey: colours === 1 };
    }
    // Some files have more than one 0xff before a mark.
    at += mark === 0xff ? 1 : 2 + bytes[at + 2] * 256 + bytes[at + 3];
  }
  return null;
}

/** Turns any picture into a JPEG that is not larger than it has to be. Returns null if it is damaged. */
export async function toPicture(bytes: Uint8Array<ArrayBuffer>): Promise<Picture | null> {
  const ready = readJpeg(bytes);
  if (ready && ready.width <= maxWidth * 1.2) return ready;
  const original = await createImageBitmap(new Blob([bytes])).catch(() => null);
  if (!original) return null;
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, maxWidth / original.width);
  canvas.width = Math.round(original.width * scale);
  canvas.height = Math.round(original.height * scale);
  const context = canvas.getContext('2d')!;
  // A JPEG has no empty places, and they would become black.
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(original, 0, 0, canvas.width, canvas.height);
  original.close();
  const file = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', 0.8),
  );
  return file && readJpeg(new Uint8Array(await file.arrayBuffer()));
}
