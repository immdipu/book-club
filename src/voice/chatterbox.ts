// The biggest voice: Chatterbox Turbo by Resemble AI (MIT). It can laugh, but it needs a computer with a good graphics
// card. chatterbox.worker.ts runs it. Until it is ready, and on every other device, a voice of humanVoice.ts reads.
import { hasCrashedOn, saveSetting } from '../settings.ts';
import { changeLook, get, set, showNotice } from '../state.ts';
import { textForChatterbox } from './chatterboxText.ts';
import { keepFile } from './keepFile.ts';

export type ToChatterbox =
  | { type: 'start'; cacheName: string; base: string; voiceUrl: string }
  | { type: 'say'; id: number; text: string }
  | { type: 'stop'; id: number };

export type FromChatterbox =
  | { type: 'ready' }
  /** `time` is how many milliseconds it took. Without `pcm`, the sentence did not work. */
  | { type: 'sound'; id: number; pcm: Float32Array<ArrayBuffer> | null; time: number }
  | { type: 'failed'; reason: string };

const base =
  'https://huggingface.co/ResembleAI/chatterbox-turbo-ONNX/resolve/d21799bd0354adb85e348b8a0442a8405110a2cf';

const files = [
  { name: 'tokenizer.json', size: 3_562_272 },
  { name: 'onnx/embed_tokens_q4f16.onnx', size: 2_548 },
  { name: 'onnx/embed_tokens_q4f16.onnx_data', size: 33_648_688 },
  { name: 'onnx/language_model_q4f16.onnx', size: 276_803 },
  { name: 'onnx/language_model_q4f16.onnx_data', size: 183_981_430 },
  { name: 'onnx/conditional_decoder_q4.onnx', size: 2_179_022 },
  { name: 'onnx/conditional_decoder_q4.onnx_data', size: 246_397_384 },
];
const totalSize = files.reduce((sum, { size }) => sum + size, 0);
export const chatterboxMegabytes = Math.round(totalSize / 1_000_000);

export const chatterboxRate = 24_000;
/** It is louder than the other voices. */
const loudness = 0.4;

const cacheName = 'chatterbox-1';
// See hasCrashedOn().
const testKey = 'chatterbox-test';

type Computer = Navigator & {
  /** Only Chrome, Edge and other browsers of that family have this. */
  userAgentData?: { platform: string };
  deviceMemory?: number;
  gpu?: { requestAdapter: () => Promise<{ features: Set<string> } | null> };
};

/** Only tried in browsers like Chrome, on computers. It needs about 1.5 GB of memory, too much for a phone. */
async function isFit(): Promise<boolean> {
  const { userAgentData, deviceMemory = 8, gpu } = navigator as Computer;
  if (!userAgentData || userAgentData.platform === 'Android' || deviceMemory < 8) return false;
  const adapter = await gpu?.requestAdapter();
  return adapter?.features.has('shader-f16') ?? false;
}

async function isKept(): Promise<boolean> {
  const cache = await caches.open(cacheName);
  return (await cache.keys()).length === files.length;
}

/** Checks whether this device can run Chatterbox, and whether it is still here from an earlier visit. */
export async function findChatterbox() {
  const hasCrashed = hasCrashedOn(testKey);
  if (hasCrashed && get().look.voice === 'chatterbox') changeLook({ voice: 'woman' });
  if (!(await isFit().catch(() => false))) return;
  set({ chatterbox: (await isKept().catch(() => false)) ? 'kept' : 'no' });
}

async function download() {
  const cache = await caches.open(cacheName);
  let before = 0;
  for (const { name, size } of files) {
    await keepFile(`${base}/${name}`, cache, {
      partsName: 'chatterbox-parts',
      atOnce: 4,
      onProgress: (loaded) => {
        const chatterboxProgress = Math.floor(((before + loaded) / totalSize) * 100);
        if (chatterboxProgress !== get().chatterboxProgress) set({ chatterboxProgress });
      },
      // Choosing another voice stops the download. The parts stay.
      isWanted: () => get().look.voice === 'chatterbox',
    });
    before += size;
  }
}

let worker: Worker | null = null;
let loading: Promise<void> | null = null;

