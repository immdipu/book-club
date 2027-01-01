// Several people in one pretend Free4Talk room (dev/room.html), each in a frame locked like on the real site.
// Needs Google Chrome. All scenes: npm run test:room, or npm run test:built for the built app.
// Some scenes: node --test --test-name-pattern="word quiz" tests/room/listening.test.ts
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { after, before } from 'node:test';
import { gzipSync } from 'node:zlib';
import {
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  chromium,
  type Frame,
  type Page,
} from 'playwright-core';
import { createServer, type Plugin, preview, type PreviewServer, type ViteDevServer } from 'vite';

export const isBuilt = Boolean(process.env.BUILT);
export const pdfs = join(import.meta.dirname, '../pdfs');
/** The page picture of the page in view, once it is drawn. */
export const picture = '.panel:not([inert]) .picture:not(.hidden) :is(img, canvas)';

let server: ViteDevServer;
let builtServer: PreviewServer | undefined;
let browser: Browser;
let roomAddress: string;
let builtApp: string | undefined;

// Every test file runs in its own process. Port 0 gives each one a free port.
const anyPort = { port: 0, strictPort: true, host: true };
const portOf = ({ httpServer }: ViteDevServer | PreviewServer) =>
  (httpServer!.address() as AddressInfo).port;

/** GitHub Pages packs files on their way, also those that only get larger by it, and tells the packed size. */
const packLikeGitHub: Plugin = {
  name: 'pack-like-github',
  configurePreviewServer({ config, middlewares }) {
    middlewares.use((request, response, next) => {
      const path = request.url!.split('?')[0];
      if (!/^\/find\/.*\.(z|json|txt)$/.test(path)) return next();
      const packed = gzipSync(readFileSync(join(config.root, config.build.outDir, path)));
      response.writeHead(200, { 'content-encoding': 'gzip', 'content-length': packed.length });
      response.end(packed);
    });
  },
};

before(async () => {
  server = await createServer({ server: anyPort, logLevel: 'error' });
  await server.listen();
  roomAddress = `http://localhost:${portOf(server)}/room`;
  if (isBuilt) {
    builtServer = await preview({ preview: anyPort, logLevel: 'error', plugins: [packLikeGitHub] });
    builtApp = `http://127.0.0.1:${portOf(builtServer)}`;
  }
  browser = await chromium.launch({
    channel: 'chrome',
    // No scene may reach Free4Talk, Wiktionary or any other site.
    args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'],
  });
});

after(async () => {
  for (const room of unfinished) await room.printState();
  await browser?.close();
  await server?.close();
  await builtServer?.close();
});

/** Rooms whose scene failed. Their state is printed at the end, to explain failures that are rare. */
const unfinished = new Set<Room>();

/** People in the same context share a browser: what one room keeps is there in the next one. */
export function newContext(options?: BrowserContextOptions) {
  return browser.newContext(options);
}

/** All frames share one browser, but every person needs storage of their own. */
function separateStorage() {
  const open = CacheStorage.prototype.open;
  CacheStorage.prototype.open = function (name) {
    // The workers of the voices do not see this change, so the voices keep their real names.
    const isForWorker = name.startsWith('phonon') || name.startsWith('chatterbox');
    return open.call(this, isForWorker ? name : `${name}-${window.name}`);
  };
}

/** Remembers the last taps, for printState(). */
function rememberTaps() {
  const taps: string[] = ((window as any).taps = []);
  const remember = ({ type, target }: Event) => {
    const element = target as Element;
    const name = element.closest('button')?.ariaLabel ?? element.className;
    taps.push(`${Math.round(performance.now())} ${type} ${name}`);
    taps.splice(0, taps.length - 12);
  };
  for (const type of ['pointerdown', 'pointerup', 'click']) addEventListener(type, remember, true);
}

type SentMessage = { from: string; to: string; type: string; size: number };

export class Room {
  page: Page;
  errors: string[] = [];

  constructor(page: Page) {
    this.page = page;
  }

