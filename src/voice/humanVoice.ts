// The voice that sounds human: Phonon 31M (Apache 2.0), a small model for English only. It runs on this device, so no
// text of the book is sent anywhere. vite.config.ts copies its code to public/phonon. The model itself is downloaded
// from Hugging Face once and stays in the browser cache.
import type { ModelSpec, PhononTTS } from 'phonon-tts';
import type { Speaker } from '../room/messages.ts';
import { readSetting, saveSetting } from '../settings.ts';
import { changeLook, get, set, showNotice } from '../state.ts';

export const voiceMegabytes = 70;

const voicesUrl =
  'https://huggingface.co/gradium/phonon-voices/resolve/6eb682034a8b7ddf8b0cc14664975b93f1bcb403/voices';
const voiceFiles: Record<Speaker, string> = {
  woman: 'vjFyp2BcCyTlUmYb',
  man: 'JOW0vchyswkQUMDS',
  story: 'gSgG5Tor0GPEnqzC',
};

/** With too little memory the browser would close the whole room, not only this app. */
export const canUseHumanVoice = () =>
  'WebAssembly' in window &&
  'caches' in window &&
  ((navigator as { deviceMemory?: number }).deviceMemory ?? 4) >= 4;

type Phonon = typeof import('phonon-tts');
type Hub = { resolveHubModel: (model: string) => Promise<ModelSpec> };
let phonon: Phonon | null = null;
let engine: PhononTTS | null = null;
let loading: Promise<void> | null = null;

// Set to '1' while the model starts and makes its first sentence. If it is still set on the next visit, the browser
// crashed on it.
const testKey = 'natural-voice-test';

// phonon-tts looks for its files here.
const openCache = () => caches.open('phonon-tts-v1');

async function isModelKept(): Promise<boolean> {
  const cache = await openCache().catch(() => null);
  const requests = (await cache?.keys()) ?? [];
  return requests.some(({ url }) => url.endsWith('model.q8.gguf'));
}

/** Checks whether the model is still in the cache from an earlier visit. */
export async function findHumanVoice() {
  if (!canUseHumanVoice()) return;
  if (readSetting(testKey) === '1') {
    saveSetting(testKey, '');
    changeLook({ voice: 'simple' });
  }
  // Closing the app during the first sentence is not a crash. After a crash this event never comes.
  window.addEventListener('pagehide', () => saveSetting(testKey, ''));
  if ((await isModelKept()) && get().humanVoice === 'no') set({ humanVoice: 'kept' });
}

export function loadHumanVoice(): Promise<void> {
  if (get().humanVoice === 'ready') return Promise.resolve();
  loading ??= load().finally(() => (loading = null));
  return loading;
}

function showProgress(loaded: number, total: number | null) {
  // Only the model counts. The other files are small.
  if (!total || total < 10_000_000) return;
  const humanVoiceProgress = Math.floor((loaded / total) * 100);
  if (humanVoiceProgress !== get().humanVoiceProgress) set({ humanVoiceProgress });
}

/**
 * Downloads the model straight into the cache. phonon-tts would keep it only after a good start, so an app that is
 * closed too early, or a start that fails, would mean downloading all of it again.
 */
async function keepModel(url: string) {
  const cache = await openCache();
  if (await cache.match(url)) return;
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error('The model could not be downloaded.');
  const total = Number(response.headers.get('content-length'));
  let loaded = 0;
  const countBytes = new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
    transform(chunk, controller) {
      loaded += chunk.length;
      showProgress(loaded, total);
      controller.enqueue(chunk);
    },
  });
  await cache.put(url, new Response(response.body.pipeThrough(countBytes)));
}

const loadModule = (file: string) =>
  import(/* @vite-ignore */ new URL(`phonon/${file}`, document.baseURI).href);

async function load() {
  set({ humanVoice: 'loading', humanVoiceProgress: 0 });
  try {
    phonon ??= (await loadModule('index.js')) as Phonon;
    const { resolveHubModel } = (await loadModule('hub.js')) as Hub;
    const model = await resolveHubModel(phonon.DEFAULT_MODEL);
    // A browser that keeps nothing can still use the voice until the app closes.
    await keepModel(String(model.weights.q8)).catch(() => {});
    saveSetting(testKey, '1');
    engine = await phonon.PhononTTS.load({
      model,
      lang: 'en',
      voices: [],
      onProgress: ({ loaded, total }) => showProgress(loaded, total),
    });
    set({ humanVoice: 'ready' });
  } catch {
    if (await isModelKept()) {
      set({ humanVoice: 'kept' });
      changeLook({ voice: 'simple' });
      showNotice('The human voice could not start, so the simple voice reads.');
    } else {
      set({ humanVoice: 'no' });
      showNotice('The human voice could not be loaded. Check your internet and try again.');
    }
  }
  saveSetting(testKey, '');
}

