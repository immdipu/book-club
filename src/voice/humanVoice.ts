// The voice that sounds human: Phonon 31M (Apache 2.0), a small model for English only. It runs on this device, so no
// text of the book is sent anywhere. vite.config.ts copies its code to public/phonon. The model itself is downloaded
// from Hugging Face once and stays in the browser cache.
import type { ModelSpec, PhononTTS } from 'phonon-tts';
import type { Speaker } from '../room/messages.ts';
import { hasCrashedOn, saveSetting } from '../settings.ts';
import { changeLook, get, set, showNotice } from '../state.ts';
import { chatterboxRate, makeChatterboxSound } from './chatterbox.ts';
import { keepFile, stuckTime, wait } from './keepFile.ts';
import { humanVoices } from './voices.ts';

export const voiceMegabytes = 70;

const voicesUrl =
  'https://huggingface.co/gradium/phonon-voices/resolve/6eb682034a8b7ddf8b0cc14664975b93f1bcb403/voices';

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

// See hasCrashedOn().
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
  if (hasCrashedOn(testKey)) changeLook({ voice: 'simple' });
  if ((await isModelKept()) && get().humanVoice === 'no') set({ humanVoice: 'kept' });
}

export function loadHumanVoice(): Promise<void> {
  if (get().humanVoice === 'ready') return Promise.resolve();
  loading ??= load().finally(() => (loading = null));
  return loading;
}

function showProgress(loaded: number, total: number | null) {
  // Only the model counts. The other files are small.
  if (!total || total < 10_000_000 || total === Infinity) return;
  const humanVoiceProgress = Math.floor((loaded / total) * 100);
  if (humanVoiceProgress !== get().humanVoiceProgress) set({ humanVoiceProgress });
}

const loadModule = (file: string) =>
  import(/* @vite-ignore */ new URL(`phonon/${file}`, document.baseURI).href);

async function downloadModel(): Promise<ModelSpec> {
  phonon ??= (await loadModule('index.js')) as Phonon;
  const { resolveHubModel } = (await loadModule('hub.js')) as Hub;
  const model = await Promise.race([
    resolveHubModel(phonon.DEFAULT_MODEL),
    wait(stuckTime).then(() => Promise.reject(new Error('There is no answer.'))),
  ]);
  const cache = await openCache().catch(() => null);
  if (cache) {
    const url = String(model.weights.q8);
    await keepFile(url, cache, { partsName: 'voice-parts', atOnce: 1, onProgress: showProgress });
  }
  return model;
}

async function load() {
  set({ humanVoice: 'loading', humanVoiceProgress: 0 });
  let model: ModelSpec;
  try {
    model = await downloadModel();
  } catch {
    set({ humanVoice: (await isModelKept()) ? 'kept' : 'no' });
    showNotice('The human voice could not be loaded. Check your internet and try again.');
    return;
  }

  saveSetting(testKey, '1');
  try {
    engine = await phonon!.PhononTTS.load({
      model,
      lang: 'en',
      voices: [],
      onProgress: ({ loaded, total }) => showProgress(loaded, total),
    });
    behind = 0;
    set({ humanVoice: 'ready' });
  } catch {
    set({ humanVoice: (await isModelKept()) ? 'kept' : 'no' });
    changeLook({ voice: 'simple' });
    showNotice('The human voice could not start, so the simple voice reads.');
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

/** By how many milliseconds this device makes the voice too late. */
let behind = 0;
let lastChunkAt = 0;
let soundsInWork = 0;

/** Phones that are too slow would be silent most of the time, so after a few seconds the simple voice takes over. */
function checkSpeed(samples: number, sampleRate: number) {
  const now = performance.now();
  const { voice, look } = get();
  const playTime = ((samples / sampleRate) * 1000) / Math.max(0.75, voice?.speed ?? look.speed);
  // A longer pause than this is a device that was asleep.
  const makeTime = Math.min(1000, now - lastChunkAt);
  lastChunkAt = now;
  behind = Math.max(0, behind + makeTime - playTime * 0.9);
  if (behind < 3000 || !('speechSynthesis' in window) || get().humanVoice !== 'ready') return;
  for (const { controller } of sounds) controller.abort();
  unloadHumanVoice();
  set({ humanVoice: 'slow' });
  showNotice('This device is too slow for the human voice.');
}

async function makeWav(text: string, speaker: Speaker, signal: AbortSignal): Promise<Blob> {
  const tts = engine!;
  const words = readRomanNumbers(text);
  if (speaker === 'chatterbox' && get().chatterbox === 'ready') {
    const pcm = await makeChatterboxSound(words, signal).catch(() => null);
    if (pcm) return phonon!.encodeWav(pcm, chatterboxRate);
  }
  if (!tts.voices.includes(speaker)) {
    await tts.addVoice(speaker, `${voicesUrl}/${humanVoices[speaker].file}.safetensors`);
  }
  if (!hasSpoken) saveSetting(testKey, '1');
  const stream = tts.stream(words, { voice: speaker, signal });
  const chunks: Float32Array[] = [];
  // Sentences are made one after the other, so the clock only starts when there was nothing to do.
  if (soundsInWork === 0) lastChunkAt = performance.now();
  soundsInWork += 1;
  try {
    for await (const chunk of stream) {
      chunks.push(chunk);
      checkSpeed(chunk.length, tts.sampleRate);
    }
  } finally {
    soundsInWork -= 1;
  }
  if (!hasSpoken) saveSetting(testKey, '');
  hasSpoken = true;
  if (signal.aborted || chunks.length === 0) throw new Error('There is no sound.');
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

/** The sound to play now. Sounds are made in reading order, so the ones before it are not needed any more. */
export function getSound(text: string, speaker: Speaker): Promise<Blob> {
  const existing = findSound(text, speaker);
  const position = existing ? sounds.indexOf(existing) : sounds.length;
  for (const sound of sounds.slice(0, position)) {
    if (!sound.isDone) sound.controller.abort();
  }
  const sound = existing ?? makeSound(text, speaker);
  sounds = [sound, ...sounds.slice(position + 1)];
  return sound.wav;
}

/** Makes a sound that is probably needed soon. */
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