export function loadChatterbox(): Promise<void> {
  const { chatterbox } = get();
  if (chatterbox === 'unfit' || chatterbox === 'ready') return Promise.resolve();
  loading ??= load().finally(() => (loading = null));
  return loading;
}

async function load() {
  const wasKept = await isKept().catch(() => false);
  set({ chatterbox: 'loading', chatterboxProgress: wasKept ? 100 : 0 });
  try {
    await download();
    if (!(await isKept())) throw new Error('There is not enough space.');
  } catch {
    set({ chatterbox: 'no' });
    if (get().look.voice !== 'chatterbox') return;
    showNotice('Chatterbox could not be loaded. Check your internet and your free space.');
    return;
  }
  // The book was closed in the meantime.
  if (!get().book) {
    set({ chatterbox: 'kept' });
    return;
  }
  saveSetting(testKey, '1');
  const isReady = await startWorker();
  if (!isReady) return;
  behind = 0;
  set({ chatterbox: 'ready' });
  if (!get().book) unloadChatterbox();
  else if (!wasKept) showNotice('Chatterbox is ready.');
}

type Pcm = Float32Array<ArrayBuffer>;
/** The sentences in work, and whom to tell when they are done. */
const jobs = new Map<number, (pcm: Pcm | null) => void>();
let lastId = 0;

function startWorker(): Promise<boolean> {
  return new Promise((resolve) => {
    worker = new Worker(new URL('./chatterbox.worker.ts', import.meta.url), { type: 'module' });
    const fail = (reason: string) => {
      console.warn('Chatterbox:', reason);
      giveUp('Chatterbox does not work on this computer, so Sterling reads.');
      resolve(false);
    };
    worker.onerror = ({ message }) => fail(message);
    worker.onmessage = ({ data }: MessageEvent<FromChatterbox>) => {
      if (data.type === 'failed') fail(data.reason);
      else if (data.type === 'ready') resolve(true);
      else receiveSound(data);
    };
    const voiceUrl = new URL('voices/chatterbox.bin', document.baseURI).href;
    send({ type: 'start', cacheName, base, voiceUrl });
  });
}

const send = (message: ToChatterbox) => worker?.postMessage(message);

function stopWorker() {
  worker?.terminate();
  worker = null;
  for (const finish of jobs.values()) finish(null);
  jobs.clear();
}

/** Sterling reads from now on. Choosing Chatterbox in the list tries it again. */
function giveUp(notice: string) {
  saveSetting(testKey, '');
  if (get().look.voice === 'chatterbox') changeLook({ voice: 'sterling' });
  set({ chatterbox: 'stopped' });
  stopWorker();
  showNotice(notice);
}

/** Frees the memory. The files stay in the cache. */
export function unloadChatterbox() {
  if (get().chatterbox !== 'ready') return;
  saveSetting(testKey, '');
  set({ chatterbox: 'kept' });
  stopWorker();
}

/** By how many milliseconds this computer makes the sentences too late. */
let behind = 0;

function receiveSound({ id, pcm, time }: FromChatterbox & { type: 'sound' }) {
  saveSetting(testKey, '');
  const finish = jobs.get(id);
  jobs.delete(id);
  finish?.(pcm?.map((sample) => sample * loudness) ?? null);
  if (!pcm) return;
  const { voice, look } = get();
  const playTime = ((pcm.length / chatterboxRate) * 1000) / (voice?.speed ?? look.speed);
  behind = Math.max(0, behind + time - playTime * 0.9);
  if (behind > 5000) giveUp('This computer is too slow for Chatterbox, so Sterling reads.');
}

/** Resolves with null if there is no sound, and then another voice has to read the sentence. */
export function makeChatterboxSound(text: string, signal: AbortSignal): Promise<Pcm | null> {
  return new Promise((resolve) => {
    lastId += 1;
    const id = lastId;
    jobs.set(id, resolve);
    signal.addEventListener('abort', () => {
      if (!jobs.delete(id)) return;
      send({ type: 'stop', id });
      resolve(null);
    });
    send({ type: 'say', id, text: textForChatterbox(text) });
  });
}