/** Frees the memory. The model stays in the cache. */
export function unloadHumanVoice() {
  if (get().humanVoice !== 'ready') return;
  engine?.dispose();
  engine = null;
  sounds = [];
  set({ humanVoice: 'kept' });
}

type Sound = {
  text: string;
  speaker: Speaker;
  controller: AbortController;
  isDone: boolean;
  wav: Promise<Blob>;
};

let sounds: Sound[] = [];
let hasSpoken = false;
/** Sentences in a row that took longer to make than to play. */
let slowCount = 0;

async function makeWav(text: string, speaker: Speaker, signal: AbortSignal): Promise<Blob> {
  const tts = engine!;
  if (!tts.voices.includes(speaker)) {
    await tts.addVoice(speaker, `${voicesUrl}/${voiceFiles[speaker]}.safetensors`);
  }
  if (!hasSpoken) saveSetting(testKey, '1');
  const stream = tts.stream(readRomanNumbers(text), { voice: speaker, signal });
  const chunks: Float32Array[] = [];
  for await (const chunk of stream) chunks.push(chunk);
  const { totalMs = 0, samples = 0 } = await stream.done;
  if (!hasSpoken) saveSetting(testKey, '');
  hasSpoken = true;
  if (signal.aborted || samples === 0) throw new Error('There is no sound.');

  const playTime = (samples / tts.sampleRate) * 1000;
  slowCount = totalMs > playTime ? slowCount + 1 : 0;
  if (slowCount === 2) {
    changeLook({ voice: 'simple' });
    showNotice('This device is too slow for the human voice.');
  }
  return phonon!.encodeWav(phonon!.concatPcm(chunks), tts.sampleRate);
}

function makeSound(text: string, speaker: Speaker): Sound {
  const controller = new AbortController();
  const sound: Sound = {
    text,
    speaker,
    controller,
    isDone: false,
    wav: makeWav(text, speaker, controller.signal),
  };
  sound.wav.then(
    () => {
      sound.isDone = true;
    },
    () => {
      sounds = sounds.filter((other) => other !== sound);
    },
  );
  return sound;
}

const findSound = (text: string, speaker: Speaker) =>
  sounds.find((sound) => sound.text === text && sound.speaker === speaker);

/** The sound to play now. Cancels all others that are still being made. */
export function getSound(text: string, speaker: Speaker): Promise<Blob> {
  const existing = findSound(text, speaker);
  for (const sound of sounds) {
    if (sound !== existing && !sound.isDone) sound.controller.abort();
  }
  const sound = existing ?? makeSound(text, speaker);
  sounds = [sound];
  return sound.wav;
}

/** Makes the sound that is probably needed next. */
export function prepareSound(text: string, speaker: Speaker) {
  if (!findSound(text, speaker)) sounds.push(makeSound(text, speaker));
}

const romanDigits: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100 };
const romanNumber = /^(?=[IVXLC])(XC|XL|L?X{0,3})(IX|IV|V?I{0,3})$/;

function readRoman(letters: string): number {
  const values = [...letters].map((letter) => romanDigits[letter]);
  let sum = 0;
  for (const [index, value] of values.entries()) {
    const next = values[index + 1] ?? 0;
    sum += value < next ? -value : value;
  }
  return sum;
}

/** Turns the Roman numbers of headings, like "CHAPTER II." and "II. THE RED-HEADED LEAGUE", into digits. */
export function readRomanNumbers(text: string): string {
  const toDigits = (match: string, before: string, letters: string) =>
    romanNumber.test(letters) ? `${before}${readRoman(letters)}` : match;
  return text
    .replace(
      /\b((?:CHAPTER|Chapter|PART|Part|BOOK|Book|VOLUME|Volume|ACT|Act|SCENE|Scene)\s+)([IVXLC]+)(?=[.,:;—)]|\s*$|\s+\p{Lu})/gu,
      toDigits,
    )
    .replace(/^()([IVXLC]+)(?=\.\s+\p{Lu}{2})/u, toDigits);
}