  /** `people` are names with commas between them. The first one is the owner of the room. */
  static async open(people: string, options = '', context?: BrowserContext, script?: () => void) {
    const page = await (context ?? browser).newPage();
    await page.addInitScript(separateStorage);
    await page.addInitScript(rememberTaps);
    if (script) await page.addInitScript(script);
    // Chrome stops frames that are out of view. Three people fit in a row, also beside the scrollbar that Linux shows,
    // and the fourth one sits in a second row.
    await page.setViewportSize({ width: 1800, height: people.split(',').length > 3 ? 1560 : 800 });
    // Long, because a busy computer can hold up a click for many seconds.
    page.setDefaultTimeout(20000);
    const room = new Room(page);
    unfinished.add(room);
    page.on('pageerror', (error) => room.errors.push(error.message));
    const app = builtApp ? `&app=${builtApp}` : '';
    await page.goto(`${roomAddress}?people=${people}${options}${app}`);
    for (const id of people.split(',').filter(Boolean)) {
      await room.of(id).getByRole('heading', { level: 1 }).waitFor();
    }
    return room;
  }

  /** Ends a scene, and fails when any page had an error. */
  async finish() {
    assert.deepEqual(this.errors, []);
    unfinished.delete(this);
    await this.page.close();
  }

  /** The app on this person's screen. */
  of(id: string): Frame {
    const frame = this.page.frame({ name: id });
    assert.ok(frame, `${id} is not in the room`);
    return frame;
  }

  /** The page of the book that this person is looking at. */
  paper(id: string) {
    return this.of(id).locator('.panel:not([inert]) .paper');
  }

  async join(id: string, role?: 'OWNER') {
    await this.page.evaluate(
      ([id, role]) => (window as any).room.join(id, 'phone', role),
      [id, role],
    );
    await this.page.waitForFunction((id) => (window as any).room.people.get(id)?.ready, id);
  }

  leave(id: string) {
    return this.page.evaluate((id) => (window as any).room.leave(id), id);
  }

  /** Makes the app small, or brings it back. */
  toggleMinimized(id: string) {
    return this.page.evaluate((id) => (window as any).room.minimize(id), id);
  }

  resizeFrame(id: string, size: { width?: number; height?: number }) {
    return this.page.locator(`iframe[name="${id}"]`).evaluate((frame, { width, height }) => {
      if (width) frame.style.width = `${width}px`;
      if (height) frame.style.height = `${height}px`;
    }, size);
  }

  async openFile(id: string, file: string) {
    await this.of(id).locator('input[type=file]').setInputFiles(join(pdfs, file));
  }

  async openFreeBook(id: string, title: string) {
    await this.of(id).getByRole('button', { name: title }).first().click();
    await this.of(id).locator('.rail').waitFor();
  }

