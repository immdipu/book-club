// Several people in one pretend Free4Talk room, each in a frame locked the way the real site does it.
// Needs Google Chrome. Run with: npm run test:room, or npm run test:built for the files that get published.
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { chromium, type Browser, type BrowserContext, type Frame, type Page } from 'playwright-core';
import { createServer, type ViteDevServer } from 'vite';

// Two ports, so the source and the built app can be tested at the same time.
const port = process.env.BUILT ? 5196 : 5197;
const pdfs = join(import.meta.dirname, '../pdfs');
// The built app is served as plain files from a folder inside the site, like on GitHub Pages.
const builtPort = 5198;
const builtApp = process.env.BUILT ? `http://127.0.0.1:${builtPort}/same-page` : null;
let builtServer: ChildProcess | undefined;
let server: ViteDevServer;
let browser: Browser;

before(async () => {
  server = await createServer({ server: { port, strictPort: true, host: true }, logLevel: 'error' });
  await server.listen();
  if (builtApp) {
    const folder = join(import.meta.dirname, '../..');
    builtServer = spawn('python3', ['-m', 'http.server', String(builtPort), '-d', folder], { stdio: 'ignore' });
    while (!(await fetch(builtApp).catch(() => null))) await new Promise((resolve) => setTimeout(resolve, 100));
  }
  browser = await chromium.launch({ channel: 'chrome' });
});
after(async () => {
  for (const room of unfinished) await room.explain();
  await browser?.close();
  await server?.close();
  builtServer?.kill();
});

/** Rooms whose test stopped halfway. Their state is printed at the end, so a rare failure explains itself. */
const unfinished = new Set<Room>();

type Sent = { from: string; to: string; type: string; size: number };

