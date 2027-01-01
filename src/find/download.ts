type Options = {
  signal: AbortSignal;
  /** The first byte, and the one after the last. */
  range?: [from: number, to: number];
  onProgress?: (done: number, total: number) => void;
};

/** The server gave an answer, but not the file. Asking again would not help. */
class WrongAnswer extends Error {}

/** So long may a server be silent, in milliseconds. Now and then one never answers, and a second try works at once. */
const maxSilence = 8_000;
const maxSilenceOfLastTry = 15_000;
/** A smaller download starts again when the line breaks. */
const worthKeeping = 1_000_000;

/** Downloads a file, or a part of it. When the line breaks, it goes on where it stopped. */
export async function download(url: string, { signal, range, onProgress }: Options): Promise<Blob> {
  let chunks: Uint8Array<ArrayBuffer>[] = [];
  let done = 0;
  let total = range ? range[1] - range[0] : 0;
  let isLastTry = false;

  const loadTheRest = async () => {
    const attempt = new AbortController();
    const silence = isLastTry ? maxSilenceOfLastTry : maxSilence;
    const stop = () => attempt.abort();
    let timer = setTimeout(stop, silence);
    signal.addEventListener('abort', stop);
    try {
      signal.throwIfAborted();
      const isPart = range !== undefined || done > 0;
      const from = (range?.[0] ?? 0) + done;
      const last = range ? range[1] - 1 : '';
      const headers: HeadersInit = isPart ? { Range: `bytes=${from}-${last}` } : {};
      const response = await fetch(url, { headers, signal: attempt.signal });
      // The whole file in place of a part could be gigabytes.
      const isRight = isPart ? response.status === 206 : response.ok;
      if (!isRight || !response.body) {
        stop();
        throw new WrongAnswer(`${url} answered ${response.status}`);
      }
      // For a file that the server has packed, this is the packed size, and that can be the larger one.
      // Other sites hide that they packed a file. They only do it with text, which always gets smaller.
      const isPacked = response.headers.has('content-encoding');
      if (!isPart && !isPacked) total = Number(response.headers.get('content-length'));
      const reader = response.body.getReader();
      while (true) {
        const { value } = await reader.read();
        if (!value) break;
        clearTimeout(timer);
        timer = setTimeout(stop, silence);
        chunks.push(value);
        done += value.length;
        onProgress?.(done, total);
      }
      if (done < total) throw new Error(`${url} ended too early`);
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', stop);
    }
  };

  while (true) {
    const doneBefore = done;
    try {
      await loadTheRest();
      return new Blob(chunks);
    } catch (error) {
      if (signal.aborted || isLastTry || error instanceof WrongAnswer) throw error;
      if (done > doneBefore && done >= worthKeeping) continue;
      // Not every server lets an app ask for the rest of a file, so this starts again from the beginning.
      isLastTry = true;
      chunks = [];
      done = 0;
    }
  }
}

export const readBytes = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());
