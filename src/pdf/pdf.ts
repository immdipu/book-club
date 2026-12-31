import './olderBrowsers.js';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import { buildPageText, type TextPiece } from './buildPageText.ts';
import type { PageText } from './pageText.ts';
import { maxPages } from '../room/messages.ts';

export type Chapter = { title: string; page: number; depth: number };

export type PdfProblem = 'password' | 'damaged' | 'empty' | 'too long';

export class PdfError extends Error {
  problem: PdfProblem;
  constructor(problem: PdfProblem) {
    super(problem);
    this.problem = problem;
  }
}

const assets = new URL('./pdfjs/', document.baseURI).href;

// pdf.js is large, so it does not hold up the first screen. The shelf loads it once it is there.
let loading: Promise<typeof import('pdfjs-dist')> | null = null;

export function loadPdfJs() {
  loading ??= import('pdfjs-dist/legacy/build/pdf.min.mjs').then((pdfjs) => {
    pdfjs.GlobalWorkerOptions.workerSrc = `${assets}pdf.worker.min.mjs`;
    pdfjs.GlobalWorkerOptions.rendererSrc = `${assets}pdf.renderer.min.mjs`;
    // pdf.js asks for these two when a book opens. This way the browser already has them.
    for (const part of [
      pdfjs.GlobalWorkerOptions.workerSrc,
      pdfjs.GlobalWorkerOptions.rendererSrc,
    ]) {
      fetch(part)
        .then((answer) => answer.blob())
        .catch(() => {});
    }
    return pdfjs;
  });
  loading.catch(() => {
    loading = null;
  });
  return loading;
}

const ruler = document.createElement('canvas').getContext('2d')!;

function measureText(text: string, font: string): number {
  ruler.font = font;
  return ruler.measureText(text).width;
}

/** Loads the part of a font with the letters of English. Without the "a", it would load every alphabet. */
const loadFont = (font: string) => document.fonts.load(font, 'a').catch(() => {});

function multiply(one: number[], two: number[]): number[] {
  return [
    one[0] * two[0] + one[2] * two[1],
    one[1] * two[0] + one[3] * two[1],
    one[0] * two[2] + one[2] * two[3],
    one[1] * two[2] + one[3] * two[3],
    one[0] * two[4] + one[2] * two[5] + one[4],
    one[1] * two[4] + one[3] * two[5] + one[5],
  ];
}

export type Drawing = { finished: Promise<void>; cancel: () => void };

/** An open PDF. Pages are counted from 0. */
export class Pdf {
  readonly pageCount: number;
  readonly fingerprint: string;
  private document: PDFDocumentProxy;
  private font?: string;
  private texts = new Map<number, Promise<PageText>>();

  private constructor(document: PDFDocumentProxy, font?: string) {
    this.document = document;
    this.font = font;
    this.pageCount = document.numPages;
    this.fingerprint = document.fingerprints[0] ?? `pages-${document.numPages}`;
  }

  /** `font` is the font of the whole book, as in CSS, when it is known. It finds the places of words exactly. */
  static async open(url: string, password?: string, font?: string): Promise<Pdf> {
    // It loads side by side with the book. Only the words wait for it, not the picture of the page.
    if (font) void loadFont(font);
    const pdfjs = await loadPdfJs();
    const task = pdfjs.getDocument({
      url,
      password,
      cMapUrl: `${assets}cmaps/`,
      standardFontDataUrl: `${assets}standard_fonts/`,
      wasmUrl: `${assets}wasm/`,
      iccUrl: `${assets}iccs/`,
      // A file picked by a stranger never needs to run scripts or forms here.
      enableXfa: false,
      // One download instead of many small ones: pdf.js never asks again for a piece that got lost on the way.
      disableRange: true,
      verbosity: 0,
    });
    try {
      const document = await task.promise;
      if (document.numPages < 1) throw new PdfError('empty');
      if (document.numPages > maxPages) throw new PdfError('too long');
      return new Pdf(document, font);
    } catch (error) {
      void task.destroy();
      if (error instanceof PdfError) throw error;
      const name = error instanceof Error ? error.name : '';
      throw new PdfError(name === 'PasswordException' ? 'password' : 'damaged');
    }
  }

  private page(index: number): Promise<PDFPageProxy> {
    return this.document.getPage(index + 1);
  }

