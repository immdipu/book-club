// Several people in one pretend Free4Talk room, each in a frame locked the way the real site does it.
// Needs Google Chrome. Run with: npm run test:room, or npm run test:built for the files that get published.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import {
  chromium,
  type Browser,
  type BrowserContext,
  type Frame,
  type Page,
} from 'playwright-core';
import { createServer, preview, type PreviewServer, type ViteDevServer } from 'vite';

// Two ports, so the source and the built app can be tested at the same time. PORT is for another copy of the project.
const port = Number(process.env.PORT ?? (process.env.BUILT ? 5196 : 5197));
const pdfs = join(import.meta.dirname, '../pdfs');
// The built app is served as plain files from a folder inside the site, like on GitHub Pages.
const builtPort = port + 2;
const builtApp = process.env.BUILT ? `http://127.0.0.1:${builtPort}` : null;
let builtServer: PreviewServer | undefined;
let server: ViteDevServer;
let browser: Browser;

before(async () => {
  server = await createServer({
    server: { port, strictPort: true, host: true },
    logLevel: 'error',
  });
  await server.listen();
  if (builtApp) {
    builtServer = await preview({
      preview: { port: builtPort, strictPort: true, host: true },
      logLevel: 'error',
    });
  }
  browser = await chromium.launch({ channel: 'chrome' });
});
after(async () => {
  for (const room of unfinished) await room.explain();
  await browser?.close();
  await server?.close();
  await builtServer?.close();
});

/** Rooms whose test stopped halfway. Their state is printed at the end, so a rare failure explains itself. */
const unfinished = new Set<Room>();

type Sent = { from: string; to: string; type: string; size: number };

/** The pretend room puts everyone in one browser. Real people have a shelf each. */
function giveOwnShelf() {
  const open = CacheStorage.prototype.open;
  CacheStorage.prototype.open = function (name) {
    return open.call(this, `${name}-${window.name}`);
  };
}

function slowDownShelf() {
  const open = CacheStorage.prototype.open;
  CacheStorage.prototype.open = async function (name) {
    await new Promise((resolve) => setTimeout(resolve, 700));
    return open.call(this, name);
  };
}

class Room {
  page: Page;
  problems: string[] = [];
  constructor(page: Page) {
    this.page = page;
  }
  static async open(people: string, extra = '', context?: BrowserContext, prepare?: () => void) {
    const page = await (context ?? browser).newPage();
    await page.addInitScript(giveOwnShelf);
    if (prepare) await page.addInitScript(prepare);
    // The fourth person sits in a second row. Chrome slows down frames that are out of sight.
    await page.setViewportSize({ width: 1780, height: people.split(',').length > 3 ? 1560 : 800 });
    // Long, because a busy computer can hold up a click for many seconds.
    page.setDefaultTimeout(20000);
    const room = new Room(page);
    unfinished.add(room);
    page.on('pageerror', (error) => room.problems.push(error.message));
    await page.goto(
      `http://localhost:${port}/room?people=${people}${extra}${builtApp ? `&app=${builtApp}` : ''}`,
    );
    for (const id of people.split(',').filter(Boolean))
      await room.of(id).getByRole('heading', { level: 1 }).waitFor();
    return room;
  }
  of(id: string): Frame {
    const frame = this.page.frame({ name: id });
    assert.ok(frame, `${id} is not in the room`);
    return frame;
  }
  async openFile(id: string, file: string) {
    await this.of(id).locator('input[type=file]').setInputFiles(join(pdfs, file));
  }
  async openFree(id: string, title: string) {
    await this.of(id).getByRole('button', { name: title }).first().click();
    await this.of(id).locator('.rail').waitFor();
  }
  async key(id: string, key: string, times = 1) {
    await this.of(id).evaluate(() => window.focus());
    for (let press = 0; press < times; press += 1) await this.of(id).locator('body').press(key);
  }
  /** The taps carry their own time. Otherwise a busy computer pulls them apart until they are no double tap. */
  async doubleTap(id: string, name: string, apart = 180) {
    const box = (await this.of(id).getByRole('button', { name }).first().boundingBox())!;
    const spot = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const input = await this.page.context().newCDPSession(this.page);
    const start = Date.now();
    for (const after of [0, apart]) {
      await this.page.waitForTimeout(after);
      for (const type of ['mousePressed', 'mouseReleased'] as const) {
        const timestamp = (start + after) / 1000;
        await input.send('Input.dispatchMouseEvent', {
          type,
          ...spot,
          button: 'left',
          clickCount: 1,
          timestamp,
        });
      }
    }
    await this.page.waitForTimeout(300);
  }
  /** Gives the turn to whoever asked. Right after they asked, the same button still opens the list. */
  async passTurn(id: string) {
    await this.of(id).getByText('Wants to read next').waitFor();
    await this.page.waitForTimeout(800);
    await this.of(id).getByRole('button', { name: 'Pass the turn' }).click();
  }
  /** Presses a button in the list of people. */
  async inPeople(id: string, button: string) {
    await this.of(id).getByRole('button', { name: 'People reading' }).click();
    await this.lookAround(id);
    await this.of(id).locator('.sheet').getByRole('button', { name: button }).first().click();
  }
  async title(id: string) {
    return (await this.of(id).locator('.top-bar h1').textContent()) ?? '';
  }
  hasTitle(id: string, title: string) {
    return this.of(id).locator('.top-bar h1', { hasText: title }).waitFor();
  }
  slowBooks(time: number) {
    return this.page.route('**/books/*.pdf', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, time));
      await route.continue().catch(() => {});
    });
  }
  /** Drops a PDF on the app, the way people drag one from their desktop. */
  async dropFile(id: string, file: string) {
    const content = readFileSync(join(pdfs, file)).toString('base64');
    await this.of(id).evaluate(
      ({ content, file }) => {
        const bytes = Uint8Array.from(atob(content), (letter) => letter.charCodeAt(0));
        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(new File([bytes], file, { type: 'application/pdf' }));
        window.dispatchEvent(
          new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }),
        );
      },
      { content, file },
    );
  }
  /** Opens a PDF in place of the room's book. The question only comes when others are reading already. */
  async swapTo(id: string, file: string) {
    const before = await this.title(id);
    await this.dropFile(id, file);
    const question = this.of(id).getByRole('button', { name: 'For everyone' });
    const newTitle = this.of(id).locator('.top-bar h1', { hasNotText: before });
    await question.or(newTitle).first().waitFor();
    if ((await question.count()) > 0) await question.click();
    await newTitle.waitFor();
  }
  /** Waits until this person's screen shows the page (counted from 1), and nothing of the next one. */
  async isOn(id: string, page: number) {
    await this.of(id).waitForFunction((wanted) => {
      const count = document.querySelector('.rail-count')?.textContent ?? '';
      const strip = document.querySelector('.strip');
      if (!strip) return false;
      const distance = Math.abs(strip.scrollLeft - (wanted - 1) * strip.clientWidth);
      return count.startsWith(`${wanted} `) && distance < 1;
    }, page);
  }
  async join(id: string, role?: 'OWNER') {
    await this.page.evaluate(
      ([who, role]) => (window as any).room.join(who, 'phone', role),
      [id, role],
    );
    await this.page.waitForFunction((who) => (window as any).room.people.get(who)?.ready, id);
  }
  leave(id: string) {
    return this.page.evaluate((who) => (window as any).room.leave(who), id);
  }
  sent(): Promise<Sent[]> {
    return this.page.evaluate(() => (window as any).log);
  }
  /** What a person does before the next tap: see what came up, and let it come to rest. */
  async lookAround(id: string) {
    // Longer than a double tap, or the next tap would count as the second half of one.
    await this.page.waitForTimeout(550);
    await this.of(id).waitForFunction(() => {
      const isMoving = (one: Animation) =>
        one.playState === 'running' && one.effect?.getTiming().iterations !== Infinity;
      return !document.getAnimations().some(isMoving);
    });
  }
  /** Drags the mouse from one spot of the page to another, as parts of the page. */
  async drag(id: string, from: [number, number], to: [number, number]) {
    await this.lookAround(id);
    const box = (await this.of(id).locator('.panel:not([inert]) .paper').boundingBox())!;
    const at = ([x, y]: [number, number]) =>
      [box.x + box.width * x, box.y + box.height * y] as const;
    await this.page.mouse.move(...at(from));
    await this.page.mouse.down();
    await this.page.mouse.move(...at(to), { steps: 8 });
    await this.page.mouse.up();
  }
  /** What anybody can type in the console of their own browser: a message that their app would never send. */
  async says(id: string, to: string, data: unknown) {
    await this.of(id).evaluate(
      ([to, data]) => window.parent.postMessage({ cmd: 'MESSAGE', protocol: 'TCP', to, data }, '*'),
      [to, data],
    );
  }
  /** Remembers the last table that anyone's app sent. */
  async watchTable() {
    await this.page.evaluate(() =>
      addEventListener('message', ({ data }) => {
        if (data?.data?.type === 'table') (window as any).table = data.data.table;
      }),
    );
    return () => this.page.evaluate(() => (window as any).table);
  }
  /** Waits until everybody is reading the same book together. */
  async agree() {
    const tables = () =>
      Promise.all(
        this.page
          .frames()
          .filter((one) => one.name())
          .map((frame) =>
            frame.evaluate(
              () =>
                `${document.querySelector('.top-bar h1')?.textContent} ${document.querySelector('.turn-bar') !== null}`,
            ),
          ),
      );
    const end = Date.now() + 8000;
    let seen: string[] = [];
    let since = Date.now();
    while (Date.now() < end && Date.now() - since < 1500) {
      seen = await tables();
      if (new Set(seen).size > 1 || !seen[0].endsWith('true')) since = Date.now();
      await this.page.waitForTimeout(100);
    }
    assert.ok(Date.now() - since >= 1500, seen.join(' | '));
  }
  /** A spot of the whole window, counted from the corner of someone's frame. */
  async inFrame(id: string, x: number, y: number) {
    const box = (await this.page.locator(`iframe[name="${id}"]`).boundingBox())!;
    return [x - box.x, y - box.y] as const;
  }
  async explain() {
    for (const frame of this.page.frames().filter((one) => one.name())) {
      const state = await frame
        .evaluate(async () => {
          const store = '/src/state.ts';
          const { me, people, table, others, together, following, page, sheet, handUp } = (
            await import(store)
          ).get();
          const strip = document.querySelector('.strip');
          const place = strip ? strip.scrollLeft / strip.clientWidth : null;
          return { me, people, table, others, together, following, page, place, sheet, handUp };
        })
        .catch(String);
      console.log(`Unfinished room, ${frame.name()}:`, JSON.stringify(state));
    }
    console.log('Its page errors:', this.problems);
  }
  async done() {
    assert.deepEqual(this.problems, []);
    unfinished.delete(this);
    await this.page.close();
  }
}

const picture = '.panel:not([inert]) .picture:not(.hidden) :is(img, canvas)';

