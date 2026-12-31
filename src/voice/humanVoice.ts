// The voice that sounds human. A small model (Phonon 31M, Apache 2.0) speaks on this device itself, so no word of a book
// is sent anywhere. It speaks only English. Its program is in public/phonon, see vite.config.ts. The model comes from
// Hugging Face once and stays in this browser.
import type { PhononTTS } from 'phonon-tts';
import type { Speaker } from '../room/messages.ts';
import { readSetting, saveSetting } from '../settings.ts';
import { changeLook, get, set, showNotice } from '../state.ts';

export const downloadSize = 70;

const voices =
  'https://huggingface.co/gradium/phonon-voices/resolve/6eb682034a8b7ddf8b0cc14664975b93f1bcb403/voices';
const files: Record<Speaker, string> = {
  woman: 'vjFyp2BcCyTlUmYb',
  man: 'JOW0vchyswkQUMDS',
  story: 'gSgG5Tor0GPEnqzC',
};

/** Phones with little memory would close the whole room. */
export const canUseHumanVoice = () =>
  'WebAssembly' in window &&
  'caches' in window &&
  ((navigator as { deviceMemory?: number }).deviceMemory ?? 4) >= 4;

type Kit = typeof import('phonon-tts');
let kit: Kit | null = null;
let engine: PhononTTS | null = null;
let loading: Promise<void> | null = null;

/** It stays set only when the browser gave up while loading the model or making its first words. */
const testKey = 'natural-voice-test';

/** Finds out whether the model is on this device from an earlier visit. */
export async function findHumanVoice() {
  if (!canUseHumanVoice()) return;
  if (readSetting(testKey) === '1') {
    saveSetting(testKey, '');
    changeLook({ voice: 'simple' });
  }
  const store = await caches.open('phonon-tts-v1').catch(() => null);
  const kept = (await store?.keys()) ?? [];
  if (kept.some(({ url }) => url.endsWith('model.q8.gguf')) && get().humanVoice === 'no')
    set({ humanVoice: 'kept' });
}

export function loadHumanVoice(): Promise<void> {
  if (get().humanVoice === 'ready') return Promise.resolve();
  loading ??= load().finally(() => (loading = null));
  return loading;
}

async function load() {
  set({ humanVoice: 'loading', humanVoiceProgress: 0 });
  try {
    kit ??= (await import(
      /* @vite-ignore */ new URL('phonon/index.js', document.baseURI).href
    )) as Kit;
    engine = await kit.PhononTTS.load({
      lang: 'en',
      voices: [],
      onProgress: ({ loaded, total }) => {
        // The model is nearly all of it. The other files are small.
        if (!total || total < 10_000_000) return;
        const humanVoiceProgress = Math.floor((loaded / total) * 100);
        if (humanVoiceProgress !== get().humanVoiceProgress) set({ humanVoiceProgress });
        if (loaded === total) saveSetting(testKey, '1');
      },
    });
    set({ humanVoice: 'ready' });
  } catch {
    set({ humanVoice: 'no' });
    showNotice('The human voice could not be loaded. Check your internet and try again.');
  }
  saveSetting(testKey, '');
}

/** Gives the memory back. */
export function unloadHumanVoice() {
  if (get().humanVoice !== 'ready') return;
  engine?.dispose();
  engine = null;
  sounds = [];
  set({ humanVoice: 'kept' });
}

// ---- Making the sound of a sentence ----

type Sound = {
  text: string;
  speaker: Speaker;
  stop: AbortController;
  isMade: boolean;
  wav: Promise<Blob>;
};
let sounds: Sound[] = [];
let hasSpoken = false;
/** How many sentences in a row took longer to make than to say. */
let slowCount = 0;

async function make(text: string, speaker: Speaker, signal: AbortSignal): Promise<Blob> {
  const tts = engine!;
  if (!hasSpoken) saveSetting(testKey, '1');
  if (!tts.voices.includes(speaker))
    await tts.addVoice(speaker, `${voices}/${files[speaker]}.safetensors`);
  const stream = tts.stream(toSpoken(text), { voice: speaker, signal });
  const pieces: Float32Array[] = [];
  for await (const piece of stream) pieces.push(piece);
  const { totalMs = 0, samples = 0 } = await stream.done;
  if (!hasSpoken) saveSetting(testKey, '');
  hasSpoken = true;
  if (signal.aborted || samples === 0) throw new Error('There is no sound.');
  slowCount = totalMs > (samples / tts.sampleRate) * 1000 ? slowCount + 1 : 0;
  if (slowCount === 2) {
    changeLook({ voice: 'simple' });
    showNotice('This device is too slow for the human voice.');
  }
  return kit!.encodeWav(kit!.concatPcm(pieces), tts.sampleRate);
}

function start(text: string, speaker: Speaker): Sound {
  const stop = new AbortController();
  const sound: Sound = {
    text,
    speaker,
    stop,
    isMade: false,
    wav: make(text, speaker, stop.signal),
  };
  sound.wav.then(
    () => (sound.isMade = true),
    () => (sounds = sounds.filter((one) => one !== sound)),
  );
  return sound;
}

const find = (text: string, speaker: Speaker) =>
  sounds.find((one) => one.text === text && one.speaker === speaker);

/** The sound of what is said now. Everything else that is still being made can wait. */
export function getSound(text: string, speaker: Speaker): Promise<Blob> {
  const known = find(text, speaker);
  for (const one of sounds) if (one !== known && !one.isMade) one.stop.abort();
  const sound = known ?? start(text, speaker);
  sounds = [sound];
  return sound.wav;
}

/** Makes the sound of what is probably said next. */
export function prepareSound(text: string, speaker: Speaker) {
  if (!find(text, speaker)) sounds.push(start(text, speaker));
}

const digits: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100 };
const isRoman = /^(?=[IVXLC])(XC|XL|L?X{0,3})(IX|IV|V?I{0,3})$/;

function readRoman(letters: string): string {
  const values = [...letters].map((letter) => digits[letter]);
  return String(
    values.reduce(
      (sum, value, at) => (value < (values[at + 1] ?? 0) ? sum - value : sum + value),
      0,
    ),
  );
}

/** "CHAPTER II." and "II. THE RED-HEADED LEAGUE" have numbers in them, and no letters to spell. */
export function toSpoken(text: string): string {
  const read = (all: string, before: string, letters: string) =>
    isRoman.test(letters) ? before + readRoman(letters) : all;
  return text
    .replace(
      /\b((?:CHAPTER|Chapter|PART|Part|BOOK|Book|VOLUME|Volume|ACT|Act|SCENE|Scene)\s+)([IVXLC]+)(?=[.,:;—)]|\s*$|\s+\p{Lu})/gu,
      read,
    )
    .replace(/^()([IVXLC]+)(?=\.\s+\p{Lu}{2})/u, read);
}
