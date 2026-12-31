// Chatterbox Turbo by Resemble AI (MIT). It works in a worker, so pages still turn smoothly while it makes a sentence.
// Three models take turns: `embed` turns numbers for text or sound into input for `model`, `model` answers with the next
// number for a sound, and `decoder` turns all the numbers of a sentence into the sound itself.
import { Tokenizer } from '@huggingface/tokenizers';
import * as ort from 'onnxruntime-web/webgpu';
import type { FromChatterbox, ToChatterbox } from './chatterbox.ts';

const layers = 24;
const startToken = 6561;
const stopToken = 6562;
const silentToken = 4299;
/** Usual sentences need less than half of this. Very rarely, one never ends. */
const maxTokens = (text: string) => 100 + text.length * 3;
const repetitionPenalty = 1.2;

type Tensors = Record<string, ort.Tensor>;

const worker = self as unknown as Worker;
const post = (message: FromChatterbox, transfer: Transferable[] = []) =>
  worker.postMessage(message, transfer);

const wholeNumbers = (numbers: Iterable<number>, dims: number[]) =>
  new ort.Tensor('int64', BigInt64Array.from(numbers, BigInt), dims);

const layerNames = Array.from({ length: layers }, (_, layer) => [
  `${layer}.key`,
  `${layer}.value`,
]).flat();

async function start({ cacheName, base, voiceUrl }: ToChatterbox & { type: 'start' }) {
  // Free4Talk's iframe has no SharedArrayBuffer, so there is only one thread.
  ort.env.wasm.numThreads = 1;
  ort.env.logLevel = 'error';
  const cache = await caches.open(cacheName);
  const read = async (file: string) => {
    const response = await cache.match(`${base}/${file}`);
    if (!response) throw new Error(`${file} is missing.`);
    return response;
  };
  const open = async (
    name: string,
    preferredOutputLocation: Record<string, 'gpu-buffer' | 'cpu'>,
  ) => {
    const path = `${name}.onnx_data`;
    const graph = await (await read(`onnx/${name}.onnx`)).bytes();
    const data = await (await read(`onnx/${path}`)).bytes();
    return ort.InferenceSession.create(graph, {
      executionProviders: ['webgpu'],
      externalData: [{ path, data }],
      preferredOutputLocation,
    });
  };

  const tokenizer = new Tokenizer(await (await read('tokenizer.json')).json(), {});
  const embed = await open('embed_tokens_q4f16', { inputs_embeds: 'gpu-buffer' });
  const memoryPlaces = layerNames.map((name) => [`present.${name}`, 'gpu-buffer' as const]);
  const model = await open('language_model_q4f16', {
    logits: 'cpu',
    ...Object.fromEntries(memoryPlaces),
  });
  const decoder = await open('conditional_decoder_q4', {});

  // The file of the voice: three sizes, then the voice as input for `model`, and three parts for `decoder`.
  const voice = new Float32Array(await (await fetch(voiceUrl)).arrayBuffer());
  const [length, promptLength, frames] = voice;
  let at = 3;
  const cut = (size: number) => voice.slice(at, (at += size));
  const voiceInput = cut(length * 1024);
  const promptTokens = cut(promptLength);
  const speakerEmbedding = cut(192);
  const speakerFeatures = cut(frames * 80);

  /** `memory` is what the model knows from the steps before. It stays on the graphics card. */
  const step = async (input: ort.Tensor, count: number, memory: Tensors | null, seen: number) => {
    const ones = new Array<number>(seen + count).fill(1);
    const positions = Array.from({ length: count }, (_, index) => seen + index);
    const feeds: Tensors = {
      inputs_embeds: input,
      attention_mask: wholeNumbers(ones, [1, seen + count]),
    };
    if (model.inputNames.includes('position_ids')) {
      feeds.position_ids = wholeNumbers(positions, [1, count]);
    }
    for (const name of layerNames) {
      feeds[`past_key_values.${name}`] =
        memory?.[`present.${name}`] ??
        new ort.Tensor('float16', new Uint16Array(0), [1, 16, 0, 64]);
    }
    const result = (await model.run(feeds)) as Tensors;
    if (input.location === 'gpu-buffer') input.dispose();
    return result;
  };
  const forget = (memory: Tensors) => {
    for (const name of layerNames) memory[`present.${name}`].dispose();
  };
  const embedTokens = async (tokens: number[]) => {
    const result = await embed.run({ input_ids: wholeNumbers(tokens, [1, tokens.length]) });
    return result.inputs_embeds;
  };

  // Every sentence starts with the voice, so that step is only done once.
  const voiceTensor = new ort.Tensor('float32', voiceInput, [1, length, 1024]);
  const voiceMemory = await step(voiceTensor, length, null, 0);

  return async (
    text: string,
    isStopped: () => boolean,
  ): Promise<Float32Array<ArrayBuffer> | null> => {
    const words = Array.from(tokenizer.encode(text).ids, Number);
    let seen = length + words.length;
    let memory = await step(await embedTokens(words), words.length, voiceMemory, length);
    const tokens: number[] = [];
    let token = likeliest(memory.logits, new Set([startToken]));
    while (token !== stopToken && tokens.length < maxTokens(text) && !isStopped()) {
      tokens.push(token);
      const next = await step(await embedTokens([token]), 1, memory, seen);
      seen += 1;
      forget(memory);
      memory = next;
      token = likeliest(memory.logits, new Set(tokens));
    }
    forget(memory);
    if (token !== stopToken) return null;

    const sounds = tokens.filter((token) => token < startToken);
    const speech = [...promptTokens, ...sounds, silentToken, silentToken, silentToken];
    const result = await decoder.run({
      speech_tokens: wholeNumbers(speech, [1, speech.length]),
      speaker_embeddings: new ort.Tensor('float32', speakerEmbedding, [1, 192]),
      speaker_features: new ort.Tensor('float32', speakerFeatures, [1, frames, 80]),
    });
    return result[decoder.outputNames[0]].data as Float32Array<ArrayBuffer>;
  };
}

/** Always the likeliest token, so the same sentence always sounds the same and no words are made up. */
function likeliest(logits: ort.Tensor, used: Set<number>): number {
  const scores = (logits.data as Float32Array).slice(-(stopToken + 1));
  for (const token of used) {
    scores[token] *= scores[token] < 0 ? repetitionPenalty : 1 / repetitionPenalty;
  }
  let best = 0;
  for (let token = 1; token < scores.length; token += 1) {
    if (scores[token] > scores[best]) best = token;
  }
  return best;
}

let makeSound: Awaited<ReturnType<typeof start>>;
/** Sentences are made one after the other. */
let queue = Promise.resolve();
const stopped = new Set<number>();

async function answer(id: number, text: string) {
  if (stopped.has(id)) return;
  const startedAt = performance.now();
  const pcm = await makeSound(text, () => stopped.has(id));
  const time = performance.now() - startedAt;
  post({ type: 'sound', id, pcm, time }, pcm ? [pcm.buffer] : []);
}

worker.onmessage = ({ data }: MessageEvent<ToChatterbox>) => {
  if (data.type === 'stop') {
    stopped.add(data.id);
    return;
  }
  const fail = (error: unknown) => post({ type: 'failed', reason: String(error) });
  if (data.type === 'start') {
    start(data).then((result) => {
      makeSound = result;
      post({ type: 'ready' });
    }, fail);
    return;
  }
  const { id, text } = data;
  queue = queue.then(() => answer(id, text)).catch(fail);
};