describe('a room', { concurrency: 5 }, () => {
  it('keeps a PDF on the device and comes back to the same page', async () => {
    const context = await browser.newContext();
    const room = await Room.open('ana', '', context);
    await room.openFile('ana', 'two-columns.pdf');
    await room.of('ana').locator(picture).waitFor();
    await room.key('ana', 'ArrowRight');
    await room.isOn('ana', 2);
    await room.key('ana', 'ArrowRight');
    await room.isOn('ana', 3);
    await room.page.waitForTimeout(900);
    await room.done();

    const again = await Room.open('ana', '', context);
    const book = again.of('ana').locator('.book-slot .book');
    await book.getByText('Page 3 of').waitFor();
    await book.click();
    await again.isOn('ana', 3);
    await again.of('ana').locator(picture).waitFor();
    await again.done();
    await context.close();
  });

  it('shows a private PDF to others page by page and never sends the file', async () => {
    const room = await Room.open('ana,minh');
    await room.openFile('ana', 'two-columns.pdf');
    await room.of('minh').locator(picture).waitFor();
    await room.key('ana', 'ArrowRight');
    await room.isOn('minh', 2);
    await room.of('minh').locator(picture).waitFor();
    await room.page.waitForTimeout(1500);
    const sent = await room.sent();
    const kinds = new Set(sent.map((one) => one.type));
    assert.ok(kinds.has('picture') && kinds.has('text'));
    assert.ok(Math.max(...sent.map((one) => one.size)) < 64_000, 'every message stays small');
    const allowed = ['hello', 'here', 'table', 'want', 'text', 'picture'];
    assert.deepEqual(
      [...kinds].filter((kind) => !allowed.includes(kind)),
      [],
    );
    await room.done();
  });

  it('lets a follower look around and go back to the reader', async () => {
    const room = await Room.open('ana,minh');
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('minh', 1);
    for (const _ of [1, 2, 3]) await room.key('minh', 'ArrowRight');
    await room.isOn('minh', 4);
    await room.key('ana', 'ArrowRight');
    await room.isOn('ana', 2);
    await room.of('minh').locator('.turn-bar').getByText('On page 2').waitFor();
    await room.isOn('minh', 4);
    await room.of('minh').getByRole('button', { name: 'Go there' }).click();
    await room.isOn('minh', 2);
    await room.key('ana', 'ArrowRight');
    await room.isOn('minh', 3);
    await room.done();
  });

  it('follows the reader again after coming back to their page by hand', async () => {
    const room = await Room.open('ana,minh');
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('minh', 1);
    await room.key('minh', 'ArrowRight');
    await room.isOn('minh', 2);
    await room.key('minh', 'ArrowLeft');
    await room.isOn('minh', 1);
    await room.key('ana', 'ArrowRight');
    await room.isOn('minh', 2);
    await room.done();
  });

  it('stays on my page when someone points at a line on the next one', async () => {
    const room = await Room.open('ana,minh');
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('minh', 1);
    await room.of('minh').getByRole('button', { name: 'Text size and colours' }).click();
    await room.of('minh').getByRole('button', { name: 'Large text' }).click();
    await room.key('minh', 'Escape');
    for (const _ of [1, 2, 3, 4]) await room.key('ana', 'ArrowRight');
    await room.isOn('minh', 5);
    await room.key('minh', 'ArrowLeft');
    await room.isOn('minh', 4);
    // It begins in the margin, a little beside the first word.
    await room.drag('ana', [0.05, 0.5], [0.6, 0.54]);
    await room.of('minh').locator('.flow-face').waitFor({ state: 'attached' });
    await room.page.waitForTimeout(700);
    await room.isOn('minh', 4);
    await room.done();
  });

  it('scrolls to every line the reader highlights, also right after the one before', async () => {
    const room = await Room.open('ana,minh');
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('minh', 1);
    await room.key('ana', 'ArrowRight', 4);
    await room.isOn('minh', 5);
    // In a low window the end of the page is out of sight.
    await room.page
      .locator('iframe[name="minh"]')
      .evaluate((frame) => (frame.style.height = '330px'));
    await room.drag('ana', [0.15, 0.2], [0.5, 0.2]);
    await room.of('minh').locator('.finger-face').waitFor();
    await room.drag('ana', [0.15, 0.8], [0.5, 0.8]);
    await room.of('minh').waitForFunction(() => {
      const face = document.querySelector<HTMLElement>('.finger-face');
      if (!face || parseFloat(face.style.top) < 60) return false;
      return face.getBoundingClientRect().bottom < innerHeight - 66;
    });
    await room.done();
  });

  it('shows the face of someone on another page, and leaves followers with the reader', async () => {
    const room = await Room.open('ana,minh,yusuf', '&delay=150');
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('yusuf', 1);
    await room.key('minh', 'ArrowRight', 5);
    const faces = room.of('ana').locator('.rail-face:not(.away)');
    await faces.first().waitFor();
    // Minh looks ahead, so Ana sees one face. Yusuf follows, and his never jumps up while she turns pages.
    await room.of('ana').evaluate(() => {
      const watch = () => {
        const count = document.querySelectorAll('.rail-face:not(.away)').length;
        (window as any).mostFaces = Math.max((window as any).mostFaces ?? 0, count);
        requestAnimationFrame(watch);
      };
      watch();
    });
    await room.key('ana', 'ArrowRight');
    await room.isOn('yusuf', 2);
    await room.key('ana', 'ArrowRight');
    await room.isOn('yusuf', 3);
    assert.equal(await room.of('ana').evaluate(() => (window as any).mostFaces), 1);
    await room.done();
  });

  it('rests exactly on a page when pages turn quickly', async () => {
    const room = await Room.open('ana,minh');
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('minh', 1);
    const places = await room.of('ana').evaluate(async () => {
      const wait = (milliseconds: number) => new Promise((done) => setTimeout(done, milliseconds));
      const press = (key: string) =>
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      const strip = document.querySelector('.strip')!;
      const found: number[] = [];
      for (const pause of [60, 75, 90, 105]) {
        press('Home');
        await wait(350);
        press('ArrowRight');
        await wait(pause + 40);
        press('ArrowRight');
        await wait(pause);
        press('ArrowRight');
        await wait(400);
        found.push(strip.scrollLeft / strip.clientWidth);
      }
      return found;
    });
    assert.deepEqual(
      places,
      places.map(() => 3),
    );
    await room.isOn('minh', 4);
    await room.done();
  });

  it('passes the turn to someone who asked, and everyone follows them', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFree('ana', 'The Happy Prince');
    await room.of('yusuf').getByRole('button', { name: 'Ask to read' }).click();
    await room.of('ana').locator('.turn-bar.mine').getByText('Wants to read').waitFor();
    await room.passTurn('ana');
    await room.of('yusuf').locator('.turn-bar.mine').waitFor();
    await room.key('yusuf', 'ArrowRight');
    await room.isOn('ana', 2);
    await room.isOn('minh', 2);
    // Nobody is waiting now, so the button lets the reader choose.
    await room.lookAround('yusuf');
    await room.of('yusuf').getByRole('button', { name: 'Pass the turn' }).click();
    await room.lookAround('yusuf');
    await room
      .of('yusuf')
      .locator('.people')
      .getByRole('button', { name: 'Choose' })
      .last()
      .click();
    await room.of('yusuf').locator('.turn-bar:not(.mine)').waitFor();
    await room.done();
  });

  it('lets people read in the order in which they asked', async () => {
    const room = await Room.open('ana,minh,yusuf,priya', '&size=phone');
    await room.openFree('ana', 'The Happy Prince');
    const askToRead = async (id: string) => {
      await room.of(id).getByRole('button', { name: 'Ask to read' }).click();
      await room.of(id).getByRole('button', { name: 'Waiting' }).waitFor();
    };
    await askToRead('priya');
    await room.of('ana').locator('.turn-bar.mine').getByText('Wants to read next').waitFor();
    await askToRead('minh');
    // Priya's app starts again, and she keeps her place in the line.
    await room.leave('priya');
    await room.join('priya');
    await room.of('priya').getByRole('button', { name: 'Waiting' }).waitFor();
    await room.page.waitForTimeout(300);
    await room.of('ana').getByRole('button', { name: 'Pass the turn' }).click();
    await room.of('priya').locator('.turn-bar.mine').waitFor();
    // The turn moves on in the same order when the reader goes to the shelf.
    await room.of('priya').getByRole('button', { name: 'Back to the books' }).click();
    await room.of('minh').locator('.turn-bar.mine').waitFor();
    await room.done();
  });

  it('keeps the turn for a host who puts the app away, and lets the host take it back', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFree('ana', 'The Happy Prince');
    const minimize = (id: string) =>
      room.page.evaluate((who) => (window as any).room.minimize(who), id);
    const ask = room.of('minh').getByRole('button', { name: 'Ask to read' });
    await ask.waitFor();
    await minimize('ana');
    await room.of('ana').getByText('Your turn to read').waitFor();
    await room.page.waitForTimeout(300);
    assert.equal(await room.of('minh').getByRole('button', { name: 'I’ll read' }).count(), 0);
    await ask.click();
    await room.of('ana').getByText('Someone wants to read').waitFor();
    await minimize('ana');
    await room.passTurn('ana');
    await room.of('minh').locator('.turn-bar.mine').waitFor();
    // Ana opened the book, so she may take the turn back at any time, and Minh hears of it.
    await room.lookAround('ana');
    await room.of('ana').getByRole('button', { name: 'I’ll read' }).click();
    await room.of('minh').locator('.notice').getByText('reads now.').waitFor();
    assert.equal(await room.of('yusuf').getByRole('button', { name: 'I’ll read' }).count(), 0);
    await room.done();
  });

  it('lets others go on when a reader puts the app away and the host is gone', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('minh', 1);
    await room.isOn('yusuf', 1);
    await room.leave('ana');
    await room.of('minh').getByRole('button', { name: 'I’ll read' }).click();
    await room.of('minh').locator('.turn-bar.mine').waitFor();
    await room.of('yusuf').getByRole('button', { name: 'Ask to read' }).waitFor();
    await room.page.evaluate(() => (window as any).room.minimize('minh'));
    await room.of('yusuf').getByRole('button', { name: 'I’ll read' }).click();
    await room.of('yusuf').locator('.turn-bar.mine').waitFor();
    await room.done();
  });

  it('lets a reader turn the pages, but not change the book', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFree('ana', 'The Happy Prince');
    await room.of('minh').getByRole('button', { name: 'Ask to read' }).click();
    await room.of('ana').locator('.turn-bar.mine').getByText('Wants to read').waitFor();
    await room.passTurn('ana');
    await room.of('minh').locator('.turn-bar.mine').waitFor();
    await room.key('minh', 'ArrowRight', 2);
    await room.isOn('yusuf', 3);
    await room.dropFile('minh', 'two-columns.pdf');
    await room.of('minh').getByRole('button', { name: 'Ask to read it together' }).waitFor();
    assert.equal(await room.of('minh').getByRole('button', { name: 'For everyone' }).count(), 0);
    await room.done();
  });

  it('opens a guest’s book for everyone only when the host says yes', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('minh', 1);
    await room.isOn('yusuf', 1);
    const offer = async () => {
      await room.dropFile('minh', 'two-columns.pdf');
      await room.of('minh').getByRole('button', { name: 'Ask to read it together' }).click();
      await room.of('minh').getByText('Waiting for an answer').waitFor();
      await room.of('ana').getByText('Wants to open').waitFor();
    };
    await offer();
    assert.equal(
      await room.of('yusuf').getByText('Wants to open').count(),
      0,
      'it is not up to him',
    );
    await room.of('ana').getByRole('button', { name: 'Not now' }).click();
    await room.of('minh').getByText('wants to keep the book').waitFor();
    await room.of('ana').getByText('Your turn to read').waitFor();
    assert.equal(await room.title('ana'), 'The Happy Prince');
    await room.lookAround('minh');
    await offer();
    await room.of('ana').getByRole('button', { name: 'Open it' }).click();
    const start = Date.now();
    for (const id of ['ana', 'yusuf']) await room.hasTitle(id, await room.title('minh'));
    assert.ok(Date.now() - start < 8000);
    await room.of('yusuf').locator(picture).waitFor();
    await room.of('minh').locator('.turn-bar.mine').waitFor();
    // Ana opened the app here, so she still looks after the room.
    await room.of('ana').getByRole('button', { name: 'I’ll read' }).waitFor();
    await room.done();
  });

  it('does not believe a book, a holder or an answer from someone who may not decide', async () => {
    const room = await Room.open('ana,minh,yusuf');
    const table = await room.watchTable();
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('minh', 1);
    await room.isOn('yusuf', 1);
    const now = await table();
    const later = (change: object) => ({
      type: 'table',
      table: { ...now, turn: now.turn + 5, ...change },
    });
    await room.says('yusuf', 'ana|minh', later({ book: null }));
    await room.says('yusuf', 'ana|minh', later({ holder: 'yusuf', reader: 'yusuf' }));
    await room.says(
      'yusuf',
      'ana|minh',
      later({
        book: { ...now.book, id: 'other', free: 'aesop', key: 'free:aesop', title: 'Other' },
      }),
    );
    // Minh’s own wish is still open, and only Ana can answer it.
    await room.dropFile('minh', 'two-columns.pdf');
    await room.of('minh').getByRole('button', { name: 'Ask to read it together' }).click();
    await room.of('minh').getByText('Waiting for an answer').waitFor();
    await room.says('yusuf', 'minh', later({ turn: now.turn + 1, reader: 'yusuf' }));
    await room.says('yusuf', 'minh', { type: 'answer', yes: true });
    // The same book under the same name cannot turn into another one either, or go on past its end.
    const { book } = now;
    await room.says(
      'yusuf',
      'ana|minh',
      later({
        turn: now.turn + 1,
        book: { ...book, free: 'aesop', key: 'free:aesop', title: 'Rude' },
        page: 19999,
      }),
    );
    await room.page.waitForTimeout(2500);
    assert.equal(await room.title('ana'), 'The Happy Prince');
    assert.equal(await room.of('ana').locator('.turn-bar').getByText('Wants to open').count(), 1);
    await room.of('minh').getByText('Waiting for an answer').waitFor();
    await room.of('ana').getByRole('button', { name: 'Not now' }).click();
    await room.key('ana', 'ArrowRight');
    await room.isOn('yusuf', 2);
    await room.done();
  });

  it('asks the host for another book, even when the owner of the PDF has left', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFile('minh', 'two-columns.pdf');
    for (const id of ['ana', 'yusuf']) await room.of(id).locator(picture).waitFor();
    // Yusuf opens the same PDF from his own device.
    await room.dropFile('yusuf', 'languages.pdf');
    await room.of('yusuf').getByRole('button', { name: 'Only for me' }).click();
    await room.leave('minh');
    await room.of('ana').getByText('The PDF’s owner left').waitFor();
    await room.inPeople('yusuf', 'Read');
    await room.of('yusuf').getByText('Waiting for an answer').waitFor();
    await room.of('ana').getByText('Wants to open').waitFor();
    await room.of('ana').getByRole('button', { name: 'Not now' }).click();
    await room.of('yusuf').getByText('wants to keep the book').waitFor();
    await room.lookAround('yusuf');
    await room.dropFile('yusuf', 'two-columns.pdf');
    await room.of('ana').getByText('Wants to open').waitFor();
    await room.of('ana').getByRole('button', { name: 'Open it' }).click();
    await room.of('ana').locator(picture).waitFor();
    await room.of('ana').getByText('Reading aloud').waitFor();
    await room.done();
  });

  it('asks again when the host came back while the question was open', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('minh', 1);
    await room.isOn('yusuf', 1);
    await room.leave('ana');
    await room.dropFile('minh', 'two-columns.pdf');
    await room.of('minh').getByRole('button', { name: 'For everyone' }).waitFor();
    await room.join('ana', 'OWNER');
    await room.isOn('ana', 1);
    await room.of('minh').getByRole('button', { name: 'For everyone' }).click();
    await room.of('minh').getByText('Waiting for an answer').waitFor();
    await room.of('ana').getByText('Wants to open').waitFor();
    // Ana opens the same book herself, which is an answer too.
    await room.of('ana').getByRole('button', { name: 'Not now' }).click();
    await room.of('minh').getByText('wants to keep the book').waitFor();
    await room.of('minh').getByRole('button', { name: 'Back to the books' }).click();
    await room.of('minh').getByRole('button', { name: 'Aesop’s Fables' }).click();
    await room.of('minh').getByRole('button', { name: 'Ask to read it together' }).click();
    await room.of('ana').getByText('Wants to open').waitFor();
    await room.of('ana').getByRole('button', { name: 'Back to the books' }).click();
    await room.of('ana').getByRole('button', { name: 'Aesop’s Fables' }).click();
    await room.of('ana').getByRole('button', { name: 'For everyone' }).click();
    await room.of('minh').getByRole('button', { name: 'Ask to read' }).waitFor();
    await room.of('ana').getByText('Your turn to read').waitFor();
    await room.done();
  });

  it('gives a tap that was already on its way to “Pass the turn” no book to open', async () => {
    const room = await Room.open('ana,minh');
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('minh', 1);
    await room.dropFile('minh', 'two-columns.pdf');
    // Ana's window looks for the button before Minh asks, so it sees the very first moment.
    const isReady = room.of('ana').waitForFunction(() => {
      const button = [...document.querySelectorAll('button')].find(
        (one) => one.textContent === 'Open it',
      );
      return button && { wasDisabled: button.disabled };
    });
    // With only two people, Ana is alone in the book now. She still has to hear of it.
    await room.of('minh').getByRole('button', { name: 'Ask to read it together' }).click();
    assert.deepEqual(await (await isReady).jsonValue(), { wasDisabled: true });
    await room.of('ana').getByRole('button', { name: 'Open it', disabled: false }).waitFor();
    await room.done();
  });

  it('keeps everyone in one book when two people act at the same moment', async () => {
    // Guests, with the later name first. Then the host against a guest whose name comes earlier.
    for (const [people, first, second, apart] of [
      ['ana,minh,yusuf,priya', 'yusuf', 'minh', 30],
      ['yusuf,minh,ana', 'yusuf', 'minh', 0],
    ] as const) {
      // On a line this slow, the second one cannot have heard of the first book yet, even on a busy computer.
      const room = await Room.open(people, '&delay=900');
      await room.lookAround('minh');
      const pick = (id: string, title: string) =>
        room.of(id).evaluate((title) => {
          [...document.querySelectorAll<HTMLElement>('.shelf button')]
            .find((one) => one.textContent?.includes(title))!
            .click();
        }, title);
      await pick(first, 'The Happy Prince');
      await room.page.waitForTimeout(apart);
      await pick(second, 'Aesop');
      await room.agree();
      if (apart === 0)
        assert.equal(await room.title('minh'), 'The Happy Prince', 'the host comes first');
      await room.done();
    }

    // The host opens a book while the reader passes the turn.
    const room = await Room.open('yusuf,minh,priya');
    await room.openFree('minh', 'The Happy Prince');
    await room.isOn('priya', 1);
    await room.of('priya').getByRole('button', { name: 'Ask to read' }).click();
    await room.of('minh').getByText('Wants to read next').waitFor();
    await room.dropFile('yusuf', 'two-columns.pdf');
    await room.of('yusuf').getByRole('button', { name: 'For everyone' }).waitFor();
    const press = (id: string, name: string) =>
      room.of(id).evaluate((name) => {
        [...document.querySelectorAll('button')]
          .find((one) => one.textContent?.startsWith(name))!
          .click();
      }, name);
    await room.page.waitForTimeout(800);
    await Promise.all([press('yusuf', 'For everyone'), press('minh', 'Pass the turn')]);
    await room.agree();
    assert.notEqual(await room.title('minh'), 'The Happy Prince');
    await room.done();
  });

  it('waits a moment for the news when the host comes back on a slow line', async () => {
    const room = await Room.open('ana,minh,yusuf', '&delay=1500');
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('minh', 1);
    await room.isOn('yusuf', 1);
    await room.leave('ana');
    await room.of('minh').getByRole('button', { name: 'I’ll read' }).click();
    await room.page.waitForTimeout(3000);
    await room.join('ana', 'OWNER');
    await room.of('ana').getByRole('button', { name: 'Aesop’s Fables' }).first().click();
    await room.of('ana').getByText('The room is reading The Happy Prince').waitFor();
    await room.of('ana').getByRole('button', { name: 'Only for me' }).click();
    await room.hasTitle('ana', 'Aesop');
    assert.equal(await room.title('minh'), 'The Happy Prince');
    await room.done();
  });

  it('forgets whom a guest has blocked when that guest leaves or the host is back', async () => {
    const room = await Room.open('ana,minh,yusuf,leo');
    await room.openFree('ana', 'The Happy Prince');
    for (const id of ['minh', 'yusuf', 'leo']) await room.isOn(id, 1);
    await room.leave('ana');
    await room.of('leo').getByRole('button', { name: 'I’ll read' }).click();
    await room.of('leo').locator('.turn-bar.mine').waitFor();
    const people = room.of('leo').locator('.people');
    const blockAll = async () => {
      await room.of('leo').getByRole('button', { name: 'People reading' }).click();
      for (const left of [2, 1]) {
        await room.lookAround('leo');
        await people
          .getByRole('button', { name: 'Block', exact: true })
          .nth(left - 1)
          .click();
      }
      for (const id of ['minh', 'yusuf'])
        await room.of(id).getByText('You can only read along now').waitFor();
      await room.key('leo', 'Escape');
    };
    const areFree = async () => {
      for (const id of ['minh', 'yusuf'])
        await room.of(id).getByText('You can take part again').waitFor();
    };
    await blockAll();
    await room.join('ana', 'OWNER');
    await areFree();
    await room.leave('ana');
    // Ana’s own list counted while she was here, and Leo’s ended with that.
    await room.of('minh').getByRole('button', { name: 'Ask to read' }).waitFor();
    await blockAll();
    await room.leave('leo');
    await areFree();
    await room.of('minh').getByRole('button', { name: 'I’ll read' }).click();
    await room.of('yusuf').getByRole('button', { name: 'Ask to read' }).waitFor();
    await room.done();
  });

  it('gives the turn back only when nobody else got it since', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('yusuf', 1);
    const readAlone = async () => {
      await room.inPeople('minh', 'Read alone');
      await room.of('ana').locator('.turn-bar.mine').waitFor();
      await room.lookAround('minh');
    };
    const askAndGet = async (id: string) => {
      await room.of(id).getByRole('button', { name: 'Ask to read' }).click();
      await room.of('ana').getByText('Wants to read next').waitFor();
      await room.passTurn('ana');
      await room.of(id).locator('.turn-bar.mine').waitFor();
    };
    await askAndGet('minh');
    await readAlone();
    // Not at once: the button stays for ten seconds.
    await room.page.waitForTimeout(6000);
    await room.of('minh').getByRole('button', { name: 'Undo' }).click();
    await room.of('ana').getByRole('button', { name: 'I’ll read' }).waitFor();
    await room.of('minh').locator('.turn-bar.mine').waitFor();
    await readAlone();
    await askAndGet('yusuf');
    await room.of('minh').getByRole('button', { name: 'Undo' }).click();
    await room.of('minh').getByRole('button', { name: 'Ask to read' }).waitFor();
    await room.of('yusuf').locator('.turn-bar.mine').waitFor();
    await room.done();
  });

  it('lets the host clear up after someone who scribbled and left', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('yusuf', 1);
    await room.key('ana', 'ArrowRight', 3);
    for (const id of ['minh', 'yusuf']) await room.isOn(id, 4);
    const strokes = (id: string) => room.of(id).locator('.stroke.kept');
    await room.drag('minh', [0.15, 0.3], [0.5, 0.34]);
    await room.of('minh').getByRole('button', { name: 'Keep highlight' }).click();
    for (const id of ['ana', 'yusuf']) await strokes(id).first().waitFor();

    // Another book and back again. Everyone still knows whose highlight it is.
    await room.swapTo('ana', 'two-columns.pdf');
    await room.of('yusuf').locator(picture).waitFor();
    await room.of('ana').getByRole('button', { name: 'Back to the books' }).click();
    await room.of('ana').getByRole('button', { name: 'Stop for everyone' }).click();
    await room.openFree('ana', 'The Happy Prince');
    for (const id of ['ana', 'yusuf']) await strokes(id).first().waitFor();
    // Yusuf’s app is closed while Minh gets blocked, and he comes back to a clean page.
    await room.leave('yusuf');
    await room.leave('minh');
    await room.of('ana').getByRole('button', { name: 'Contents' }).waitFor();
    await room.join('priya');
    await strokes('priya').first().waitFor();
    await room.of('ana').getByRole('button', { name: 'People reading' }).click();
    await room.lookAround('ana');
    await room
      .of('ana')
      .locator('.people li', { hasText: 'Left' })
      .getByRole('button', { name: 'Block' })
      .click();
    for (const id of ['ana', 'priya']) await strokes(id).first().waitFor({ state: 'detached' });
    await room.join('yusuf');
    await room.isOn('yusuf', 4);
    await room.page.waitForTimeout(600);
    assert.equal(await strokes('yusuf').count(), 0);
    await room.done();
  });

  it('blocks someone who disturbs, and takes away what they did', async () => {
    const room = await Room.open('ana,minh,yusuf');
    const table = await room.watchTable();
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('yusuf', 1);
    await room.isOn('minh', 1);
    await room.key('ana', 'ArrowRight', 3);
    await room.isOn('minh', 4);
    await room.isOn('yusuf', 4);
    await room.drag('minh', [0.15, 0.3], [0.5, 0.34]);
    await room.of('minh').getByRole('button', { name: 'Keep highlight' }).click();
    await room.of('minh').getByRole('button', { name: 'Ask to read' }).click();
    for (const id of ['ana', 'yusuf']) await room.of(id).locator('.stroke.kept').first().waitFor();
    await room.of('yusuf').getByRole('button', { name: 'People reading' }).click();
    await room.lookAround('yusuf');
    assert.equal(
      await room.of('yusuf').getByRole('button', { name: 'Block' }).count(),
      0,
      'only the host can',
    );

    await room.of('ana').getByRole('button', { name: 'People reading' }).click();
    await room.lookAround('ana');
    await room
      .of('ana')
      .locator('.people li', { hasText: 'Wants to read' })
      .getByRole('button', { name: 'Block' })
      .click();
    await room.of('minh').getByText('You can only read along now').waitFor();
    for (const id of ['ana', 'yusuf'])
      await room.of(id).locator('.stroke.kept').first().waitFor({ state: 'detached' });
    assert.equal(await room.of('ana').getByText('Wants to read').count(), 0);
    assert.equal(await room.of('minh').getByRole('button', { name: 'Ask to read' }).count(), 0);

    // Whatever their app says now, nobody listens. They still follow.
    const { book, turn, ...rest } = await table();
    await room.says('minh', 'ana|yusuf', {
      type: 'marks',
      book: book.id,
      marks: [{ id: 'm', page: 3, from: 0, to: 4, by: 'minh', text: 'x' }],
    });
    await room.says('minh', 'ana|yusuf', {
      type: 'finger',
      book: book.id,
      finger: { page: 3, from: 0, to: 4, done: true },
    });
    await room.says('minh', 'ana|yusuf', {
      type: 'table',
      table: { ...rest, book, turn: turn + 3, reader: 'minh', blocked: {} },
    });
    await room.page.waitForTimeout(400);
    assert.equal(await room.of('yusuf').locator('.stroke').count(), 0);
    await room.of('ana').locator('.turn-bar.mine').waitFor();
    await room.key('ana', 'Escape');
    await room.of('ana').locator('.sheet').waitFor({ state: 'detached' });
    await room.key('ana', 'ArrowRight');
    await room.isOn('minh', 5);
    await room.key('ana', 'ArrowLeft');

    // Starting the app again does not help. Being forgiven does.
    await room.leave('minh');
    await room.join('minh');
    await room.isOn('minh', 4);
    assert.equal(await room.of('minh').getByRole('button', { name: 'Ask to read' }).count(), 0);
    await room.inPeople('ana', 'Unblock');
    await room.of('minh').getByRole('button', { name: 'Ask to read' }).waitFor();
    await room.done();
  });

  it('closes the book of someone who gets blocked', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFile('minh', 'two-columns.pdf');
    await room.of('ana').locator(picture).waitFor();
    await room.of('yusuf').locator(picture).waitFor();
    await room.of('ana').getByRole('button', { name: 'People reading' }).click();
    await room.lookAround('ana');
    await room
      .of('ana')
      .locator('.people li', { hasText: 'Reading aloud' })
      .getByRole('button', { name: 'Block' })
      .click();
    for (const id of ['ana', 'yusuf'])
      await room.of(id).getByRole('heading', { name: 'Open a book, read it together' }).waitFor();
    await room.of('minh').getByText('You can only read along now').waitFor();
    // They cannot bring it back either.
    await room.of('minh').getByRole('button', { name: 'Back to the books' }).click();
    await room.openFile('minh', 'languages.pdf');
    await room.of('minh').locator('.rail').waitFor();
    await room.page.waitForTimeout(500);
    assert.equal(await room.of('ana').locator('.rail').count(), 0);
    await room.openFree('yusuf', 'The Happy Prince');
    await room.of('ana').locator('.rail').waitFor();
    await room.done();
  });

  it('believes news about a turn, a book or a block only from those who may decide it', async () => {
    const room = await Room.open('ana,minh,yusuf,priya');
    const table = await room.watchTable();
    // Nobody has opened a book yet. What Yusuf says about blocks must not become Ana’s own list.
    const empty = {
      turn: 1,
      book: null,
      holder: 'yusuf',
      reader: 'yusuf',
      page: 0,
      blocked: { minh: null },
    };
    await room.says('yusuf', 'ana', { type: 'table', table: empty });
    await room.openFree('ana', 'The Happy Prince');
    for (const id of ['minh', 'yusuf', 'priya']) await room.isOn(id, 1);
    let now = await table();
    const says = (to: string, change: object) =>
      room.says('yusuf', to, { type: 'table', table: { ...now, ...change } });
    const other = { ...now.book, id: 'other', free: 'aesop', key: 'free:aesop', title: 'Other' };
    // Another book in Ana’s name, only a moment after hers.
    await says('ana|minh|priya', { turn: now.turn, book: other });
    // Turns that are not his to give, to everybody and to one person alone, and blocks.
    await says('minh|priya', { turn: now.turn + 1, reader: 'minh' });
    await says('ana', { turn: now.turn + 2, reader: 'yusuf' });
    await says('minh', { blocked: { minh: null, priya: null } });
    await says('minh', { turn: now.turn + 3, blocked: { minh: null } });
    await room.page.waitForTimeout(1500);
    await room.key('ana', 'ArrowRight');
    for (const id of ['minh', 'priya']) await room.isOn(id, 2);
    await room.of('ana').locator('.turn-bar.mine').waitFor();
    for (const id of ['minh', 'priya'])
      await room.of(id).getByRole('button', { name: 'Ask to read' }).waitFor();
    // The same turn number with an earlier name, and the newest table with a higher number again and again.
    await room.inPeople('ana', 'Choose');
    await room.of('minh').locator('.turn-bar.mine').waitFor();
    now = await table();
    await says('ana|priya', { reader: 'ana' });
    const flood = setInterval(
      () => void says('ana|minh|priya', { turn: now.turn + 1 }).catch(() => clearInterval(flood)),
      60,
    );
    await room.key('ana', 'Escape');
    await room.of('ana').locator('.turn-bar').getByRole('button', { name: 'I’ll read' }).click();
    await room.page.waitForTimeout(700);
    clearInterval(flood);
    await room.key('ana', 'ArrowRight');
    for (const id of ['minh', 'priya']) await room.isOn(id, 3);
    await room.of('ana').locator('.turn-bar.mine').waitFor();
    assert.equal(await room.of('minh').locator('.turn-bar.mine').count(), 0);
    await room.done();
  });

  it('keeps the turn with whoever reads when the host is gone', async () => {
    const room = await Room.open('ana,minh,yusuf,priya');
    const table = await room.watchTable();
    await room.openFree('ana', 'The Happy Prince');
    for (const id of ['minh', 'yusuf', 'priya']) await room.isOn(id, 1);
    await room.leave('ana');
    await room.of('minh').getByRole('button', { name: 'I’ll read' }).click();
    await room.of('minh').locator('.turn-bar.mine').waitFor();
    const now = await table();
    const mine = { ...now, reader: 'yusuf', turn: now.turn + 1 };
    await room.says('yusuf', 'minh|priya', { type: 'table', table: mine });
    await room.says('yusuf', 'minh|priya', {
      type: 'table',
      table: { ...mine, turn: now.turn + 2, blocked: { minh: 'yusuf', priya: 'yusuf' } },
    });
    await room.page.waitForTimeout(600);
    await room.of('minh').locator('.turn-bar.mine').waitFor();
    await room.of('priya').getByRole('button', { name: 'Ask to read' }).waitFor();
    await room.done();
  });

  it('brings back someone who thinks that they have the turn', async () => {
    const room = await Room.open('ana,minh');
    const table = await room.watchTable();
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('minh', 1);
    const now = await table();
    await room.says('minh', 'ana', {
      type: 'table',
      table: { ...now, turn: now.turn + 3, reader: 'minh' },
    });
    await room.page.waitForTimeout(3000);
    const later = await table();
    assert.deepEqual([later.turn, later.reader], [now.turn + 4, 'ana']);
    await room.done();
  });

  it('counts a yes only for a book of whoever asked, and only until the next book', async () => {
    const room = await Room.open('ana,minh,yusuf');
    const table = await room.watchTable();
    await room.openFree('ana', 'The Happy Prince');
    for (const id of ['minh', 'yusuf']) await room.isOn(id, 1);
    const now = await table();
    const book = {
      ...now.book,
      id: 'story',
      free: 'wizard',
      key: 'free:wizard',
      title: 'A nice story',
    };
    const here = {
      book: now.book.id,
      page: 0,
      following: true,
      handUp: false,
      offer: 'A nice story',
      away: false,
      ink: 3,
      turn: now.turn,
      reader: 'ana',
    };
    await room.says('yusuf', 'ana', { type: 'here', here });
    const open = room.of('ana').getByRole('button', { name: 'Open it' });
    await room.of('ana').getByText('Wants to open A nice story').waitFor();
    await room.of('ana').locator('.turn-bar button.quiet:enabled').waitFor();
    // Another title in the same place: the finger was on its way to the first one.
    await room.says('yusuf', 'ana', { type: 'here', here: { ...here, offer: 'Something rude' } });
    const wasOpen = await room.of('ana').waitForFunction(() => {
      if (!document.querySelector('.turn-bar')?.textContent?.includes('Something rude'))
        return null;
      return {
        enabled: !document.querySelector<HTMLButtonElement>('.turn-bar button.quiet')!.disabled,
      };
    });
    assert.deepEqual(await wasOpen.jsonValue(), { enabled: false });
    await open.click();
    // Not in Minh’s name.
    await room.says('yusuf', 'ana|minh', {
      type: 'table',
      table: { ...now, book, holder: 'minh', reader: 'minh', turn: now.turn + 2 },
    });
    await room.page.waitForTimeout(400);
    assert.equal(await room.title('ana'), 'The Happy Prince');
    await room.of('ana').getByRole('button', { name: 'Back to the books' }).click();
    await room.of('ana').getByRole('button', { name: 'Aesop’s Fables' }).click();
    await room.of('ana').getByRole('button', { name: 'For everyone' }).click();
    await room.hasTitle('minh', 'Aesop');
    const later = await table();
    await room.says('yusuf', 'ana|minh', {
      type: 'table',
      table: { ...later, book, holder: 'yusuf', reader: 'yusuf', turn: later.turn + 2 },
    });
    await room.page.waitForTimeout(600);
    for (const id of ['ana', 'minh']) await room.hasTitle(id, 'Aesop');
    await room.done();
  });

  it('opens a book after the host said yes to two people on a slow line', async () => {
    const room = await Room.open('ana,minh,yusuf', '&delay=700');
    await room.openFree('ana', 'The Happy Prince');
    for (const id of ['minh', 'yusuf']) await room.isOn(id, 1);
    for (const [id, file] of [
      ['minh', 'two-columns.pdf'],
      ['yusuf', 'languages.pdf'],
    ]) {
      await room.dropFile(id, file);
      await room.of(id).getByRole('button', { name: 'Ask to read it together' }).click();
      await room.of(id).getByText('Waiting for an answer').waitFor();
    }
    const offers = room.of('ana').locator('.turn-note.offer');
    await offers.waitFor();
    await room.page.waitForTimeout(1500);
    const first = await offers.textContent();
    await room.of('ana').getByRole('button', { name: 'Open it' }).click();
    await room
      .of('ana')
      .waitForFunction(
        (first) => document.querySelector('.turn-note.offer')?.textContent !== first,
        first,
      );
    await room.of('ana').getByRole('button', { name: 'Open it' }).click();
    await room.page.waitForTimeout(3000);
    await room.agree();
    assert.notEqual(await room.title('ana'), 'The Happy Prince');
    await room.done();
  });

  it('has room for everybody’s highlights, whatever one person sends', async () => {
    const room = await Room.open('ana,minh,yusuf');
    const table = await room.watchTable();
    await room.openFree('ana', 'The Happy Prince');
    for (const id of ['minh', 'yusuf']) await room.isOn(id, 1);
    await room.key('ana', 'ArrowRight', 3);
    await room.isOn('minh', 4);
    const { book } = await table();
    const send = (from: string, marks: object[]) =>
      room.says(from, 'ana', { type: 'marks', book: book.id, marks });
    const junk = (name: string, page: number) =>
      Array.from({ length: 500 }, (_, id) => ({
        id: `${name}${id}`,
        page,
        from: 0,
        to: 0,
        by: null,
        text: '',
      }));
    await send('yusuf', junk('nowhere', 19_000));
    await send('yusuf', junk('here', 3));
    // Yusuf knows the number of Minh’s highlight, and sends it first.
    await send('yusuf', [{ id: 'same', page: 0, from: 0, to: 0, by: null, text: '' }]);
    await send('minh', [{ id: 'same', page: 3, from: 20, to: 21, by: 'minh', text: 'words' }]);
    await room.page.waitForTimeout(500);
    const kept = await room.of('ana').locator('.stroke.kept').count();
    assert.ok(kept > 150 && kept <= 152, `${kept} on the page`);
    await room.done();
  });

  it('gives long answers only a few times to someone who says hello all the time', async () => {
    const room = await Room.open('ana,yusuf');
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('yusuf', 1);
    const answers = async () =>
      (await room.sent()).filter((one) => one.from === 'ana' && one.to === 'yusuf').length;
    const before = await answers();
    for (let time = 0; time < 40; time += 1) await room.says('yusuf', 'ana', { type: 'hello' });
    await room.page.waitForTimeout(400);
    assert.ok((await answers()) - before < 20);
    await room.done();
  });

  it('goes on after someone sent the highest number before there was a book', async () => {
    const room = await Room.open('ana,minh,yusuf');
    const table = {
      turn: 1e15,
      book: null,
      holder: 'yusuf',
      reader: 'yusuf',
      page: 0,
      blocked: {},
    };
    await room.says('yusuf', 'ana|minh', { type: 'table', table });
    await room.page.waitForTimeout(300);
    await room.leave('yusuf');
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('minh', 1);
    await room.of('minh').getByRole('button', { name: 'Ask to read' }).click();
    await room.passTurn('ana');
    await room.of('minh').locator('.turn-bar.mine').waitFor();
    await room.key('minh', 'ArrowRight');
    await room.isOn('ana', 2);
    await room.done();
  });

  it('asks the host at the shelf about the next book, and pulls them away only after a yes', async () => {
    const room = await Room.open('ana,minh,leo');
    await room.openFree('ana', 'The Happy Prince');
    for (const id of ['minh', 'leo']) await room.isOn(id, 1);
    await room.of('leo').getByRole('button', { name: 'Ask to read' }).click();
    await room.of('ana').getByText('Wants to read next').waitFor();
    await room.of('ana').getByRole('button', { name: 'Back to the books' }).click();
    // Leo asked, so he reads on. That does not give him the book.
    await room.of('leo').locator('.turn-bar.mine').waitFor();
    await room.dropFile('leo', 'two-columns.pdf');
    await room.of('leo').getByRole('button', { name: 'Ask to read it together' }).waitFor();
    assert.equal(await room.of('leo').getByRole('button', { name: 'For everyone' }).count(), 0);
    await room.of('leo').getByRole('button', { name: 'Ask to read it together' }).click();
    await room.of('ana').getByText('Wants to open').waitFor();
    assert.equal(await room.of('minh').getByText('Wants to open').count(), 0);
    await room.of('ana').getByRole('button', { name: 'Open it' }).click();
    for (const id of ['ana', 'minh']) await room.hasTitle(id, await room.title('leo'));
    // Leo opened this one, so the next one is up to him too. Ana is at the shelf again, and stays there.
    await room.of('ana').getByRole('button', { name: 'Back to the books' }).click();
    await room.swapTo('leo', 'languages.pdf');
    await room.hasTitle('minh', await room.title('leo'));
    await room.page.waitForTimeout(500);
    await room.of('ana').getByRole('button', { name: 'Read with the room' }).click();
    await room.hasTitle('ana', await room.title('leo'));
    await room.done();
  });

  it('keeps the book that a friend agreed to while the host has put the app away', async () => {
    const room = await Room.open('ana,minh,yusuf', '&delay=300');
    await room.openFree('ana', 'The Happy Prince');
    for (const id of ['minh', 'yusuf']) await room.isOn(id, 1);
    await room.of('ana').getByRole('button', { name: 'Back to the books' }).click();
    await room.page.evaluate(() => (window as any).room.minimize('ana'));
    await room.of('minh').locator('.turn-bar.mine').waitFor();
    await room.page.waitForTimeout(700);
    await room.dropFile('yusuf', 'two-columns.pdf');
    await room.of('yusuf').getByRole('button', { name: 'Ask to read it together' }).click();
    await room.of('minh').getByRole('button', { name: 'Open it' }).click();
    const title = await room.title('yusuf');
    await room.hasTitle('minh', title);
    await room.page.waitForTimeout(3000);
    for (const id of ['minh', 'yusuf']) await room.hasTitle(id, title);
    await room.done();
  });

  it('brings two friends together who opened books at the same moment without a host', async () => {
    const room = await Room.open('ana,minh,yusuf', '&delay=300');
    await room.openFree('ana', 'The Happy Prince');
    for (const id of ['minh', 'yusuf']) await room.isOn(id, 1);
    await room.leave('ana');
    // Yusuf reads alone for a moment. When Minh is back, Yusuf has not heard yet that Minh is in the old book again.
    await room.of('yusuf').getByRole('button', { name: 'Back to the books' }).click();
    await room.leave('minh');
    await room.join('minh');
    await room.of('yusuf').evaluate(() => {
      [...document.querySelectorAll<HTMLElement>('.shelf button')]
        .find((one) => one.textContent?.includes('Aesop'))!
        .click();
    });
    await room.agree();
    await room.done();
  });

  it('starts from the page of whoever reads on alone, also when somebody else is at the shelf', async () => {
    const room = await Room.open('ana,yusuf,minh');
    await room.openFree('ana', 'The Happy Prince');
    for (const id of ['minh', 'yusuf']) await room.isOn(id, 1);
    await room.of('yusuf').getByRole('button', { name: 'Back to the books' }).click();
    await room.leave('ana');
    await room.key('minh', 'ArrowRight', 5);
    await room.isOn('minh', 6);
    await room.of('yusuf').getByRole('button', { name: 'Read with the room' }).click();
    await room.isOn('yusuf', 6);
    await room.of('yusuf').getByRole('button', { name: 'I’ll read' }).click();
    await room.of('yusuf').locator('.turn-bar.mine').waitFor();
    await room.isOn('minh', 6);
    await room.done();
  });

  it('leaves the page of whoever reads aloud where it is when somebody points at a line', async () => {
    const room = await Room.open('ana,minh,leo');
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('leo', 1);
    await room.key('ana', 'ArrowRight', 4);
    for (const id of ['minh', 'leo']) await room.isOn(id, 5);
    for (const id of ['ana', 'minh']) {
      await room.page
        .locator(`iframe[name="${id}"]`)
        .evaluate((frame) => (frame.style.height = '330px'));
      await room.lookAround(id);
      await room.of(id).evaluate(() => {
        for (
          let one = document.querySelector('.panel:not([inert]) .paper');
          one;
          one = one.parentElement
        )
          one.scrollTop = 9999;
      });
    }
    const isHigh = (id: string) =>
      room
        .of(id)
        .evaluate(
          () =>
            document.querySelector('.panel:not([inert]) .paper')!.getBoundingClientRect().top > -60,
        );
    assert.deepEqual([await isHigh('ana'), await isHigh('minh')], [false, false]);
    await room.drag('leo', [0.15, 0.2], [0.5, 0.2]);
    for (const id of ['ana', 'minh']) await room.of(id).locator('.finger-face').waitFor();
    await room.page.waitForTimeout(700);
    assert.deepEqual(
      [await isHigh('ana'), await isHigh('minh')],
      [false, true],
      'whoever listens is taken along',
    );
    await room.done();
  });

  it('gives the turn to nobody who asks at the last moment', async () => {
    const room = await Room.open('ana,minh');
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('minh', 1);
    await room.of('minh').getByRole('button', { name: 'Ask to read' }).click();
    // Ana’s finger was on its way to the list.
    await room.of('ana').waitForFunction(() => {
      if (!document.querySelector('.turn-bar')?.textContent?.includes('Wants to read next'))
        return false;
      document.querySelector<HTMLElement>('.turn-bar .primary')!.click();
      return true;
    });
    await room.of('ana').locator('.people').waitFor();
    await room.of('ana').locator('.turn-bar.mine').waitFor();
    await room.done();
  });

  it('keeps the rows of the list of people in their place, and blocks once with a double tap', async () => {
    const room = await Room.open('ana,minh,yusuf,leo');
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('leo', 1);
    await room.of('ana').getByRole('button', { name: 'People reading' }).click();
    await room.lookAround('ana');
    const rowOfLeo = room.of('ana').locator('.people li').nth(2);
    // In his own frame, because the window with all the frames may scroll.
    const height = () => rowOfLeo.evaluate((row) => row.getBoundingClientRect().top);
    const before = await height();
    await room.of('leo').getByRole('button', { name: 'Ask to read' }).click();
    await rowOfLeo.getByText('Wants to read').waitFor();
    assert.equal(await height(), before);
    await room.doubleTap('ana', 'Block');
    await room.of('minh').getByText('You can only read along now').waitFor();
    assert.equal(await room.of('ana').getByRole('button', { name: 'Unblock' }).count(), 1);
    assert.equal(
      await room.of('ana').locator('.notice').count(),
      0,
      'the row says it, and a message would cover others',
    );
    await room.done();
  });

  it('lets the host block someone who opened a book and left', async () => {
    const room = await Room.open('ana,minh,leo');
    await room.openFree('leo', 'The Happy Prince');
    for (const id of ['ana', 'minh']) await room.isOn(id, 1);
    await room.leave('leo');
    await room.inPeople('ana', 'I’ll read');
    await room.of('ana').getByRole('button', { name: 'People reading' }).click();
    await room.lookAround('ana');
    await room
      .of('ana')
      .locator('.people li', { hasText: 'Left, but opened this book' })
      .getByRole('button', { name: 'Block' })
      .click();
    await room.join('leo');
    await room.isOn('leo', 1);
    await room.of('leo').getByText('Reading aloud').waitFor();
    for (const name of ['I’ll read', 'Ask to read'])
      assert.equal(await room.of('leo').getByRole('button', { name }).count(), 0);
    await room.done();
  });

  it('gives the room to nobody who was blocked and waits there alone', async () => {
    const room = await Room.open('ana,leo');
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('leo', 1);
    await room.inPeople('ana', 'Block');
    await room.of('leo').getByText('You can only read along now').waitFor();
    await room.leave('ana');
    await room.leave('leo');
    await room.join('leo');
    await room.openFree('leo', 'Aesop’s Fables');
    await room.join('ana', 'OWNER');
    await room.page.waitForTimeout(1500);
    assert.equal(await room.of('ana').locator('.rail').count(), 0);
    await room.openFree('ana', 'The Happy Prince');
    await room.hasTitle('leo', 'The Happy Prince');
    await room.done();
  });

  it('blocks someone in the very moment in which they open a book', async () => {
    const room = await Room.open('ana,leo,minh', '&delay=500');
    await room.openFree('leo', 'The Happy Prince');
    for (const id of ['ana', 'minh']) await room.isOn(id, 1);
    // Until Leo has heard that they came along.
    await room.page.waitForTimeout(1500);
    await room.of('ana').getByRole('button', { name: 'People reading' }).click();
    await room.of('leo').getByRole('button', { name: 'Back to the books' }).click();
    await room.of('leo').getByRole('button', { name: 'Aesop’s Fables' }).click();
    await room.of('leo').getByRole('button', { name: 'For everyone' }).waitFor();
    await room.lookAround('ana');
    const press = (id: string, name: string, row = '') =>
      room.of(id).evaluate(
        ([name, row]) => {
          const buttons = [...document.querySelectorAll('button')];
          buttons
            .find(
              (one) =>
                one.textContent?.startsWith(name) &&
                (row === '' || one.closest('li')?.matches(row)),
            )!
            .click();
        },
        [name, row],
      );
    await Promise.all([press('leo', 'For everyone'), press('ana', 'Block', ':first-child')]);
    await room.of('leo').getByText('You can only read along now').waitFor();
    await room.page.waitForTimeout(2500);
    const titles = [await room.title('ana'), await room.title('minh')];
    assert.deepEqual(titles, ['The Happy Prince', 'The Happy Prince']);
    await room.done();
  });

  it('puts a new highlight at the end of the open list, so the ✕ takes away the right one', async () => {
    const room = await Room.open('ana,minh');
    const table = await room.watchTable();
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('minh', 1);
    const { book } = await table();
    const send = (id: string, page: number) =>
      room.says('minh', 'ana', {
        type: 'marks',
        book: book.id,
        marks: [{ id, page, from: 0, to: 1, by: 'minh', text: id }],
      });
    await send('second', 5);
    await send('first', 4);
    await room.of('ana').getByRole('button', { name: 'Contents' }).click();
    await room.lookAround('ana');
    await room.of('ana').locator('.choice').getByRole('button', { name: 'Highlights' }).click();
    const rows = room.of('ana').locator('.row .row-mark');
    await rows.nth(1).waitFor();
    await send('new', 0);
    await rows.nth(2).waitFor();
    assert.deepEqual(await rows.allTextContents(), ['first', 'second', 'new']);
    await room.done();
  });

  it('says who opened another book while my own question was open', async () => {
    const room = await Room.open('ana,leo,minh');
    await room.openFree('leo', 'The Happy Prince');
    await room.isOn('ana', 1);
    await room.dropFile('ana', 'two-columns.pdf');
    await room.of('ana').getByRole('button', { name: 'For everyone' }).waitFor();
    await room.swapTo('leo', 'languages.pdf');
    await room.of('ana').locator('.notice').getByText('opened another book').waitFor();
    await room.hasTitle('ana', await room.title('leo'));
    await room.done();
  });

  it('shows a reaction beside the line, and tells the reader who is lost', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('yusuf', 1);
    await room.isOn('minh', 1);
    await room.key('ana', 'ArrowRight', 3);
    await room.isOn('minh', 4);
    await room.isOn('yusuf', 4);
    await room.drag('minh', [0.15, 0.3], [0.5, 0.34]);
    await room.of('minh').getByRole('button', { name: 'I don’t understand' }).click();
    await room.of('minh').locator('.marks .mood', { hasText: '❓' }).waitFor();
    // The others see it on the face of whoever reacted, and later alone.
    await room.of('yusuf').locator('.finger-face .face-mood', { hasText: '❓' }).waitFor();
    await room.of('ana').getByText('doesn’t understand a line').waitFor();
    assert.equal(await room.of('yusuf').getByText('doesn’t understand').count(), 0);
    assert.equal(
      await room.of('yusuf').locator('.stroke.kept').count(),
      0,
      'a reaction is no highlight',
    );
    await room.of('yusuf').locator('.marks .mood', { hasText: '❓' }).waitFor();
    // The host may take anything away for everyone.
    await room.of('ana').getByRole('button', { name: 'Contents' }).click();
    await room.lookAround('ana');
    await room.of('ana').locator('.choice').getByRole('button', { name: 'Highlights' }).click();
    await room.of('ana').getByRole('button', { name: 'Remove this reaction' }).click();
    for (const id of ['minh', 'yusuf'])
      await room.of(id).locator('.stroke.moody').first().waitFor({ state: 'detached' });
    await room.done();
  });

  it('keeps the meaning of a word open when the reader turns the page', async () => {
    const room = await Room.open('ana,minh');
    await room.page.route('**/*.wiktionary.org/**', (route) =>
      route.fulfill({
        json: {
          en: [
            {
              partOfSpeech: 'Noun',
              language: 'English',
              definitions: [{ definition: 'A tall stone post.' }],
            },
          ],
        },
        headers: { 'access-control-allow-origin': '*' },
      }),
    );
    const size = (width: number, height: number) =>
      room.page.locator('iframe[name="minh"]').evaluate(
        (frame, [width, height]) => {
          frame.style.width = `${width}px`;
          frame.style.height = `${height}px`;
        },
        [width, height],
      );
    await size(1180, 720);
    await room.openFree('ana', 'The Happy Prince');
    await room.key('ana', 'ArrowRight', 3);
    await room.isOn('minh', 4);
    // The words of a page are ready a moment after its picture.
    await room.lookAround('minh');
    const box = (await room.of('minh').locator('.panel:not([inert]) .paper').boundingBox())!;
    await room.page.mouse.click(box.x + box.width * 0.4, box.y + box.height * 0.4);
    const card = room.of('minh').locator('.word-card');
    await card.getByText('A tall stone post.').waitFor();
    assert.equal(await card.getByRole('button', { name: 'Highlight for everyone' }).count(), 1);
    await room.key('ana', 'ArrowRight');
    await room.isOn('minh', 5);
    assert.equal(await card.count(), 1);
    // The word is gone with its page, but the card still finds a place when the window gets smaller.
    await size(1046, 375);
    await room.lookAround('minh');
    const meaning = await card
      .getByText('A tall stone post.')
      .evaluate((one) => one.getBoundingClientRect().toJSON());
    assert.ok(meaning.right < 1046 && meaning.bottom < 375, JSON.stringify(meaning));
    await room.key('minh', 'ArrowRight');
    await room.isOn('minh', 6);
    assert.equal(await card.count(), 0);
    await room.done();
  });

  it('counts a double tap once, whatever comes up under the finger', async () => {
    const room = await Room.open('ana,minh,yusuf');
    // Ana has a phone: the list of people comes up right where "Pass the turn" was.
    await room.openFree('ana', 'The Happy Prince');
    await room.of('yusuf').locator('.turn-bar').waitFor();
    await room.doubleTap('ana', 'Pass the turn', 450);
    await room.of('ana').locator('.turn-bar.mine').waitFor();
    assert.equal(await room.of('ana').locator('.sheet').count(), 1);
    // Minh has a laptop: a second click beside the list would close it again.
    await room.doubleTap('minh', 'Contents');
    assert.equal(await room.of('minh').locator('.sheet').count(), 1);
    await room.done();
  });

  it('opens a book for people who double tap its cover', async () => {
    const room = await Room.open('ana');
    await room.slowBooks(900);
    const ana = room.of('ana');
    // The cover stands where "Cancel" comes up while the book opens.
    await ana.evaluate(() => {
      const cover = [...document.querySelectorAll<HTMLElement>('.book')].find((one) =>
        one.textContent?.includes('Aesop'),
      )!;
      const { width, height } = cover.getBoundingClientRect();
      const [left, top] = [(innerWidth - width) / 2, (innerHeight - height) / 2 + 40];
      cover.style.cssText = `position: fixed; z-index: 1; width: ${width}px; left: ${left}px; top: ${top}px`;
    });
    await room.doubleTap('ana', 'Aesop');
    await room.hasTitle('ana', 'Aesop');
    await room.done();
  });

  it('asks before a private PDF closes for everyone', async () => {
    const room = await Room.open('ana,minh');
    await room.openFile('ana', 'two-columns.pdf');
    await room.of('minh').locator(picture).waitFor();
    await room.of('ana').getByRole('button', { name: 'Back to the books' }).click();
    await room.of('ana').getByRole('button', { name: 'Keep reading' }).click();
    await room.isOn('ana', 1);
    await room.isOn('minh', 1);
    await room.inPeople('ana', 'Read alone');
    await room.of('ana').getByRole('button', { name: 'Stop for everyone' }).click();
    await room.of('minh').getByText('closed the book').waitFor();
    await room.of('minh').getByRole('heading', { name: 'Open a book, read it together' }).waitFor();
    await room.isOn('ana', 1);
    await room.done();
  });

  it('lets one person read a free book alone and come back, without stopping the others', async () => {
    const room = await Room.open('ana,minh');
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('minh', 1);
    await room.inPeople('ana', 'Read alone');
    await room.of('minh').getByText('It’s your turn to read').waitFor();
    await room.key('minh', 'ArrowRight', 2);
    await room.isOn('minh', 3);
    await room.isOn('ana', 1);
    // By mistake: the notice brings her back, and it is her turn again. The news of his page is on its way for a moment.
    await room.page.waitForTimeout(500);
    await room
      .of('ana')
      .locator('.notice', { hasText: 'You read alone now.' })
      .getByRole('button', { name: 'Undo' })
      .click();
    await room.isOn('ana', 3);
    await room.of('ana').getByRole('button', { name: 'Pass the turn' }).waitFor();
    await room.of('minh').getByRole('button', { name: 'Ask to read' }).waitFor();
    await room.inPeople('ana', 'Read alone');
    await room
      .of('minh')
      .getByRole('button', { name: 'Ask to read' })
      .waitFor({ state: 'detached' });
    await room.key('minh', 'ArrowRight');
    await room.isOn('minh', 4);
    await room.isOn('ana', 3);
    await room.inPeople('ana', 'Read with the room');
    await room.isOn('ana', 4);
    await room.key('minh', 'ArrowRight');
    await room.isOn('ana', 5);
    await room.done();
  });

  it('gives a late joiner the page and the highlights at once', async () => {
    const room = await Room.open('ana,minh');
    await room.openFile('ana', 'two-columns.pdf');
    await room.of('ana').locator(picture).waitFor();
    await room.key('ana', 'ArrowRight');
    await room.isOn('minh', 2);
    await room.drag('ana', [0.12, 0.2], [0.4, 0.24]);
    await room.of('minh').locator('.stroke.live').first().waitFor();
    await room.of('ana').getByRole('button', { name: 'Keep highlight' }).click();
    await room.of('minh').locator('.stroke.kept').first().waitFor();
    await room.join('yusuf');
    await room.isOn('yusuf', 2);
    await room.of('yusuf').locator('.stroke.kept').first().waitFor();
    await room.of('yusuf').locator(picture).waitFor();
    await room.done();
  });

  it('goes on when the person who opened the PDF leaves and comes back', async () => {
    const context = await browser.newContext();
    const room = await Room.open('ana,minh,yusuf', '&size=phone', context);
    await room.openFile('ana', 'two-columns.pdf');
    await room.of('minh').locator(picture).waitFor();
    await room.page.waitForTimeout(1200);
    await room.leave('ana');
    await room.of('minh').getByText('left with the book').waitFor();
    assert.equal(await room.of('minh').locator(picture).count(), 1, 'the page stays readable');
    // Leo comes while she is away, and asks for the pages before her PDF is open again.
    await room.join('leo');
    await room.of('leo').getByRole('heading', { level: 1 }).waitFor();
    await room.page.waitForTimeout(500);
    await room.join('ana');
    await room.of('ana').locator(picture).waitFor();
    await room.of('leo').locator(picture).waitFor();
    await room.key('ana', 'ArrowRight');
    await room.key('ana', 'ArrowRight');
    await room.isOn('ana', 3);
    await room.isOn('minh', 3);
    await room.of('minh').locator(picture).waitFor();
    await room.done();
    await context.close();
  });

  it('says in a low window that a page never came, when the owner of the PDF has left', async () => {
    const room = await Room.open('ana,minh');
    await room.page
      .locator('iframe[name="minh"]')
      .evaluate((frame) => (frame.style.height = '330px'));
    await room.openFile('ana', 'two-columns.pdf');
    const minh = room.of('minh');
    await minh.locator(picture).waitFor();
    await room.leave('ana');
    await minh.getByText('owner left with the book').waitFor();
    await room.key('minh', 'ArrowRight', 4);
    const words = minh.locator('.panel:not([inert]) .page-gone');
    await words.waitFor();
    await room.page.waitForTimeout(500);
    const bottom = await words.evaluate((one) => {
      const range = document.createRange();
      range.selectNodeContents(one);
      return range.getBoundingClientRect().bottom;
    });
    assert.ok(bottom < 260, `the words end at ${bottom}`);
    await room.done();
  });

  it('goes on from the page of whoever read on alone', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('minh', 1);
    await room.isOn('yusuf', 1);
    await room.leave('ana');
    await room.of('minh').getByText('Nobody is reading aloud').waitFor();
    await room.key('minh', 'ArrowRight', 5);
    await room.key('yusuf', 'ArrowRight', 2);
    await room.isOn('yusuf', 3);
    await room
      .of('yusuf')
      .getByRole('button', { name: 'Go to page 6, where this person is' })
      .waitFor();
    await room.leave('yusuf');
    await room.of('minh').locator('.turn-bar').waitFor({ state: 'detached' });
    await room.key('minh', 'ArrowRight', 2);
    await room.isOn('minh', 8);
    await room.join('ana');
    await room.isOn('ana', 8);
    await room.isOn('minh', 8);
    await room.done();
  });

  it('lets my own book take the place of a PDF whose owner is gone', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFile('ana', 'two-columns.pdf');
    await room.of('minh').locator(picture).waitFor();
    await room.of('yusuf').locator(picture).waitFor();
    await room.dropFile('yusuf', 'arabic.pdf');
    await room.of('yusuf').getByRole('button', { name: 'Only for me' }).click();
    await room.leave('ana');
    await room.of('minh').getByText('left with the book').waitFor();
    await room.inPeople('yusuf', 'Read together');
    await room.hasTitle('minh', await room.title('yusuf'));
    await room.of('minh').locator(picture).waitFor();
    await room.done();
  });

  it('catches up after a short break of the line', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('minh', 1);
    const canHear = (isThere: boolean) =>
      room.page.evaluate(
        (ready) => ((window as any).room.people.get('minh').ready = ready),
        isThere,
      );
    await room.of('yusuf').getByRole('button', { name: 'Ask to read' }).click();
    await room.of('ana').locator('.turn-bar.mine').getByText('Wants to read next').waitFor();
    await canHear(false);
    await room.passTurn('ana');
    await room.of('yusuf').locator('.turn-bar.mine').waitFor();
    await room.page.waitForTimeout(300);
    await canHear(true);
    await room.key('yusuf', 'ArrowRight');
    await room.isOn('minh', 2);
    await room.done();
  });

  it('brings people back to where they were when their app starts again', async () => {
    const room = await Room.open('ana,minh,yusuf,priya', '&size=phone');
    await room.openFree('ana', 'The Happy Prince');
    for (const id of ['minh', 'yusuf', 'priya']) await room.isOn(id, 1);
    await room.of('minh').getByRole('button', { name: 'Back to the books' }).click();
    await room.inPeople('priya', 'Read alone');
    await room.of('yusuf').getByRole('button', { name: 'Ask to read' }).click();
    await room.of('ana').locator('.turn-bar.mine').getByText('Wants to read next').waitFor();
    // Free4Talk does this whenever a guest looks at someone's camera.
    for (const id of ['minh', 'priya', 'yusuf']) await room.leave(id);
    await room.key('ana', 'ArrowRight');
    await room.isOn('ana', 2);
    const before = (await room.sent()).length;
    for (const id of ['minh', 'priya', 'yusuf']) await room.join(id);
    await room.isOn('yusuf', 2);
    await room.page.waitForTimeout(500);
    // The table carries all the chapters, so nobody should get it again and again.
    const tables = (await room.sent())
      .slice(before)
      .filter((one) => one.from === 'ana' && one.to === 'yusuf' && one.type === 'table');
    assert.ok(tables.length <= 4, `Ana sent the table ${tables.length} times to Yusuf`);
    await room.of('yusuf').getByRole('button', { name: 'Waiting' }).waitFor();
    await room.of('ana').locator('.turn-bar.mine').getByText('Wants to read next').waitFor();
    for (const id of ['minh', 'priya']) {
      await room.of(id).getByRole('button', { name: 'Read with the room' }).waitFor();
      assert.equal(await room.of(id).locator('.rail').count(), 0, `${id} chose to be elsewhere`);
    }
    // A hand counts for one book only.
    await room.swapTo('ana', 'two-columns.pdf');
    await room.of('yusuf').locator(picture).waitFor();
    await room.of('yusuf').getByRole('button', { name: 'Ask to read' }).waitFor();
    await room.done();
  });

  it('lets the owner of the room close a book that a guest opened', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFile('minh', 'two-columns.pdf');
    await room.of('ana').locator(picture).waitFor();
    await room.of('yusuf').locator(picture).waitFor();
    await room.of('yusuf').getByRole('button', { name: 'People reading' }).click();
    await room.lookAround('yusuf');
    assert.equal(
      await room.of('yusuf').getByRole('button', { name: 'Close for everyone' }).count(),
      0,
    );
    await room.openFile('yusuf', 'languages.pdf');
    await room.of('yusuf').getByText('The room is reading').waitFor();
    await room.inPeople('ana', 'Close for everyone');
    await room.of('yusuf').getByText('closed the book.').waitFor();
    assert.equal(
      await room.of('yusuf').getByText('The room is reading').count(),
      0,
      'nothing is left to ask',
    );
    for (const id of ['ana', 'yusuf'])
      await room.of(id).getByRole('heading', { name: 'Open a book, read it together' }).waitFor();
    await room.of('minh').getByText('stopped reading together. You can go on alone.').waitFor();
    await room.page.waitForTimeout(500);
    await room.isOn('minh', 1);
    assert.equal(await room.of('ana').locator('.rail').count(), 0, 'it stays closed');
    await room.done();
  });

  it('lets anyone read on when the reader of a free book leaves', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('yusuf', 1);
    await room.leave('ana');
    await room.of('minh').getByRole('button', { name: 'I’ll read' }).click();
    await room.of('minh').locator('.turn-bar.mine').waitFor();
    await room.key('minh', 'ArrowRight');
    await room.isOn('yusuf', 2);
    await room.done();
  });

  it('agrees on one book when two people open one in the same moment', async () => {
    const room = await Room.open('ana,minh', '&delay=300');
    await Promise.all([
      room.openFree('ana', 'The Happy Prince'),
      room.openFree('minh', 'Aesop’s Fables'),
    ]);
    await room.page.waitForTimeout(2500);
    const titles = await Promise.all(
      ['ana', 'minh'].map((id) => room.of(id).locator('.top-bar h1').textContent()),
    );
    assert.equal(titles[0], titles[1]);
    await room.key('ana', 'ArrowRight');
    await room.done();
  });

  it('asks before a second book replaces the first', async () => {
    const room = await Room.open('ana,minh');
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('minh', 1);
    await room.of('minh').getByRole('button', { name: 'Back to the books' }).click();
    await room.of('minh').getByRole('button', { name: 'Aesop’s Fables' }).click();
    await room.of('minh').getByText('The room is reading The Happy Prince').waitFor();
    assert.equal(
      await room.of('minh').getByText('For everyone').count(),
      0,
      'a listener cannot take the book away',
    );
    await room.of('minh').getByRole('button', { name: 'Only for me' }).click();
    await room.isOn('minh', 1);
    await room.key('minh', 'ArrowRight');
    await room.isOn('minh', 2);
    await room.isOn('ana', 1);
    await room.done();
  });

  it('asks about a PDF that was still being picked when the room opened a book', async () => {
    const room = await Room.open('ana,minh');
    const picking = room.page.waitForEvent('filechooser');
    await room.of('minh').getByRole('button', { name: 'Open a PDF' }).click();
    const fileWindow = await picking;
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('minh', 1);
    await fileWindow.setFiles(join(pdfs, 'two-columns.pdf'));
    await room.of('minh').getByText('The room is reading The Happy Prince').waitFor();
    await room.done();
  });

  it('starts a newcomer on the room’s page, and never moves the room to theirs', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('minh', 1);
    await room.inPeople('ana', 'Choose');
    await room.of('minh').locator('.turn-bar.mine').waitFor();
    await room.key('minh', 'ArrowRight', 11);
    await room.isOn('yusuf', 12);
    // Ana opened the book and Minh reads. Both leave, so the turn belongs to nobody.
    await room.leave('ana');
    await room.leave('minh');
    await room.join('leo');
    await room.of('yusuf').getByText('Nobody is reading aloud').waitFor();
    await room.isOn('leo', 12);
    await room.isOn('yusuf', 12);
    await room.of('leo').getByRole('button', { name: 'I’ll read' }).click();
    await room.key('leo', 'ArrowRight');
    await room.isOn('yusuf', 13);
    await room.done();
  });

  it('goes on from the same page when the reader drops out and returns', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('minh', 1);
    await room.key('ana', 'ArrowRight', 6);
    await room.isOn('yusuf', 7);
    await room.leave('ana');
    await room.of('minh').getByText('Nobody is reading aloud').waitFor();
    await room.join('ana');
    await room.isOn('ana', 7);
    await room.of('ana').locator('.turn-bar.mine').waitFor();
    await room.isOn('minh', 7);
    await room.key('ana', 'ArrowRight');
    await room.isOn('minh', 8);
    await room.done();
  });

  it('lets the turn go on from the room’s page, wherever the next reader was', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('minh', 1);
    await room.key('ana', 'ArrowRight', 2);
    await room.isOn('minh', 3);
    await room.key('minh', 'ArrowRight', 5);
    await room.isOn('minh', 8);
    await room.inPeople('ana', 'Choose');
    await room.of('minh').locator('.turn-bar.mine').waitFor();
    await room.isOn('minh', 3);
    await room.isOn('yusuf', 3);
    await room.isOn('ana', 3);
    // Ana looks ahead. When Minh goes, the turn falls back to Ana, on the room's page.
    await room.key('ana', 'ArrowRight', 4);
    await room.isOn('ana', 7);
    await room.leave('minh');
    await room.of('ana').getByText('The reader left. It’s your turn to read.').waitFor();
    await room.isOn('ana', 3);
    await room.isOn('yusuf', 3);
    await room.done();
  });

  it('never waits for a reader who is not in the book', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('minh', 1);
    await room.isOn('yusuf', 1);
    // The turn moves on when the reader goes to the shelf.
    await room.of('ana').getByRole('button', { name: 'Back to the books' }).click();
    await room.of('minh').locator('.turn-bar.mine').waitFor();
    await room.key('minh', 'ArrowRight');
    await room.isOn('yusuf', 2);
    // Someone who is left alone needs no turns.
    await room.leave('minh');
    await room.of('yusuf').locator('.turn-bar').waitFor({ state: 'detached' });
    await room.key('yusuf', 'ArrowRight');
    await room.isOn('yusuf', 3);
    await room.done();
  });

  it('shows the new PDF when one takes the place of another on the same page number', async () => {
    const room = await Room.open('ana,minh');
    await room.openFile('ana', 'two-columns.pdf');
    await room.of('minh').locator(picture).waitFor();
    await room.of('ana').getByRole('button', { name: 'Back to the books' }).click();
    await room.of('ana').getByRole('button', { name: 'Stop for everyone' }).click();
    await room.openFile('ana', 'languages.pdf');
    await room.of('minh').locator(picture).waitFor();
    // And once more, straight from one PDF to the next.
    await room.swapTo('ana', 'arabic.pdf');
    await room.of('minh').getByText('opened another book.').waitFor();
    await room.hasTitle('minh', await room.title('ana'));
    await room.of('minh').locator(picture).waitFor();
    await room.done();
  });

  it('keeps everyone on the newest book when books change quickly', async () => {
    const room = await Room.open('ana,minh,yusuf', '&delay=200');
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('minh', 1);
    for (const file of ['two-columns.pdf', 'languages.pdf', 'arabic.pdf'])
      await room.swapTo('ana', file);
    for (const id of ['minh', 'yusuf']) {
      await room.hasTitle(id, await room.title('ana'));
      await room.of(id).locator(picture).waitFor();
    }
    await room.done();
  });

  it('goes along to the next book when the one before was closed on the way', async () => {
    const room = await Room.open('ana,minh');
    await room.openFree('ana', 'The Happy Prince');
    await room.of('ana').locator('.turn-bar').waitFor();
    const back = room.of('ana').getByRole('button', { name: 'Back to the books' });
    await back.click();
    await room.of('ana').getByRole('button', { name: 'Aesop’s Fables' }).first().click();
    const share = room.of('ana').getByRole('button', { name: 'For everyone' });
    await share.waitFor();
    // Ana has the book now. It takes long to come to Minh, so she closes it in time, on a busy computer too.
    await room.slowBooks(8000);
    await share.click();
    await room.hasTitle('ana', 'Aesop');
    await room.of('minh').getByText('Opening Aesop').waitFor();
    await back.click();
    await room.of('minh').getByText('closed the book').waitFor();
    await room.page.unroute('**/books/*.pdf');
    await room.openFree('ana', 'The Gift of the Magi');
    await room.hasTitle('minh', 'The Gift of the Magi');
    await room.done();
  });

  it('does not offer to read alone while the others need my PDF', async () => {
    const room = await Room.open('ana,minh');
    await room.openFile('ana', 'two-columns.pdf');
    await room.of('minh').locator(picture).waitFor();
    await room.dropFile('ana', 'languages.pdf');
    await room.of('ana').getByText('the others can’t read on without you').waitFor();
    assert.equal(await room.of('ana').getByRole('button', { name: 'Only for me' }).count(), 0);
    await room.of('ana').getByRole('button', { name: 'Cancel' }).click();
    await room.key('ana', 'ArrowRight');
    await room.isOn('minh', 2);
    await room.of('minh').locator(picture).waitFor();
    await room.done();
  });

  it('stops opening a book when the person cancels', async () => {
    const room = await Room.open('ana,minh');
    await room.slowBooks(4000);
    await room.of('ana').getByRole('button', { name: 'The Happy Prince' }).first().click();
    await room.of('ana').getByText('Opening The Happy Prince').waitFor();
    await room.of('ana').getByRole('button', { name: 'Cancel' }).click();
    await room.of('ana').getByRole('heading', { name: 'Open a book, read it together' }).waitFor();
    await room.of('ana').getByRole('button', { name: 'Aesop’s Fables' }).first().click();
    await room.of('ana').getByText('Opening Aesop').waitFor();
    await room.key('ana', 'Escape');
    await room.page.waitForTimeout(4500);
    assert.equal(
      await room.of('ana').locator('.rail').count(),
      0,
      'a book that comes late stays closed',
    );
    assert.equal(await room.of('minh').locator('.rail').count(), 0);
    await room.done();
  });

  it('waits for the shelf before a book opens, so highlights are never lost', async () => {
    const context = await browser.newContext();
    const first = await Room.open('ana', '', context);
    await first.openFree('ana', 'The Happy Prince');
    await first.key('ana', 'ArrowRight', 3);
    await first.isOn('ana', 4);
    await first.drag('ana', [0.15, 0.3], [0.5, 0.34]);
    await first.of('ana').getByRole('button', { name: 'Keep highlight' }).click();
    await first.of('ana').locator('.stroke.kept').first().waitFor();
    await first.page.waitForTimeout(500);
    await first.done();

    const again = await Room.open('ana', '', context, slowDownShelf);
    await again.of('ana').getByRole('button', { name: 'The Happy Prince' }).last().click();
    await again.isOn('ana', 4);
    await again.of('ana').locator('.stroke.kept').first().waitFor();
    await again.done();
    await context.close();
  });

  it('keeps the highlights from another tab with the same book', async () => {
    const context = await browser.newContext();
    const old = await Room.open('ana', '', context);
    await old.openFree('ana', 'The Happy Prince');
    await old.key('ana', 'ArrowRight', 3);
    await old.isOn('ana', 4);
    await old.page.waitForTimeout(600);
    const other = await Room.open('ana', '', context);
    await other.openFree('ana', 'The Happy Prince');
    await other.isOn('ana', 4);
    await other.drag('ana', [0.15, 0.3], [0.5, 0.34]);
    await other.of('ana').getByRole('button', { name: 'Keep highlight' }).click();
    await other.page.waitForTimeout(600);
    await other.done();
    await old.key('ana', 'ArrowRight');
    await old.isOn('ana', 5);
    await old.key('ana', 'ArrowLeft');
    await old.isOn('ana', 4);
    await old.of('ana').locator('.stroke.kept').first().waitFor();
    await old.done();
    await context.close();
  });

  it('never shares highlights from an earlier day', async () => {
    const context = await browser.newContext();
    const alone = await Room.open('ana', '', context);
    await alone.openFree('ana', 'The Happy Prince');
    await alone.key('ana', 'ArrowRight', 3);
    await alone.isOn('ana', 4);
    await alone.drag('ana', [0.15, 0.3], [0.5, 0.34]);
    await alone.of('ana').getByRole('button', { name: 'Keep highlight' }).click();
    await alone.page.waitForTimeout(600);
    await alone.done();

    const room = await Room.open('ana,minh', '', context);
    const strokes = (id: string) => room.of(id).locator('.stroke.kept').count();
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('minh', 4);
    await room.of('ana').locator('.stroke.kept').first().waitFor();
    await room.join('yusuf');
    await room.isOn('yusuf', 4);
    await room.page.waitForTimeout(500);
    assert.equal((await room.sent()).filter((one) => one.type === 'marks').length, 0);
    // One that she makes while they read together is for everyone, also for those who come later.
    await room.drag('ana', [0.15, 0.6], [0.5, 0.64]);
    await room.of('ana').getByRole('button', { name: 'Keep highlight' }).click();
    await room.of('minh').locator('.stroke.kept').first().waitFor();
    await room.join('priya');
    await room.of('priya').locator('.stroke.kept').first().waitFor();
    assert.equal(await strokes('priya'), await strokes('minh'));
    assert.ok((await strokes('ana')) > (await strokes('minh')));
    await room.done();
    await context.close();
  });

  it('keeps my own place when I join others on an earlier page', async () => {
    const context = await browser.newContext();
    const alone = await Room.open('minh', '', context);
    await alone.openFree('minh', 'The Happy Prince');
    await alone.key('minh', 'ArrowRight', 9);
    await alone.isOn('minh', 10);
    await alone.page.waitForTimeout(600);
    await alone.done();

    const room = await Room.open('ana,minh', '', context);
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('minh', 1);
    await room.key('ana', 'ArrowRight', 2);
    await room.isOn('minh', 3);
    await room.of('minh').getByRole('button', { name: 'Back to the books' }).click();
    await room.of('minh').locator('.book-slot').getByText('Page 10 of').waitFor();
    await room.done();
    await context.close();
  });

  it('keeps my own place when the reader looks at the end for a moment', async () => {
    const context = await browser.newContext();
    const alone = await Room.open('minh', '', context);
    await alone.openFree('minh', 'The Happy Prince');
    await alone.key('minh', 'ArrowRight', 9);
    await alone.isOn('minh', 10);
    await alone.page.waitForTimeout(600);
    await alone.done();

    const room = await Room.open('ana,minh', '', context);
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('minh', 1);
    await room.key('ana', 'End');
    await room.isOn('minh', 97);
    await room.page.waitForTimeout(600);
    await room.key('ana', 'Home');
    await room.isOn('minh', 1);
    await room.page.waitForTimeout(600);
    await room.of('minh').getByRole('button', { name: 'Back to the books' }).click();
    await room.of('minh').locator('.book-slot').getByText('Page 10 of').waitFor();
    await room.done();
    await context.close();
  });

  it('never sends a private PDF again once its owner has stopped it', async () => {
    const room = await Room.open('ana,minh,yusuf');
    const table = await room.watchTable();
    await room.openFile('ana', 'two-columns.pdf');
    await room.of('minh').locator(picture).waitFor();
    const shared = await table();
    await room.of('ana').getByRole('button', { name: 'Back to the books' }).click();
    await room.of('ana').getByRole('button', { name: 'Stop for everyone' }).click();
    await room.of('minh').getByText('closed the book').waitFor();
    const before = (await room.sent()).length;
    const again = {
      ...shared,
      turn: 50,
      holder: 'nobody',
      reader: 'nobody',
      book: { ...shared.book, id: 'again' },
    };
    await room.says('yusuf', 'ana|minh', { type: 'table', table: again });
    await room.page.waitForTimeout(2000);
    const pieces = (await room.sent())
      .slice(before)
      .filter((one) => one.from === 'ana' && /text|picture/.test(one.type));
    assert.equal(pieces.length, 0);
    await room.done();
  });

  it('does not believe a highlight in somebody else’s name', async () => {
    const room = await Room.open('ana,minh,yusuf');
    const table = await room.watchTable();
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('yusuf', 1);
    await room.key('ana', 'ArrowRight', 3);
    await room.isOn('minh', 4);
    const { book } = await table();
    const mark = { page: 3, from: 0, to: 1, text: 'x' };
    await room.says('yusuf', 'minh', {
      type: 'marks',
      book: book.id,
      marks: [{ ...mark, id: 'false', by: 'ana' }],
    });
    await room.says('yusuf', 'minh', {
      type: 'marks',
      book: book.id,
      marks: [{ ...mark, id: 'true', from: 5, to: 6, by: 'yusuf' }],
    });
    await room.of('minh').locator('.stroke.kept').first().waitFor();
    assert.equal(await room.of('minh').locator('.stroke.kept').count(), 1);
    await room.done();
  });

  it('does not believe highlights that nobody made', async () => {
    const room = await Room.open('ana,minh,yusuf');
    const table = await room.watchTable();
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('minh', 1);
    await room.isOn('yusuf', 1);
    const { book } = await table();
    const marks = Array.from({ length: 400 }, (_, id) => ({
      id: `ghost ${id}`,
      page: 0,
      from: 0,
      to: 9,
      text: 'x',
      by: 'nobody',
    }));
    await room.says('minh', 'ana|yusuf', { type: 'marks', book: book.id, marks });
    // Nor in the name of the person it goes to.
    await room.says('minh', 'yusuf', {
      type: 'marks',
      book: book.id,
      marks: [{ ...marks[0], id: 'mine', by: 'yusuf' }],
    });
    await room.page.waitForTimeout(400);
    for (const id of ['ana', 'yusuf'])
      assert.equal(await room.of(id).locator('.stroke').count(), 0);
    await room.done();
  });

  it('brings back somebody who was sent far ahead in two steps', async () => {
    const room = await Room.open('ana,minh,yusuf');
    const table = await room.watchTable();
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('minh', 1);
    await room.isOn('yusuf', 1);
    const now = await table();
    const ahead = (turn: number, blocked = {}) => ({
      type: 'table',
      table: { ...now, turn: now.turn + turn, reader: 'minh', blocked },
    });
    await room.says('minh', 'yusuf', ahead(1e6));
    await room.says('minh', 'yusuf', ahead(1.9e6, { yusuf: null }));
    await room.page.waitForTimeout(300);
    await room.key('ana', 'ArrowRight');
    await room.isOn('yusuf', 2);
    await room.of('yusuf').getByRole('button', { name: 'Ask to read' }).waitFor();
    await room.done();
  });

  it('goes on after someone sent the highest number there is', async () => {
    const room = await Room.open('ana,minh,yusuf');
    const table = await room.watchTable();
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('minh', 1);
    await room.isOn('yusuf', 1);
    for (const turn of [1e9, 1e15])
      await room.says('yusuf', 'ana|minh', {
        type: 'table',
        table: { ...(await table()), turn, book: null },
      });
    await room.page.waitForTimeout(300);
    await room.leave('yusuf');
    await room.key('ana', 'ArrowRight');
    await room.isOn('minh', 2);
    await room.done();
  });

  it('takes “It’s your turn” away together with the turn', async () => {
    const room = await Room.open('ana,minh');
    await room.openFree('ana', 'The Happy Prince');
    await room.of('minh').getByRole('button', { name: 'Ask to read' }).click();
    await room.of('ana').locator('.turn-bar.mine').getByText('Wants to read').waitFor();
    await room.passTurn('ana');
    await room.of('minh').getByText('It’s your turn to read').waitFor();
    await room.lookAround('minh');
    await room.of('minh').getByRole('button', { name: 'Pass the turn' }).click();
    await room.lookAround('minh');
    await room
      .of('minh')
      .locator('.people')
      .getByRole('button', { name: 'Choose' })
      .first()
      .click();
    await room.of('ana').getByText('It’s your turn to read').waitFor();
    assert.equal(await room.of('minh').getByText('It’s your turn to read').count(), 0);
    await room.done();
  });

  it('lets only the person who made a highlight take it away', async () => {
    const room = await Room.open('ana,minh');
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('minh', 1);
    await room.key('ana', 'ArrowRight', 3);
    await room.isOn('minh', 4);
    await room.drag('ana', [0.15, 0.3], [0.5, 0.34]);
    await room.of('ana').getByRole('button', { name: 'Keep highlight' }).click();
    await room.of('minh').locator('.stroke.kept').first().waitFor();
    if (!builtApp) {
      await room.of('minh').evaluate(async () => {
        const { table, marks } = (await import('/src/state.ts' as string)).get();
        const data = { type: 'unmark', book: table.book.id, id: marks[0].id };
        window.parent.postMessage({ cmd: 'MESSAGE', protocol: 'TCP', to: 'ana', data }, '*');
      });
      await room.page.waitForTimeout(300);
      assert.ok((await room.of('ana').locator('.stroke.kept').count()) > 0);
    }
    await room.of('ana').getByRole('button', { name: 'Contents' }).click();
    await room.lookAround('ana');
    await room.of('ana').locator('.choice').getByRole('button', { name: 'Highlights' }).click();
    await room.of('ana').getByRole('button', { name: 'Remove this highlight' }).click();
    await room.of('minh').locator('.stroke.kept').first().waitFor({ state: 'detached' });
    await room.done();
  });

  it('gives a tap close under the slider to the page', async () => {
    const context = await browser.newContext({ hasTouch: true });
    const room = await Room.open('ana', '', context);
    await room.page
      .locator('iframe[name="ana"]')
      .evaluate((frame) => (frame.style.height = '330px'));
    await room.openFree('ana', 'The Happy Prince');
    await room.key('ana', 'ArrowRight', 2);
    await room.isOn('ana', 3);
    const box = (await room.of('ana').locator('.rail-touch').boundingBox())!;
    await room.page.touchscreen.tap(box.x + box.width / 2, box.y + box.height + 9);
    await room.page.waitForTimeout(600);
    await room.isOn('ana', 3);
    await room.done();
    await context.close();
  });

  it('puts the keyboard away with the first tap, and looks up a word with the next', async () => {
    const context = await browser.newContext({ hasTouch: true });
    const room = await Room.open('ana', '', context);
    const ana = room.of('ana');
    await room.openFree('ana', 'The Happy Prince');
    await room.key('ana', 'ArrowRight', 2);
    await room.isOn('ana', 3);
    const size = ana.getByLabel('Page size in percent');
    await size.tap();
    await size.pressSequentially('90');
    const paper = (await ana.locator('.panel:not([inert]) .paper').boundingBox())!;
    const tapWords = () =>
      room.page.touchscreen.tap(paper.x + paper.width * 0.4, paper.y + paper.height * 0.4);
    await tapWords();
    await room.page.waitForTimeout(400);
    assert.equal(await size.evaluate((field) => field === document.activeElement), false);
    assert.equal(await size.inputValue(), '90');
    assert.equal(await ana.locator('.word-card, .bars-off').count(), 0);
    await tapWords();
    await ana.locator('.word-card').waitFor();
    await room.done();
    await context.close();
  });

  it('makes a bookmark with a finger, and takes it away again', async () => {
    const context = await browser.newContext({ hasTouch: true });
    const room = await Room.open('ana', '', context);
    await room.openFree('ana', 'The Happy Prince');
    await room.key('ana', 'ArrowRight', 2);
    await room.isOn('ana', 3);
    const ribbon = room.of('ana').locator('.panel:not([inert]) .ribbon');
    await ribbon.tap();
    await room.of('ana').locator('.panel:not([inert]) .ribbon[aria-pressed="true"]').waitFor();
    assert.equal(await room.of('ana').locator('.bars-off, .word-card').count(), 0);
    await room.page.waitForTimeout(600);
    await ribbon.tap();
    await room.of('ana').locator('.panel:not([inert]) .ribbon[aria-pressed="false"]').waitFor();
    await room.done();
    await context.close();
  });

  it('lets go of a highlight when the reader turns the page under the finger', async () => {
    const room = await Room.open('ana,minh');
    await room.openFree('ana', 'The Happy Prince');
    await room.key('ana', 'ArrowRight', 2);
    await room.isOn('minh', 3);
    await room.lookAround('minh');
    const box = (await room.of('minh').locator('.panel:not([inert]) .paper').boundingBox())!;
    await room.page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3);
    await room.page.mouse.down();
    await room.page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.3, { steps: 8 });
    await room.of('minh').locator('.stroke.live').first().waitFor();
    await room.key('ana', 'ArrowRight');
    await room.isOn('minh', 4);
    await room.page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.3, { steps: 4 });
    await room.page.mouse.up();
    await room.page.waitForTimeout(300);
    assert.equal(await room.of('minh').locator('.stroke.live, .held-bar').count(), 0);
    await room.done();
  });

  it('stays on the page for keys behind a list and for a click on the page number', async () => {
    const room = await Room.open('ana,minh');
    await room.openFree('ana', 'The Happy Prince');
    await room.key('ana', 'ArrowRight', 2);
    await room.isOn('minh', 3);
    await room.of('ana').locator('.rail-count').click();
    await room.of('ana').getByRole('button', { name: 'Contents' }).click();
    await room.of('ana').locator('.sheet').waitFor();
    await room.key('ana', 'End');
    await room.key('ana', 'ArrowRight');
    await room.page.waitForTimeout(500);
    await room.isOn('ana', 3);
    await room.isOn('minh', 3);
    await room.done();
  });

  it('asks for the turn once with a double tap', async () => {
    const room = await Room.open('ana,minh');
    await room.openFree('ana', 'The Happy Prince');
    await room.of('minh').getByRole('button', { name: 'Ask to read' }).waitFor();
    await room.lookAround('minh');
    await room.doubleTap('minh', 'Ask to read');
    await room.of('minh').getByRole('button', { name: 'Waiting' }).waitFor();
    await room.done();
  });

  it('makes the page larger with small steps on a trackpad, around the pointer', async () => {
    const room = await Room.open('ana');
    await room.openFree('ana', 'The Happy Prince');
    await room.of('ana').locator(picture).waitFor();
    await room.lookAround('ana');
    const paper = room.of('ana').locator('.panel:not([inert]) .paper');
    const before = (await paper.boundingBox())!;
    const [x, y] = [before.x + before.width * 0.6, before.y + before.height * 0.4];
    await room.page.mouse.move(x, y);
    await room.of('ana').evaluate(
      ([clientX, clientY]) => {
        const target = document.elementFromPoint(clientX, clientY)!;
        const pinch = {
          deltaY: -2,
          ctrlKey: true,
          clientX,
          clientY,
          bubbles: true,
          cancelable: true,
        };
        for (let step = 0; step < 30; step += 1)
          target.dispatchEvent(new WheelEvent('wheel', pinch));
      },
      await room.inFrame('ana', x, y),
    );
    const after = (await paper.boundingBox())!;
    assert.ok(after.width > before.width * 1.5, `${before.width} to ${after.width}`);
    assert.ok(Math.abs((x - after.x) / after.width - 0.6) < 0.02);
    assert.ok(Math.abs((y - after.y) / after.height - 0.4) < 0.02);
    await room.done();
  });

  it('moves the word card out of the way when the phone is turned', async () => {
    const room = await Room.open('ana');
    await room.openFree('ana', 'The Happy Prince');
    await room.key('ana', 'ArrowRight', 2);
    await room.isOn('ana', 3);
    await room.lookAround('ana');
    const box = (await room.of('ana').locator('.panel:not([inert]) .paper').boundingBox())!;
    await room.page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.3);
    const card = room.of('ana').locator('.word-card');
    await card.waitFor();
    await room.page.locator('iframe[name="ana"]').evaluate((frame) => {
      frame.style.width = '700px';
      frame.style.height = '390px';
    });
    await room.of('ana').locator('.word-card.beside').waitFor();
    await room.lookAround('ana');
    const [over, word] = [
      (await card.boundingBox())!,
      (await room.of('ana').locator('.asked-word').boundingBox())!,
    ];
    assert.ok(
      over.x > word.x + word.width || over.x + over.width < word.x,
      JSON.stringify({ over, word }),
    );

    // A window that only gets wider moves the page, and the card goes along.
    for (const width of [1180, 1400]) {
      await room.page.locator('iframe[name="ana"]').evaluate((frame, width) => {
        frame.style.width = `${width}px`;
        frame.style.height = '720px';
      }, width);
      await room.lookAround('ana');
      const [beside, paper] = [
        (await card.boundingBox())!,
        (await room.of('ana').locator('.panel:not([inert]) .paper').boundingBox())!,
      ];
      assert.ok(beside.x > paper.x + paper.width, JSON.stringify({ width, beside, paper }));
    }
    await room.done();
  });

  it('reads highlighted words aloud until they are let go', async () => {
    const room = await Room.open('ana');
    await room.openFree('ana', 'The Happy Prince');
    await room.key('ana', 'ArrowRight', 2);
    await room.isOn('ana', 3);
    const ana = room.of('ana');
    await ana.evaluate(() => {
      (window as any).isTalking = false;
      speechSynthesis.speak = (speech) => {
        (window as any).isTalking = true;
        speech.onstart?.(new Event('start') as SpeechSynthesisEvent);
      };
      speechSynthesis.cancel = () => ((window as any).isTalking = false);
    });
    const isTalking = () => ana.evaluate(() => (window as any).isTalking);
    await room.drag('ana', [0.3, 0.3], [0.6, 0.35]);
    await ana.getByRole('button', { name: 'Hear it' }).click();
    // A quicker second click counts as a double tap.
    await room.page.waitForTimeout(600);
    await ana.getByRole('button', { name: 'Stop' }).click();
    assert.equal(await isTalking(), false);
    await room.page.waitForTimeout(600);
    await ana.getByRole('button', { name: 'Hear it' }).click();
    await ana.getByRole('button', { name: 'Stop' }).waitFor();
    assert.equal(await isTalking(), true);
    await room.key('ana', 'ArrowRight');
    await ana.locator('.held-bar').waitFor({ state: 'detached' });
    assert.equal(await isTalking(), false);
    await room.done();
  });

  it('keeps the keyboard inside a question', async () => {
    const room = await Room.open('ana');
    const ana = room.of('ana');
    await room.openFile('ana', 'locked.pdf');
    const password = ana.getByLabel('Password of the PDF');
    for (const key of ['Tab', 'Shift+Tab']) {
      await password.focus();
      for (const _ of [1, 2, 3, 4]) {
        await room.page.keyboard.press(key);
        const isBehind = await ana.evaluate(() => Boolean(document.activeElement?.closest('main')));
        assert.equal(isBehind, false, `${key} reached the page behind the question`);
      }
    }
    await password.focus();
    await room.page.keyboard.press('Escape');
    await ana.getByText('This PDF is locked').waitFor({ state: 'detached' });
    await room.done();
  });

  it('explains damaged files and opens locked ones with a password', async () => {
    const room = await Room.open('ana');
    const ana = room.of('ana');
    await room.openFile('ana', 'not-a-pdf.pdf');
    await ana.getByText('This file can’t be opened').waitFor();
    await room.openFile('ana', 'locked.pdf');
    await ana.getByText('This file can’t be opened').waitFor({ state: 'detached', timeout: 2000 });
    await ana.getByLabel('Password of the PDF').fill('wrong');
    await ana.getByRole('button', { name: 'Open', exact: true }).click();
    await ana.getByText('That password didn’t work').waitFor();
    await ana.getByLabel('Password of the PDF').fill('river');
    await ana.getByLabel('Password of the PDF').press('Enter');
    await ana.locator(picture).waitFor();
    await room.done();
  });

  it('takes any size that someone types, and keeps it for this book', async () => {
    const room = await Room.open('ana');
    const ana = room.of('ana');
    await room.openFree('ana', 'The Happy Prince');
    const size = ana.getByLabel('Page size in percent');
    const width = () =>
      ana.locator('.panel:not([inert]) .paper').evaluate((paper) => paper.clientWidth);
    const usualWidth = await width();
    await size.fill('137');
    await size.press('Enter');
    assert.ok(Math.abs((await width()) - usualWidth * 1.37) <= 2);
    await ana.getByRole('button', { name: 'Bigger' }).click();
    assert.equal(await size.inputValue(), '150');
    // The mouse is still on the button, and the wheel moves the page all the same.
    const place = () => ana.locator('.panel:not([inert])').evaluate((panel) => panel.scrollTop);
    const before = await place();
    await room.page.mouse.wheel(0, 120);
    await room.page.waitForTimeout(300);
    assert.ok((await place()) > before);
    await size.fill('900');
    await size.press('Enter');
    assert.equal(await size.inputValue(), '400');
    await size.fill('80');
    await size.press('Enter');
    await room.key('ana', 'ArrowRight');
    await room.isOn('ana', 2);

    await ana.getByRole('button', { name: 'Back to the books' }).click();
    await room.openFree('ana', 'Alice');
    assert.equal(await size.inputValue(), '100');
    await ana.getByRole('button', { name: 'Back to the books' }).click();
    await room.openFree('ana', 'The Happy Prince');
    assert.equal(await size.inputValue(), '80');
    await room.done();
  });

  it('says so when a page is only a picture', async () => {
    const room = await Room.open('ana');
    await room.openFile('ana', 'scanned.pdf');
    await room.of('ana').locator(picture).waitFor();
    await room.of('ana').getByRole('button', { name: 'Text size and colours' }).click();
    await room.of('ana').getByRole('button', { name: 'Large text' }).click();
    await room.of('ana').getByText('This page is a picture').first().waitFor();
    await room.done();
  });

  it('never says that a word is missing before it has looked', async () => {
    const room = await Room.open('ana');
    const ana = room.of('ana');
    await room.openFree('ana', 'The Happy Prince');
    await ana.getByRole('button', { name: 'Contents and search' }).click();
    await ana.evaluate(() => {
      const watch = () => {
        if (document.querySelector('.list .empty')?.textContent?.includes('not in this book'))
          (window as any).saidNo = true;
        requestAnimationFrame(watch);
      };
      watch();
    });
    const search = ana.getByLabel('Search this book');
    await search.pressSequentially('swallow', { delay: 90 });
    await ana.locator('.list mark').first().waitFor();
    assert.equal(await ana.evaluate(() => (window as any).saidNo), undefined);
    await search.fill('xylophone');
    await ana.getByText('“xylophone” is not in this book.').waitFor();
    await room.done();
  });

  it('says why a book of pictures can’t be searched', async () => {
    const room = await Room.open('ana');
    await room.openFile('ana', 'scanned.pdf');
    await room.of('ana').getByRole('button', { name: 'Contents and search' }).click();
    await room.of('ana').getByLabel('Search this book').fill('river');
    await room.of('ana').getByText('The pages of this book are pictures').waitFor();
    await room.done();
  });

  it('leaves the keyboard where the person went after closing a sheet', async () => {
    const room = await Room.open('ana,minh');
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('minh', 1);
    const contents = room.of('ana').getByRole('button', { name: 'Contents and search' });
    await contents.click();
    await room.lookAround('ana');
    await room.page.keyboard.press('Escape');
    // Another frame stands in for the room's chat.
    await room.of('minh').evaluate(() => window.focus());
    await room.of('ana').locator('.sheet').waitFor({ state: 'detached' });
    await room.page.waitForTimeout(100);
    assert.equal(await room.of('minh').evaluate(() => document.hasFocus()), true);
    // Whoever opens a sheet with the keyboard is back on its button afterwards. After a click the keys belong to the page.
    await contents.press('Enter');
    await room.lookAround('ana');
    await room.page.keyboard.press('Escape');
    await room
      .of('ana')
      .waitForFunction(
        () => document.activeElement?.getAttribute('aria-label') === 'Contents and search',
      );
    await room.done();
  });

  it('gives keys to the page as soon as a sheet closes', async () => {
    const room = await Room.open('ana');
    const ana = room.of('ana');
    await room.openFree('ana', 'The Happy Prince');
    await ana.getByRole('button', { name: 'Contents and search' }).click();
    await room.lookAround('ana');
    await ana.getByLabel('Search this book').click();
    await room.page.keyboard.press('Escape');
    // Two frames, as nobody is quicker than that. The sheet is still on its way out.
    await ana.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    );
    await room.page.keyboard.press('ArrowRight');
    await room.isOn('ana', 2);
    await room.done();
  });

  it('gives someone who follows a reader no tip that leads away from the page', async () => {
    const context = await browser.newContext({ hasTouch: true });
    const room = await Room.open('ana,minh', '', context);
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('minh', 1);
    await room.key('ana', 'ArrowRight', 8);
    await room.isOn('minh', 9);
    await room.of('minh').getByText('Tap any word to see what it means').waitFor();
    await room.done();
    await context.close();
  });

  it('does not find the letters too small after the small window', async () => {
    const room = await Room.open('ana,minh');
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('minh', 1);
    const resize = () => room.page.evaluate(() => (window as any).room.minimize('minh'));
    await resize();
    await room.of('minh').locator('.app.minimized').waitFor();
    await room.key('ana', 'ArrowRight', 8);
    await room.isOn('ana', 9);
    await room.page.waitForTimeout(700);
    await resize();
    await room.isOn('minh', 9);
    await room.page.waitForTimeout(500);
    assert.equal(await room.of('minh').getByText('Too small to read?').count(), 0);
    await room.done();
  });

  it('keeps the same lines in sight after the small window and after a zoom of the room', async () => {
    const room = await Room.open('ana');
    await room.openFree('ana', 'The Happy Prince');
    await room.key('ana', 'ArrowRight', 8);
    await room.isOn('ana', 9);
    const ana = room.of('ana');
    const frame = await ana.frameElement();
    const resize = async (width: number, height: number) => {
      await frame.evaluate((element, size) => Object.assign((element as HTMLElement).style, size), {
        width: `${width}px`,
        height: `${height}px`,
      });
      await room.page.waitForTimeout(500);
    };
    const place = () =>
      ana.locator('.panel:not([inert])').evaluate((panel) => Math.round(panel.scrollTop));
    const minimize = () => room.page.evaluate(() => (window as any).room.minimize('ana'));
    await resize(393, 330);
    // The end of the page is the hardest place: every other window stops before it.
    await ana.locator('.panel:not([inert])').evaluate((panel) => panel.scrollTo(0, 1e6));
    await room.page.waitForTimeout(200);
    const before = await place();
    assert.ok(before > 200);
    await resize(390, 700);
    assert.ok((await place()) < before);
    await resize(393, 330);
    assert.equal(await place(), before);
    await minimize();
    await room.page.waitForTimeout(500);
    await minimize();
    await resize(393, 330);
    assert.equal(await place(), before);
    await room.done();
  });

  it('shows the words before the picture on a slow line', async () => {
    const room = await Room.open('ana,minh', '&delay=300&speed=90');
    await room.openFile('ana', 'two-columns.pdf');
    await room.of('minh').locator('.panel:not([inert]) .draft').waitFor();
    assert.equal(await room.of('minh').locator(picture).count(), 0);
    await room.of('minh').locator(picture).waitFor({ timeout: 15000 });
    await room.done();
  });

  it('reads aloud to everyone, sentence by sentence', async () => {
    // A voice that only writes down what it says.
    const quietVoice = () => {
      const told: string[] = ((window as any).told = []);
      let current: SpeechSynthesisUtterance | null = null;
      speechSynthesis.speak = (speech) => {
        current = speech;
        if (speech.text.trim()) told.push(speech.text);
        speech.onstart?.({} as SpeechSynthesisEvent);
        setTimeout(() => speech.onend?.({} as SpeechSynthesisEvent), 700);
      };
      speechSynthesis.cancel = () => current?.onerror?.({} as SpeechSynthesisErrorEvent);
    };
    const room = await Room.open('ana,minh,yusuf', '', undefined, quietVoice);
    await room.openFree('ana', 'The Happy Prince');
    await room.key('ana', 'ArrowRight');
    await room.isOn('minh', 2);
    await room.isOn('yusuf', 2);
    const told = (id: string) => room.of(id).evaluate(() => (window as any).told as string[]);
    const canHear = (id: string, words: string) =>
      room
        .of(id)
        .waitForFunction(
          (words) => (window as any).told.some((one: string) => one.includes(words)),
          words,
        );

    // Without the turn nobody can start the voice, not even with a changed app.
    assert.equal(await room.of('minh').getByRole('button', { name: 'Listen together' }).count(), 0);
    const table = await room.watchTable();
    await room.key('ana', 'ArrowLeft');
    await room.key('ana', 'ArrowRight');
    await room.join('leo');
    await room.page.waitForFunction(() => (window as any).table);
    const voice = { page: 1, from: 0, to: 2, speed: 1 };
    await room.says('minh', 'ana', { type: 'voice', book: (await table()).book.id, voice });
    await room.page.waitForTimeout(400);
    assert.equal(await room.of('ana').locator('.spoken').count(), 0);

    await room.of('ana').getByRole('button', { name: 'Listen together' }).click();
    // The human voice is large, so nobody gets it without being asked.
    await room.of('ana').getByRole('button', { name: 'Use the simple voice' }).click();
    await room.of('minh').getByRole('button', { name: 'Tap to hear the book' }).click();
    await room.of('minh').getByRole('button', { name: 'No, keep the simple voice' }).click();
    await canHear('ana', 'High above the city');
    await canHear('minh', 'gilded all over');
    await room.of('minh').locator('.panel:not([inert]) .spoken').first().waitFor();
    // Nobody hears anything before they tapped, or after they turned the voice off.
    assert.deepEqual(await told('yusuf'), []);
    await room.of('minh').getByRole('button', { name: 'Turn the voice off' }).click();
    const before = (await told('minh')).length;
    await room.page.waitForTimeout(1600);
    assert.equal((await told('minh')).length, before);

    await room.of('ana').getByRole('button', { name: 'Stop listening' }).click();
    await room.of('minh').locator('.spoken').first().waitFor({ state: 'detached' });
    await room.done();
  });

  it('plays a word quiz with everyone, also with someone who joins in the middle', async () => {
    const room = await Room.open('ana,minh,yusuf');
    // A PDF of one's own: the others have only the pages that were sent to them.
    await room.openFile('ana', '../../public/books/magi.pdf');
    for (const id of ['minh', 'yusuf']) await room.of(id).locator('.rail').waitFor();
    await room.key('ana', 'ArrowRight', 3);
    for (const id of ['minh', 'yusuf']) await room.isOn(id, 4);
    const kind = await room.of('minh').evaluate(async () => {
      const store = '/src/state.ts';
      return (await import(store)).get().book.pages.kind;
    });
    assert.equal(kind, 'sent');
    const quiz = (id: string) => room.of(id).getByRole('dialog', { name: 'Word quiz' });
    const choice = (id: string, place: number) =>
      quiz(id).locator('.quiz-choices button').nth(place);
    const words = (id: string) =>
      quiz(id).locator('.quiz-choices button > span:first-of-type').allTextContents();
    const state = (id: string) =>
      room.of(id).evaluate(async () => {
        const store = '/src/state.ts';
        const { quiz, table } = (await import(store)).get();
        return { quiz, book: table?.book?.id };
      });

    // Without the turn nobody can start a quiz, not even with a changed app.
    await room.of('minh').getByRole('button', { name: 'Contents' }).click();
    await room.lookAround('minh');
    await room.of('minh').getByRole('button', { name: 'Words' }).click();
    assert.equal(
      await room
        .of('minh')
        .getByRole('button', { name: /word quiz/ })
        .count(),
      0,
    );
    await room.key('minh', 'Escape');
    const question = { page: 3, from: 0, to: 9, gap: 4, choices: [4, 20, 30, 40] };
    const forged = {
      id: 'x',
      number: 0,
      count: 5,
      question,
      isShown: false,
      isOver: false,
      answers: {},
      right: {},
    };
    await room.says('minh', 'ana|yusuf', {
      type: 'quiz',
      book: (await state('ana')).book,
      quiz: forged,
    });
    await room.page.waitForTimeout(400);
    assert.equal((await quiz('ana').count()) + (await quiz('yusuf').count()), 0);

    await room.of('ana').getByRole('button', { name: 'Contents' }).click();
    await room.lookAround('ana');
    await room.of('ana').getByRole('button', { name: 'Words' }).click();
    await room.lookAround('ana');
    await room.of('ana').getByRole('button', { name: 'Play a word quiz together' }).click();
    for (const id of ['ana', 'minh', 'yusuf'])
      await choice(id, 0)
        .filter({ hasText: /\p{L}{4}/u })
        .waitFor();
    assert.deepEqual(await words('minh'), await words('ana'));
    assert.deepEqual(await words('yusuf'), await words('ana'));

    const first = (await state('ana')).quiz.question;
    const right = first.choices.indexOf(first.gap);
    await choice('ana', right).click();
    await choice('minh', (right + 1) % 4).click();
    await quiz('ana').getByText('2 of 3 answered').waitFor();
    assert.equal(await quiz('minh').locator('.right').count(), 0);
    await choice('yusuf', right).click();
    await quiz('ana').getByText('Right!').waitFor();
    await quiz('minh').getByText('Not this time').waitFor();
    assert.equal(await choice('minh', right).locator('.avatar').count(), 2);

    // Leo's frame is in a second row. Chrome slows down frames that are out of sight.
    await room.page.setViewportSize({ width: 1780, height: 1560 });
    await room.join('leo');
    await room.lookAround('ana');
    await quiz('ana').getByRole('button', { name: 'Next word' }).click();
    // Yusuf puts it away, so nobody waits for them. Leo has just come and plays along.
    await quiz('yusuf').getByRole('button', { name: 'Close the quiz' }).click();
    await quiz('leo').getByText('2 of').waitFor();
    const second = (await state('leo')).quiz.question;
    const next = second.choices.indexOf(second.gap);
    for (const id of ['ana', 'minh', 'leo']) await choice(id, next).click();
    await quiz('leo').getByText('Right!').waitFor();
    assert.equal(await quiz('yusuf').count(), 0);
    assert.deepEqual((await state('minh')).quiz.right, { ana: 2, minh: 1, yusuf: 1, leo: 1 });

    // It ends for everyone when the one who asks puts it away.
    await quiz('ana').getByRole('button', { name: 'End the quiz' }).click();
    for (const id of ['ana', 'minh', 'leo']) await quiz(id).waitFor({ state: 'detached' });
    await room.done();
  });

  it('plays a word quiz alone, to the result', async () => {
    const room = await Room.open('ana');
    await room.openFree('ana', 'The Happy Prince');
    const ana = room.of('ana');
    await ana.getByRole('button', { name: 'Contents' }).click();
    await room.lookAround('ana');
    await ana.getByRole('button', { name: 'Words' }).click();
    await room.lookAround('ana');
    await ana.getByRole('button', { name: 'Play a word quiz' }).click();
    for (let number = 1; number <= 5; number += 1) {
      await ana.getByText(`${number} of 5`).waitFor();
      await room.lookAround('ana');
      await ana.locator('.quiz-choices button').first().click();
      await ana.locator('.quiz-choices .right').waitFor();
      await room.lookAround('ana');
      await ana
        .getByRole('button', { name: number === 5 ? 'See the result' : 'Next word' })
        .click();
    }
    await ana.getByText(/\d of 5 right/).waitFor();
    await room.key('ana', 'Escape');
    await ana.locator('.quiz').waitFor({ state: 'detached' });
    await room.isOn('ana', 1);
    await room.done();
  });

  it('is silent while minimized', async () => {
    const room = await Room.open('ana');
    await room.openFree('ana', 'The Happy Prince');
    const ana = room.of('ana');
    await ana.evaluate(() => {
      (window as any).calls = [];
      speechSynthesis.cancel = () => (window as any).calls.push('cancel');
    });
    await room.page.evaluate(() => (window as any).room.minimize('ana'));
    await ana.locator('.app.minimized').waitFor();
    assert.deepEqual(await ana.evaluate(() => (window as any).calls), ['cancel']);
    assert.equal(await ana.locator('.top-bar').count(), 0);
    await room.done();
  });
});