class Room {
  page: Page;
  problems: string[] = [];
  constructor(page: Page) {
    this.page = page;
  }
  static async open(people: string, extra = '', context?: BrowserContext) {
    const page = await (context ?? browser).newPage();
    await page.setViewportSize({ width: 1780, height: 800 });
    page.setDefaultTimeout(8000);
    const room = new Room(page);
    unfinished.add(room);
    page.on('pageerror', (error) => room.problems.push(error.message));
    await page.goto(`http://localhost:${port}/room?people=${people}${extra}${builtApp ? `&app=${builtApp}` : ''}`);
    for (const id of people.split(',').filter(Boolean)) await room.of(id).getByRole('heading', { level: 1 }).waitFor();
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
  async key(id: string, key: string) {
    await this.of(id).evaluate(() => window.focus());
    await this.of(id).locator('body').press(key);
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
  async join(id: string) {
    await this.page.evaluate((who) => (window as any).room.join(who, 'phone'), id);
    await this.page.waitForFunction((who) => (window as any).room.people.get(who)?.ready, id);
  }
  leave(id: string) {
    return this.page.evaluate((who) => (window as any).room.leave(who), id);
  }
  sent(): Promise<Sent[]> {
    return this.page.evaluate(() => (window as any).log);
  }
  /** Drags the mouse from one spot of the page to another, as parts of the page. */
  async drag(id: string, from: [number, number], to: [number, number]) {
    const box = (await this.of(id).locator('.panel:not([inert]) .paper').boundingBox())!;
    const at = ([x, y]: [number, number]) => [box.x + box.width * x, box.y + box.height * y] as const;
    await this.page.mouse.move(...at(from));
    await this.page.mouse.down();
    await this.page.mouse.move(...at(to), { steps: 8 });
    await this.page.mouse.up();
  }
  async explain() {
    for (const frame of this.page.frames().filter((one) => one.name())) {
      const state = await frame
        .evaluate(async () => {
          const store = '/src/state.ts';
          const { me, people, table, others, together, following, page, sheet, handUp } = (await import(store)).get();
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
    assert.deepEqual([...kinds].filter((kind) => !allowed.includes(kind)), []);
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
    await room.drag('ana', [0.2, 0.5], [0.6, 0.54]);
    await room.of('minh').locator('.flow-face').waitFor({ state: 'attached' });
    await room.page.waitForTimeout(700);
    await room.isOn('minh', 4);
    await room.done();
  });

  it('rests exactly on a page when pages turn quickly', async () => {
    const room = await Room.open('ana,minh');
    await room.openFree('ana', 'The Happy Prince');
    await room.isOn('minh', 1);
    const places = await room.of('ana').evaluate(async () => {
      const wait = (milliseconds: number) => new Promise((done) => setTimeout(done, milliseconds));
      const press = (key: string) => document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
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
    assert.deepEqual(places, places.map(() => 3));
    await room.isOn('minh', 4);
    await room.done();
  });

  it('passes the turn to someone who asked, and everyone follows them', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFree('ana', 'The Happy Prince');
    await room.of('yusuf').getByRole('button', { name: 'Ask to read' }).click();
    await room.of('ana').locator('.turn-bar.mine').getByText('Wants to read').waitFor();
    await room.of('ana').getByRole('button', { name: 'Pass the turn' }).click();
    await room.of('yusuf').locator('.turn-bar.mine').waitFor();
    await room.key('yusuf', 'ArrowRight');
    await room.isOn('ana', 2);
    await room.isOn('minh', 2);
    // Nobody is waiting now, so the button lets the reader choose.
    await room.of('yusuf').getByRole('button', { name: 'Pass the turn' }).click();
    await room.of('yusuf').locator('.people').getByRole('button', { name: 'Choose' }).last().click();
    await room.of('yusuf').locator('.turn-bar:not(.mine)').waitFor();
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
    await room.of('ana').getByRole('button', { name: 'People reading' }).click();
    await room.of('ana').getByRole('button', { name: 'Read alone' }).click();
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
    await room.of('ana').getByRole('button', { name: 'People reading' }).click();
    await room.of('ana').getByRole('button', { name: 'Read alone' }).click();
    await room.of('minh').locator('.top-bar').waitFor();
    for (const _ of [1, 2]) await room.key('minh', 'ArrowRight');
    await room.isOn('minh', 3);
    await room.isOn('ana', 1);
    await room.of('ana').getByRole('button', { name: 'People reading' }).click();
    await room.of('ana').getByRole('button', { name: 'Read with the room' }).click();
    await room.isOn('ana', 3);
    await room.key('minh', 'ArrowRight');
    await room.isOn('ana', 4);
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
    const room = await Room.open('ana,minh,yusuf', '', context);
    await room.openFile('ana', 'two-columns.pdf');
    await room.of('minh').locator(picture).waitFor();
    await room.page.waitForTimeout(1200);
    await room.leave('ana');
    await room.of('minh').getByText('left with the book').waitFor();
    assert.equal(await room.of('minh').locator(picture).count(), 1, 'the page stays readable');
    await room.join('ana');
    await room.of('ana').locator(picture).waitFor();
    await room.key('ana', 'ArrowRight');
    await room.key('ana', 'ArrowRight');
    await room.isOn('ana', 3);
    await room.isOn('minh', 3);
    await room.of('minh').locator(picture).waitFor();
    await room.done();
    await context.close();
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
    await Promise.all([room.openFree('ana', 'The Happy Prince'), room.openFree('minh', 'Aesop’s Fables')]);
    await room.page.waitForTimeout(2500);
    const titles = await Promise.all(['ana', 'minh'].map((id) => room.of(id).locator('.top-bar h1').textContent()));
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
    assert.equal(await room.of('minh').getByText('For everyone').count(), 0, 'a listener cannot take the book away');
    await room.of('minh').getByRole('button', { name: 'Only for me' }).click();
    await room.isOn('minh', 1);
    await room.key('minh', 'ArrowRight');
    await room.isOn('minh', 2);
    await room.isOn('ana', 1);
    await room.done();
  });

  it('explains damaged files and opens locked ones with a password', async () => {
    const room = await Room.open('ana');
    const ana = room.of('ana');
    await room.openFile('ana', 'not-a-pdf.pdf');
    await ana.getByText('This file can’t be opened').waitFor();
    await room.openFile('ana', 'locked.pdf');
    await ana.getByLabel('Password of the PDF').fill('wrong');
    await ana.getByRole('button', { name: 'Open', exact: true }).click();
    await ana.getByText('That password didn’t work').waitFor();
    await ana.getByLabel('Password of the PDF').fill('river');
    await ana.getByLabel('Password of the PDF').press('Enter');
    await ana.locator(picture).waitFor();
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

  it('shows the words before the picture on a slow line', async () => {
    const room = await Room.open('ana,minh', '&delay=300&speed=90');
    await room.openFile('ana', 'two-columns.pdf');
    await room.of('minh').locator('.panel:not([inert]) .draft').waitFor();
    assert.equal(await room.of('minh').locator(picture).count(), 0);
    await room.of('minh').locator(picture).waitFor({ timeout: 15000 });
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
