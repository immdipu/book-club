import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';
import { Room } from './helpers.ts';

const modelSize = 20_000_000;

type Download = { parts: number[]; isStuck: boolean };
const downloads: Download[] = [];

/** Stands in for Hugging Face. Every room has a number, and asks for a model of its own. */
const modelServer = createServer((request, response) => {
  const allowAll = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': '*',
    'access-control-expose-headers': '*',
  };
  if (request.method === 'OPTIONS') return response.writeHead(204, allowAll).end();
  const download = downloads[Number(request.url!.split('/')[1])];
  const [from, to] = request.headers.range!.match(/\d+/g)!.map(Number);
  download.parts.push(from / 1_000_000);
  // A phone that lost its connection gets no answer at all.
  if (download.isStuck && from > 0) return;
  const size = Math.min(to + 1, modelSize) - from;
  const range = `bytes ${from}-${from + size - 1}/${modelSize}`;
  response.writeHead(206, { ...allowAll, 'content-range': range, 'content-length': size });
  response.end(Buffer.alloc(size));
});
before(() => new Promise<void>((resolve) => modelServer.listen(0, '127.0.0.1', resolve)));
after(() => {
  modelServer.closeAllConnections();
  modelServer.close();
});

/**
 * Stands in for the human voice. `window.slowness` is how long a second of sound takes to make, in seconds. The sound
 * is made in pieces of 80 ms, like the real one.
 */
const fakeEngine = `
  export const DEFAULT_MODEL = 'test';
  const rate = 8000;
  let queue = Promise.resolve();
  export class PhononTTS {
    static load = async () => new PhononTTS();
    sampleRate = rate;
    voices = [];
    async addVoice(name) { this.voices.push(name); }
    dispose() {}
    async *stream(text, { signal }) {
      const before = queue;
      let finish;
      queue = new Promise((resolve) => (finish = resolve));
      await before;
      try {
        const start = performance.now();
        const count = Math.round(text.length * 0.07 / 0.08);
        for (let made = 1; made <= count && !signal.aborted; made += 1) {
          const readyAt = start + made * 80 * (window.slowness ?? 0.2);
          const time = readyAt - performance.now();
          if (time > 0) await new Promise((resolve) => setTimeout(resolve, time));
          yield new Float32Array(rate * 0.08);
        }
      } finally { finish(); }
    }
  }
  export const concatPcm = (chunks) => new Float32Array(chunks.length * rate * 0.08);
  export function encodeWav(pcm) {
    const view = new DataView(new ArrayBuffer(44 + pcm.length * 2));
    const write = (at, text) => [...text].forEach((letter, i) => view.setUint8(at + i, letter.charCodeAt(0)));
    write(0, 'RIFF'); view.setUint32(4, 36 + pcm.length * 2, true); write(8, 'WAVEfmt ');
    view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
    view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true);
    view.setUint16(32, 2, true); view.setUint16(34, 16, true);
    write(36, 'data'); view.setUint32(40, pcm.length * 2, true);
    return new Blob([view], { type: 'audio/wav' });
  }
`;

/** Writes down which voice speaks, and when. With `window.isSlowSoon` the device gets slow after its first sentence. */
const listenIn = () => {
  const heard: { voice: string; at: number }[] = ((window as any).heard = []);
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    if (this.src.startsWith('blob:')) {
      heard.push({ voice: 'human', at: performance.now() });
      if ((window as any).isSlowSoon) (window as any).slowness = 2.5;
    }
    return play.call(this);
  };
  if (!('speechSynthesis' in window)) return;
  speechSynthesis.speak = (speech) => {
    heard.push({ voice: speech.text.trim() ? 'simple' : 'blank', at: performance.now() });
    speech.onstart?.({} as SpeechSynthesisEvent);
    setTimeout(() => speech.onend?.({} as SpeechSynthesisEvent), speech.text.length * 60);
  };
  speechSynthesis.cancel = () => {};
};

async function openRoom(people: string, script: () => void = listenIn) {
  const room = await Room.open(people, '', undefined, script);
  const download: Download = { parts: [], isStuck: false };
  const { port } = modelServer.address() as AddressInfo;
  const model = `http://127.0.0.1:${port}/${downloads.push(download) - 1}/model.q8.gguf`;
  const javascript = (body: string) => ({ contentType: 'text/javascript', body });
  await room.page.route('**/phonon/index.js', (route) => route.fulfill(javascript(fakeEngine)));
  await room.page.route('**/phonon/hub.js', (route) =>
    route.fulfill(
      javascript(`export const resolveHubModel = async () => ({ weights: { q8: '${model}' } });`),
    ),
  );
  await room.openFreeBook('ana', 'The Happy Prince');
  await room.press('ana', 'ArrowRight');
  const heard = (id: string) =>
    room.of(id).evaluate(() => (window as any).heard as { voice: string; at: number }[]);
  const waitForVoice = (id: string, voice: string) =>
    room
      .of(id)
      .waitForFunction((voice) => (window as any).heard.some((h: any) => h.voice === voice), voice);
  return { room, download, heard, waitForVoice };
}

