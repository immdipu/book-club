/** A picture as plain text, for a message or for the shelf. */
export async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const pieceLength = 8192;
  let letters = '';
  for (let start = 0; start < bytes.length; start += pieceLength) {
    letters += String.fromCharCode(...bytes.subarray(start, start + pieceLength));
  }
  return btoa(letters);
}
