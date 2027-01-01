import './olderBrowsers.js';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import { pdfCreator } from '../find/pdfFile.ts';
import { maxPages } from '../room/messages.ts';
import { buildPageText, type TextPiece } from './buildPageText.ts';
import type { PageText } from './pageText.ts';
import { isEmptyPicture } from './pictureColors.ts';

export type Chapter = { title: string; page: number; depth: number };

export type PdfProblem = 'password' | 'damaged' | 'empty' | 'too long';

export class PdfError extends Error {
  problem: PdfProblem;
  constructor(problem: PdfProblem) {
    super(problem);
    this.problem = problem;
  }
}

const maxPixels = 12_000_000;
const maxChapters = 400;

const assets = new URL('./pdfjs/', document.baseURI).href;

let loading: Promise<typeof import('pdfjs-dist')> | null = null;

/** pdf.js is large, so it loads only after the first screen is shown. */
export function loadPdfJs() {
  loading ??= import('pdfjs-dist/legacy/build/pdf.min.mjs').then((pdfjs) => {
    pdfjs.GlobalWorkerOptions.workerSrc = `${assets}pdf.worker.min.mjs`;
    pdfjs.GlobalWorkerOptions.rendererSrc = `${assets}pdf.renderer.min.mjs`;
    // pdf.js needs these two when a book opens. Fetching them now puts them in the browser's cache.
    const { workerSrc, rendererSrc } = pdfjs.GlobalWorkerOptions;
    for (const url of [workerSrc, rendererSrc]) {
      fetch(url)
        .then((response) => response.blob())
        .catch(() => {});
    }
    return pdfjs;
  });
  // After a failure the next call tries again.
  loading.catch(() => {
    loading = null;
  });
  return loading;
}

const measureContext = document.createElement('canvas').getContext('2d')!;

function measureText(text: string, font: string): number {
  measureContext.font = font;
  return measureContext.measureText(text).width;
}

/** The free books are set in this font. Measuring with it gives the exact position of every word. */
export const bookFont = "300 50px 'Literata Variable'";

/** Loads only the parts of a font that have these letters. */
const loadFont = (font: string, letters: string) =>
  document.fonts.load(font, letters).catch(() => {});

/** Multiplies two transforms, both as [a, b, c, d, e, f]. */
function multiply(m: number[], n: number[]): number[] {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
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

  /** `font` is the CSS font of the whole book, if known. */
  static async open(url: string, password?: string, font?: string): Promise<Pdf> {
    // Loads at the same time as the book. Only the text waits for it, not the picture of the page.
    if (font) void loadFont(font, 'a');
    const pdfjs = await loadPdfJs();
    const task = pdfjs.getDocument({
      url,
      password,
      cMapUrl: `${assets}cmaps/`,
      standardFontDataUrl: `${assets}standard_fonts/`,
      wasmUrl: `${assets}wasm/`,
      iccUrl: `${assets}iccs/`,
      // Forms and their scripts are not needed here, and the file can come from anyone.
      enableXfa: false,
      // One download instead of many small ones, because pdf.js does not retry a part that failed.
      disableRange: true,
      verbosity: 0,
    });
    try {
      const document = await task.promise;
      if (document.numPages < 1) throw new PdfError('empty');
      if (document.numPages > maxPages) throw new PdfError('too long');
      const { info } = await document.getMetadata().catch(() => ({ info: {} }));
      const isMadeHere = (info as Record<string, unknown>).Creator === pdfCreator;
      return new Pdf(document, isMadeHere ? bookFont : font);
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
    const page = await this.page(index);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    if (this.font) {
      const letters = content.items.map((item) => ('str' in item ? item.str : '')).join('');
      await loadFont(this.font, letters);
    }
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

  draw(index: number, canvas: HTMLCanvasElement, pixelWidth: number): Drawing {
    let isCancelled = false;
    let stopRender = () => {};
    const finished = (async () => {
      const page = await this.page(index);
      if (isCancelled) return;
      const viewport = this.viewportFor(page, pixelWidth);
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      const task = page.render({ canvas, viewport });
      stopRender = () => task.cancel();
      // Otherwise pdf.js keeps the large images of every scanned page until the book is closed.
      await task.promise.finally(() => page.cleanup());
    })();
    return {
      finished,
      cancel: () => {
        isCancelled = true;
        stopRender();
      },
    };
  }

  /** Makes a picture of a page, for other people in the room or for a cover. */
  async picture(index: number, pixelWidth: number, quality: number): Promise<Blob> {
    const page = await this.page(index);
    const viewport = this.viewportFor(page, pixelWidth);
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    // With the "print" intent, pdf.js keeps drawing while this tab is in the background.
    await page.render({ canvas, viewport, intent: 'print' }).promise;
    if (isEmptyPicture(canvas) && (await this.text(index)).words.length > 0) {
      throw new Error('This page has words, but its picture is empty');
    }
    const encode = (type: string, encoderQuality: number) =>
      new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, encoderQuality));
    let blob = await encode('image/webp', quality);
    // Safari cannot write WebP and returns PNG instead. Below 0.6, JPEG blurs the letters.
    if (blob?.type !== 'image/webp') blob = await encode('image/jpeg', Math.max(quality, 0.6));
    // Frees the memory of the canvas.
    canvas.width = 0;
    if (!blob) throw new Error('Could not make a picture of this page');
    return blob;
  }

  private viewportFor(page: PDFPageProxy, pixelWidth: number) {
    const { width, height } = page.getViewport({ scale: 1 });
    const wantedScale = pixelWidth / width;
    const maxScale = Math.sqrt(maxPixels / (width * height));
    return page.getViewport({ scale: Math.min(wantedScale, maxScale) });
  }

  async size(index: number): Promise<{ width: number; height: number }> {
    const { width, height } = (await this.page(index)).getViewport({ scale: 1 });
    return { width, height };
  }

  /** The title stored in the file. It is often empty or useless. */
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
        if (chapters.length >= maxChapters) return;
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