const button = (room: Room, id: string, name: string | RegExp) =>
  room.of(id).getByRole('button', { name });

describe('listening on phones', { concurrency: 4 }, () => {
  it('plays a sample of a voice, and reads to everyone in the voice from the list', async () => {
    const { room, waitForVoice } = await openRoom('ana,minh');
    await room.waitForPage('minh', 2);
    await room.page.evaluate(() =>
      addEventListener('message', ({ data }) => {
        if (data?.data?.voice) (window as any).speaker = data.data.voice.speaker;
      }),
    );
    await button(room, 'ana', 'Text size and colours').click();
    await room.settle('ana');
    await button(room, 'ana', 'More voices').click();
    await button(room, 'ana', 'Hear Brooklyn').click();
    await button(room, 'ana', 'Stop Brooklyn').click();
    await button(room, 'ana', 'Hear Brooklyn').click();
    // The arrow leads back to the settings in the same sheet, and the sample ends.
    await button(room, 'ana', 'Voices, back to the settings').click();
    await button(room, 'ana', 'Hear Brooklyn').waitFor({ state: 'hidden' });
    await button(room, 'ana', 'More voices').click();
    await button(room, 'ana', 'Hear Brooklyn').waitFor();
    await button(room, 'ana', /^Brooklyn/).click();
    await room
      .of('ana')
      .locator('.voice-name[aria-pressed=true]', { hasText: 'Brooklyn' })
      .waitFor();
    await room.press('ana', 'Escape');
    await button(room, 'ana', 'Listen together').click();
    await waitForVoice('ana', 'human');
    assert.equal(await room.page.evaluate(() => (window as any).speaker), 'brooklyn');
    await room.finish();
  });

  it('gets Chatterbox on a strong computer, and reads with another voice where it cannot run', async () => {
    const { room, waitForVoice } = await openRoom('ana,minh', () => {
      const features = new Set(window.name === 'ana' ? ['shader-f16'] : []);
      const gpu = { requestAdapter: async () => ({ features }) };
      Object.defineProperty(Navigator.prototype, 'gpu', { get: () => gpu });
      const heard: { voice: string }[] = ((window as any).heard = []);
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () {
        const isSentence = this.src.startsWith('blob:');
        // The sentences of the fake Chatterbox last exactly half a second.
        this.onloadedmetadata = () => {
          if (isSentence) heard.push({ voice: this.duration === 0.5 ? 'Chatterbox' : 'human' });
        };
        return play.call(this);
      };
    });
    await room.page.route('https://huggingface.co/ResembleAI/**', (route) =>
      route.fulfill({ headers: { 'access-control-allow-origin': '*' }, body: 'x' }),
    );
    const fakeWorker = `onmessage = ({ data: { type, id } }) => {
      if (type === 'start') postMessage({ type: 'ready' });
      if (type === 'say') postMessage({ type: 'sound', id, pcm: new Float32Array(4000), time: 1 });
    };`;
    await room.page.route(/chatterbox\.worker/, (route) =>
      route.fulfill({ contentType: 'text/javascript', body: fakeWorker }),
    );
    await room.waitForPage('minh', 2);
    for (const id of ['minh', 'ana']) {
      await button(room, id, 'Text size and colours').click();
      await button(room, id, 'More voices').click();
      await button(room, id, /^Everly/).waitFor();
    }
    assert.equal(await button(room, 'minh', /^Chatterbox/).count(), 0);
    await room.press('minh', 'Escape');
    await room.settle('ana');
    await button(room, 'ana', /^Chatterbox/).click();
    await room.of('ana').getByText('Chatterbox is ready').waitFor();
    await room.press('ana', 'Escape');
    await button(room, 'ana', 'Listen together').click();
    await waitForVoice('ana', 'Chatterbox');
    await button(room, 'minh', /Get the voice/).click();
    await waitForVoice('minh', 'human');
    await room.finish();
  });

  it('uses the simple voice within seconds on a phone that is too slow, and only there', async () => {
    const { room, heard, waitForVoice } = await openRoom('ana,minh');
    await room.waitForPage('minh', 2);
    await room.of('ana').evaluate(() => ((window as any).slowness = 2.5));
    await button(room, 'ana', 'Listen together').click();
    await button(room, 'ana', 'Get the human voice').click();
    await room.of('ana').getByText('This device is too slow').waitFor();
    // Not from here once the voice speaks: until that arrives, the next sentences could be finished already.
    await room.of('minh').evaluate(() => ((window as any).isSlowSoon = true));
    await button(room, 'minh', /Get the voice/).click();
    await waitForVoice('ana', 'simple');
    assert.equal((await heard('ana')).at(-1)!.voice, 'simple');

    // The other one starts with the human voice, gets slow too, and hears the simple one soon.
    await waitForVoice('minh', 'simple');
    const [first, ...next] = await heard('minh');
    assert.equal(first.voice, 'human');
    const time = next.find(({ voice }) => voice === 'simple')!.at - first.at;
    assert.ok(time < 15_000, `It took ${Math.round(time)} ms.`);
    await room.finish();
  });

  it('goes on with an interrupted download where it stopped', async () => {
    const { room, download, waitForVoice } = await openRoom('ana');
    download.isStuck = true;
    await button(room, 'ana', 'Listen together').click();
    await button(room, 'ana', 'Get the human voice').click();
    await room.of('ana').getByText('28 of 70 MB').waitFor();
    // The first part is kept, and the second one is on its way.
    while (download.parts.length < 2) await room.page.waitForTimeout(50);
    // Free4Talk starts the app again when someone looks at a camera.
    await room.leave('ana');
    await room.join('ana', 'OWNER');
    download.isStuck = false;
    await room.openFreeBook('ana', 'The Happy Prince');
    await button(room, 'ana', 'Listen together').click();
    await button(room, 'ana', 'Get the human voice').click();
    await waitForVoice('ana', 'human');
    assert.deepEqual(download.parts, [0, 8, 8, 16]);
    await room.finish();
  });

  it('reads in a browser that has no voice of its own', async () => {
    const { room, waitForVoice, heard } = await openRoom('ana,minh', () => {
      delete (window as any).speechSynthesis;
      delete (Window.prototype as any).speechSynthesis;
      (window as any).heard = [];
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () {
        if (this.src.startsWith('blob:')) (window as any).heard.push({ voice: 'human' });
        return play.call(this);
      };
    });
    assert.equal(await room.of('ana').evaluate(() => 'speechSynthesis' in window), false);
    const table = await room.watchTable();
    await room.press('ana', 'ArrowRight');
    await room.waitForPage('minh', 3);
    // The owner sends the table to whoever joins.
    await room.join('leo');
    await room.page.waitForFunction(() => (window as any).table);
    // A sentence that nobody can say here must not block the ones after it.
    const voice = { page: 2, from: 0, to: 2, speed: 1 };
    await room.press('minh', 'Shift');
    await room.sendAs('ana', 'minh', { type: 'voice', book: (await table()).book.id, voice });
    await room.of('minh').getByText('This browser has no voice of its own').waitFor();

    await button(room, 'ana', 'Listen together').click();
    assert.equal(await button(room, 'ana', 'Use the simple voice').count(), 0);
    await button(room, 'ana', 'Get the human voice').click();
    await waitForVoice('ana', 'human');
    await button(room, 'minh', /Get the voice/).click();
    await waitForVoice('minh', 'human');
    assert.ok((await heard('minh')).length > 0);
    await room.finish();
  });

  it('does not touch the voice of an iPhone before it is needed', async () => {
    const { room, heard, waitForVoice } = await openRoom('ana,minh', () => {
      Object.defineProperty(Navigator.prototype, 'platform', { get: () => 'iPhone' });
      Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { get: () => 5 });
      const heard: { voice: string }[] = ((window as any).heard = []);
      speechSynthesis.cancel = () => {};
      speechSynthesis.speak = (speech) => {
        heard.push({ voice: speech.text.trim() ? 'simple' : 'blank' });
        speech.onstart?.({} as SpeechSynthesisEvent);
        setTimeout(() => speech.onend?.({} as SpeechSynthesisEvent), speech.text.length * 60);
      };
    });
    await room.waitForPage('minh', 2);
    // Speaking can switch off the microphone, so tapping around the app stays silent.
    await room.press('minh', 'Shift');
    assert.deepEqual([...(await heard('ana')), ...(await heard('minh'))], []);

    await button(room, 'ana', 'Listen together').click();
    await button(room, 'ana', 'Use the simple voice').click();
    await waitForVoice('ana', 'simple');
    assert.equal((await heard('ana'))[0].voice, 'blank');
    assert.deepEqual(await heard('minh'), []);
    await button(room, 'minh', 'Tap to hear the book').click();
    await waitForVoice('minh', 'simple');
    assert.equal((await heard('minh'))[0].voice, 'blank');
    await room.finish();
  });
});