  text(index: number): Promise<PageText> {
    let text = this.texts.get(index);
    if (!text) {
      text = this.readText(index);
      this.texts.set(index, text);
      text.catch(() => this.texts.delete(index));
    }
    return text;
  }

  private async readText(index: number): Promise<PageText> {
    if (this.font) await loadFont(this.font);
    const page = await this.page(index);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const pieces: TextPiece[] = [];
    for (const item of content.items) {
      if (!('str' in item)) continue;
      pieces.push({
        str: item.str,
        matrix: multiply(viewport.transform, item.transform),
        width: item.width,
        font: this.font ?? `50px ${content.styles[item.fontName]?.fontFamily || 'sans-serif'}`,
        endsLine: item.hasEOL,
      });
    }
    return buildPageText(pieces, viewport.width, viewport.height, measureText);
  }

  /** Draws a page into a canvas for reading on this screen. */
  draw(index: number, canvas: HTMLCanvasElement, pixelWidth: number): Drawing {
    let cancelled = false;
    let stop = () => {};
    const finished = (async () => {
      const page = await this.page(index);
      if (cancelled) return;
      const viewport = this.viewportFor(page, pixelWidth);
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      const task = page.render({ canvas, viewport });
      stop = () => task.cancel();
      // Without this, pdf.js keeps the large pictures of every scanned page until the book is closed.
      await task.promise.finally(() => page.cleanup());
    })();
    return {
      finished,
      cancel: () => {
        cancelled = true;
        stop();
      },
    };
  }

  /** Makes a small picture of a page, for other people in the room or for a cover. */
  async picture(index: number, pixelWidth: number, quality: number): Promise<Blob> {
    const page = await this.page(index);
    const viewport = this.viewportFor(page, pixelWidth);
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    // The "print" intent keeps drawing when this tab is in the background.
    await page.render({ canvas, viewport, intent: 'print' }).promise;
    const encode = (type: string, strength: number) =>
      new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, strength));
    let blob = await encode('image/webp', quality);
    // Safari cannot write WebP and quietly returns PNG instead. JPEG smudges letters when it is squeezed harder.
    if (blob?.type !== 'image/webp') blob = await encode('image/jpeg', Math.max(quality, 0.6));
    canvas.width = 0;
    if (!blob) throw new Error('Could not make a picture of this page');
    return blob;
  }

  private viewportFor(page: PDFPageProxy, pixelWidth: number) {
    const humanVoice = page.getViewport({ scale: 1 });
    const mostPixels = 12_000_000;
    const wanted = pixelWidth / humanVoice.width;
    const largest = Math.sqrt(mostPixels / (humanVoice.width * humanVoice.height));
    return page.getViewport({ scale: Math.min(wanted, largest) });
  }

  async size(index: number): Promise<{ width: number; height: number }> {
    const { width, height } = (await this.page(index)).getViewport({ scale: 1 });
    return { width, height };
  }

  /** The title written inside the file, which is often empty or useless. */
  async title(): Promise<string> {
    const { info } = await this.document.getMetadata().catch(() => ({ info: {} }));
    const title = (info as Record<string, unknown>).Title;
    return typeof title === 'string' ? title.trim() : '';
  }

  async chapters(): Promise<Chapter[]> {
    const chapters: Chapter[] = [];
    type Node = { title: string; dest: string | unknown[] | null; items: Node[] };
    const walk = async (nodes: Node[], depth: number) => {
      for (const node of nodes) {
        if (chapters.length >= 400) return;
        const page = await this.pageOf(node.dest).catch(() => -1);
        const title = node.title.replace(/\s+/g, ' ').trim();
        if (page >= 0 && page < this.pageCount && title) chapters.push({ title, page, depth });
        if (node.items?.length && depth < 2) await walk(node.items, depth + 1);
      }
    };
    const outline = await this.document.getOutline().catch(() => null);
    if (outline) await walk(outline as Node[], 0);
    return chapters;
  }

  private async pageOf(destination: string | unknown[] | null): Promise<number> {
    const target =
      typeof destination === 'string'
        ? await this.document.getDestination(destination)
        : destination;
    if (!Array.isArray(target) || target.length === 0) return -1;
    if (typeof target[0] === 'number') return target[0];
    return this.document.getPageIndex(target[0] as { num: number; gen: number });
  }

  close() {
    this.texts.clear();
    void this.document.loadingTask.destroy();
  }
}