  /** Drops a PDF on the app, the way people drag one from their desktop. */
  async dropFile(id: string, file: string) {
    const content = readFileSync(join(pdfs, file)).toString('base64');
    await this.of(id).evaluate(
      ({ content, file }) => {
        const bytes = Uint8Array.from(atob(content), (char) => char.charCodeAt(0));
        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(new File([bytes], file, { type: 'application/pdf' }));
        window.dispatchEvent(
          new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }),
        );
      },
      { content, file },
    );
  }

  /** Opens a PDF in place of the one that is open. */
  async replaceBook(id: string, file: string) {
    const oldTitle = await this.title(id);
    await this.dropFile(id, file);
    await this.of(id).locator('.top-bar h1', { hasNotText: oldTitle }).waitFor();
  }

  slowDownBooks(time: number) {
    return this.page.route('**/books/*.pdf', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, time));
      await route.continue().catch(() => {});
    });
  }

  async title(id: string) {
    return (await this.of(id).locator('.top-bar h1').textContent()) ?? '';
  }

  waitForTitle(id: string, title: string) {
    return this.of(id).locator('.top-bar h1', { hasText: title }).waitFor();
  }

  /** Waits until this person sees the page (counted from 1), and nothing of the next one. */
  async waitForPage(id: string, page: number) {
    await this.of(id).waitForFunction((page) => {
      const count = document.querySelector('.rail-count')?.textContent ?? '';
      const strip = document.querySelector('.strip');
      if (!strip) return false;
      const distance = Math.abs(strip.scrollLeft - (page - 1) * strip.clientWidth);
      return count.startsWith(`${page} `) && distance < 1;
    }, page);
  }

  /** Waits until nothing moves on the screen, as a person does before the next tap. */
  async settle(id: string) {
    // Longer than a double tap, or the next tap would count as the second half of one.
    await this.page.waitForTimeout(550);
    await this.of(id).waitForFunction(() => {
      const isMoving = (animation: Animation) =>
        animation.playState === 'running' && animation.effect?.getTiming().iterations !== Infinity;
      return !document.getAnimations().some(isMoving);
    });
  }

  async press(id: string, key: string, times = 1) {
    await this.of(id).evaluate(() => window.focus());
    for (let count = 0; count < times; count += 1) await this.of(id).locator('body').press(key);
  }

  /** Sends the time with each tap. A busy computer would pull them too far apart for a double tap. */
  async doubleTap(id: string, name: string, pause = 180) {
    const box = (await this.of(id).getByRole('button', { name }).first().boundingBox())!;
    const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const input = await this.page.context().newCDPSession(this.page);
    const start = Date.now();
    for (const wait of [0, pause]) {
      await this.page.waitForTimeout(wait);
      for (const type of ['mousePressed', 'mouseReleased'] as const) {
        const timestamp = (start + wait) / 1000;
        await input.send('Input.dispatchMouseEvent', {
          type,
          ...point,
          button: 'left',
          clickCount: 1,
          timestamp,
        });
      }
    }
    await this.page.waitForTimeout(300);
  }

  /** Drags the mouse over the page. Points are fractions of its width and height. */
  async drag(id: string, from: [number, number], to: [number, number]) {
    await this.settle(id);
    const box = (await this.paper(id).boundingBox())!;
    const toPixels = ([x, y]: [number, number]) =>
      [box.x + box.width * x, box.y + box.height * y] as const;
    await this.page.mouse.move(...toPixels(from));
    await this.page.mouse.down();
    await this.page.mouse.move(...toPixels(to), { steps: 8 });
    await this.page.mouse.up();
  }

  async openPeople(id: string) {
    await this.of(id).getByRole('button', { name: 'People reading' }).click();
    await this.settle(id);
  }

  /** The owner gives control to the person in this row of the list, counted from 0. */
  async giveControl(owner: string, row: number) {
    await this.openPeople(owner);
    await this.of(owner).getByRole('button', { name: 'Control', exact: true }).nth(row).click();
    await this.press(owner, 'Escape');
    await this.of(owner).locator('.sheet').waitFor({ state: 'detached' });
  }

  async openHighlights(id: string) {
    await this.of(id).getByRole('button', { name: 'Contents' }).click();
    await this.settle(id);
    await this.of(id).locator('.choice').getByRole('button', { name: 'Highlights' }).click();
  }

  /** Every message that went through the room so far. */
  sentMessages(): Promise<SentMessage[]> {
    return this.page.evaluate(() => (window as any).log);
  }

  /** Sends a message past the app, as anybody can from the console of their own browser. */
  async sendAs(id: string, to: string, data: unknown) {
    await this.of(id).evaluate(
      ([to, data]) => window.parent.postMessage({ cmd: 'MESSAGE', protocol: 'TCP', to, data }, '*'),
      [to, data],
    );
  }

  /** Gives a function that reads the last table sent by anyone's app. */
  async watchTable() {
    await this.page.evaluate(() =>
      addEventListener('message', ({ data }) => {
        if (data?.data?.type === 'table') (window as any).table = data.data.table;
      }),
    );
    return () => this.page.evaluate(() => (window as any).table);
  }

  async printState() {
    for (const frame of this.page.frames().filter((frame) => frame.name())) {
      const state = await frame
        .evaluate(async () => {
          const store = '/src/state.ts';
          const { me, people, table, others, following, page, sheet, wantsControl, ...rest } = (
            await import(store)
          ).get();
          const { marks, held, fingers, notice, voice, humanVoice } = rest;
          const strip = document.querySelector('.strip');
          const place = strip ? strip.scrollLeft / strip.clientWidth : null;
          const room = { me, people, table, others, following, page, place, sheet, wantsControl };
          const { taps } = window as any;
          return { ...room, marks, held, fingers, notice, voice, humanVoice, taps };
        })
        .catch(String);
      console.log(`Unfinished room, ${frame.name()}:`, JSON.stringify(state));
    }
    console.log('Page errors:', this.errors);
  }
}
