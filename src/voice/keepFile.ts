const partSize = 8_000_000;
/** A download that brings nothing for this long is stuck. */
export const stuckTime = 15_000;

export const wait = (time: number) => new Promise((resolve) => setTimeout(resolve, time));

async function downloadPart(url: string, from: number, onBytes: (loaded: number) => void) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout>;
  const waitForMore = () => {
    clearTimeout(timer);
    timer = setTimeout(() => controller.abort(), stuckTime);
  };
  waitForMore();
  try {
    const range = `bytes=${from}-${from + partSize - 1}`;
    const response = await fetch(url, { headers: { range }, signal: controller.signal });
    if (!response.ok || !response.body) throw new Error('The model could not be downloaded.');
    const reader = response.body.getReader();
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let loaded = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      waitForMore();
      chunks.push(value);
      loaded += value.length;
      onBytes(loaded);
    }
    // A server that does not know parts sends the whole file.
    const isPart = response.status === 206;
    const total = isPart ? Number(response.headers.get('content-range')?.split('/')[1]) : loaded;
    if (!total || loaded === 0) throw new Error('The size of the model is unknown.');
    return { part: new Blob(chunks), total };
  } finally {
    clearTimeout(timer!);
  }
}

/** Phones lose the connection for a moment all the time. */
async function downloadPartPatiently(url: string, from: number, onBytes: (loaded: number) => void) {
  for (const pause of [1000, 3000]) {
    try {
      return await downloadPart(url, from, onBytes);
    } catch {
      await wait(pause);
    }
  }
  return downloadPart(url, from, onBytes);
}

type Options = {
  /** The name of the cache for the parts. It is deleted when the file is complete. */
  partsName: string;
  /** How many parts to load at the same time. */
  atOnce: number;
  onProgress: (loaded: number, total: number) => void;
  /** Checked before every part. */
  isWanted?: () => boolean;
};

/**
 * Downloads a big file part by part and keeps every part, so a download that was interrupted goes on where it stopped.
 * Free4Talk starts the app again whenever someone looks at a camera, and that would lose all of it on a phone.
 */
export async function keepFile(url: string, cache: Cache, options: Options) {
  if (await cache.match(url)) return;
  const { partsName, atOnce, onProgress, isWanted = () => true } = options;
  const partCache = await caches.open(partsName);
  const parts: Blob[] = [];
  const loaded: number[] = [];
  let total = Infinity;

  const getPart = async (index: number) => {
    if (!isWanted()) throw new Error('This file is not needed any more.');
    const showPart = (bytes: number) => {
      loaded[index] = bytes;
      const sum = loaded.reduce((sum, size) => sum + (size ?? 0), 0);
      onProgress(sum, total);
    };
    const from = index * partSize;
    const key = `${url}?from=${from}`;
    const kept = await partCache.match(key);
    if (kept) {
      parts[index] = await kept.blob();
      total = Number(kept.headers.get('x-total'));
    } else {
      const { part, total: size } = await downloadPartPatiently(url, from, showPart);
      parts[index] = part;
      total = size;
      const headers = { 'x-total': String(total) };
      await partCache.put(key, new Response(part, { headers })).catch(() => {});
    }
    showPart(parts[index].size);
  };

  await getPart(0);
  let next = parts[0].size === total ? Infinity : 1;
  const getParts = async () => {
    while (next * partSize < total) {
      next += 1;
      await getPart(next - 1);
    }
  };
  try {
    await Promise.all(Array.from({ length: atOnce }, getParts));
  } finally {
    // After an error, the others stop too.
    next = Infinity;
  }
  const file = new Blob(parts);
  if (file.size !== total) throw new Error('A part of the model is missing.');
  // Without enough space the file is not kept.
  await cache.put(url, new Response(file)).catch(() => {});
  await caches.delete(partsName);
}
