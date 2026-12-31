import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
  type WheelEvent as ReactWheelEvent,
} from 'react';
import { flushSync } from 'react-dom';
import { setZoom } from '../../book/currentBook.ts';
import { turnTo } from '../../room/turns.ts';
import { changeLook, get, useApp } from '../../state.ts';
import { PicturePage } from './PicturePage.tsx';
import { TextPage } from './TextPage.tsx';

type Size = { width: number; height: number };

export const zoomLimits = { least: 0.25, most: 4 };
export const textSizeLimits = { least: 8, most: 80, step: 2 };

/** The scrolling element around the page on screen. */
let currentPanel: HTMLElement | null = null;

const prefersReducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Scrolls inside the page on screen. Returns false when it is already at the end. */
export function scrollPage(distance: number): boolean {
  if (!currentPanel) return false;
  const { scrollTop, scrollHeight, clientHeight } = currentPanel;
  const remaining = distance > 0 ? scrollHeight - clientHeight - scrollTop : scrollTop;
  if (remaining < 4) return false;
  currentPanel.scrollBy({ top: distance, behavior: prefersReducedMotion() ? 'instant' : 'smooth' });
  return true;
}

/** Opens the previous page at its end, for people who scroll backwards. */
export function turnBack() {
  currentPanel?.previousElementSibling?.scrollTo({ top: 1e6 });
  turnTo(get().page - 1);
}

/** The pointer often rests on the arrow that was just pressed, so the wheel must work there too. */
export const scrollFromArrow = (event: ReactWheelEvent) => currentPanel?.scrollBy(0, event.deltaY);

/** Changes the size of the page. The spot at x, y stays where it is. */
export function changeZoom(zoom: number, x = innerWidth / 2, y = innerHeight / 2) {
  const panel = currentPanel;
  const paper = panel?.querySelector('.paper');
  const before = paper?.getBoundingClientRect();
  flushSync(() => setZoom(Math.min(zoomLimits.most, Math.max(zoomLimits.least, zoom))));
  if (!panel || !paper || !before) return;
  const after = paper.getBoundingClientRect();
  panel.scrollLeft += after.left + ((x - before.left) / before.width) * after.width - x;
  panel.scrollTop += after.top + ((y - before.top) / before.height) * after.height - y;
}

/** Changes the size of the letters. The words at height y stay about where they are. */
export function changeTextSize(size: number, y = 0) {
  const panel = currentPanel;
  const place = panel ? (panel.scrollTop + y) / panel.scrollHeight : 0;
  flushSync(() =>
    changeLook({
      textSize: Math.min(textSizeLimits.most, Math.max(textSizeLimits.least, Math.round(size))),
    }),
  );
  if (panel) panel.scrollTop = place * panel.scrollHeight - y;
}

/**
 * The pages lie side by side in a wide strip, and swiping is the browser's own scrolling.
 * Only the current page and its neighbours are rendered.
 */
export function Pages() {
  const book = useApp((state) => state.book);
  const page = useApp((state) => state.page);
  const view = useApp((state) => state.look.view);
  const minimized = useApp((state) => state.minimized);
  const strip = useRef<HTMLDivElement>(null);
  const papers = useRef<HTMLDivElement>(null);
  const size = useSize(strip);
  const { onScroll, releaseStrip } = useStripScroll(strip, papers, page, size.width);
  const rememberPlace = useReadingPlace(page, size, minimized);
  useWheel(strip, releaseStrip);
  usePinch(strip);

  if (!book) return null;

  const shownPages = [page - 1, page, page + 1].filter(
    (shown) => shown >= 0 && shown < book.pageCount,
  );
  return (
    <>
      <div
        className="strip"
        ref={strip}
        onScroll={onScroll}
        onTouchStart={releaseStrip}
        onPointerDown={releaseStrip}
      >
        <div className="strip-inner" style={{ width: book.pageCount * size.width }}>
          {/* The snap points are separate elements, so they stay still while the papers slide. */}
          {shownPages.map((shown) => (
            <div
              key={shown}
              className="stop"
              style={{ left: shown * size.width, width: size.width }}
            />
          ))}
          <div className="papers" ref={papers}>
            {size.width > 0 &&
              shownPages.map((shown) => (
                <div
                  key={shown}
                  className="panel"
                  style={{ left: shown * size.width, width: size.width }}
                  onScroll={shown === page ? rememberPlace : undefined}
                  ref={(element) => {
                    if (element && shown === page) currentPanel = element;
                  }}
                  aria-hidden={shown !== page}
                  inert={shown !== page}
                >
                  {view === 'text' ? (
                    <TextPage book={book} page={shown} />
                  ) : (
                    <PicturePage book={book} page={shown} space={size} />
                  )}
                </div>
              ))}
          </div>
        </div>
      </div>
      <button
        className="edge edge-left"
        aria-label="Previous page"
        disabled={page === 0}
        onClick={() => turnTo(page - 1)}
        onWheel={scrollFromArrow}
      >
        <ChevronLeft size={20} aria-hidden="true" />
      </button>
      <button
        className="edge edge-right"
        aria-label="Next page"
        disabled={page === book.pageCount - 1}
        onClick={() => turnTo(page + 1)}
        onWheel={scrollFromArrow}
      >
        <ChevronRight size={20} aria-hidden="true" />
      </button>
    </>
  );
}

function useSize(strip: RefObject<HTMLDivElement | null>): Size {
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = strip.current;
    if (!element) return;
    const measure = () => setSize({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return size;
}

/** Keeps the strip on the current page, and turns the page when someone swipes the strip. */
function useStripScroll(
  strip: RefObject<HTMLDivElement | null>,
  papers: RefObject<HTMLDivElement | null>,
  page: number,
  width: number,
) {
  /** The page the app itself scrolls to. Until the strip rests there, scrolling is not a swipe. */
  const targetPage = useRef<number | null>(null);
  const restTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const lastTurnAt = useRef(0);
  const lastWidth = useRef(0);

  const jumpTo = (wantedPage: number) => {
    const element = strip.current;
    if (!element) return;
    const left = wantedPage * element.clientWidth;
    if (Math.abs(element.scrollLeft - left) >= 1) element.scrollTo({ left, behavior: 'instant' });
  };

  const releaseStrip = () => {
    targetPage.current = null;
  };

  const releaseAtRest = () => {
    clearTimeout(restTimer.current);
    restTimer.current = setTimeout(releaseStrip, 150);
  };

  /** The strip is already on the new page. The papers slide after it from their old place. */
  const slidePapers = (distance: number) => {
    papers.current?.animate([{ transform: `translateX(${distance}px)` }, { transform: 'none' }], {
      duration: 280,
      easing: 'cubic-bezier(0.22, 0.8, 0.2, 1)',
    });
  };

  useLayoutEffect(() => {
    const element = strip.current;
    if (!element || width === 0) return;
    const wasResized = lastWidth.current !== width;
    lastWidth.current = width;
    const shownPage = Math.round(element.scrollLeft / width);
    if (!wasResized && shownPage === page && targetPage.current === null) return;
    targetPage.current = page;
    jumpTo(page);
    releaseAtRest();
    const isNeighbour = Math.abs(shownPage - page) === 1;
    // No animation for someone who flips through quickly.
    const isFlipping = performance.now() - lastTurnAt.current < 150;
    lastTurnAt.current = performance.now();
    if (isNeighbour && !isFlipping && !wasResized && !prefersReducedMotion())
      slidePapers((page - shownPage) * width);
  }, [page, width]);
  useEffect(() => () => clearTimeout(restTimer.current), []);

  const onScroll = () => {
    const element = strip.current;
    // During a resize, the browser scrolls the strip before the pages have their new places.
    if (!element || element.clientWidth !== width) return;
    if (targetPage.current !== null) {
      // The momentum of an earlier swipe can still push the strip away.
      jumpTo(targetPage.current);
      releaseAtRest();
      return;
    }
    const nearest = Math.round(element.scrollLeft / width);
    if (nearest !== get().page) turnTo(nearest);
  };

  return { onScroll, releaseStrip };
}

/** The height of the page itself, without the space for the bars. */
const pageHeight = (panel: HTMLElement) =>
  Math.max(1, panel.querySelector('.paper, .flow')?.clientHeight ?? 0);

/** Keeps the same part of the page on screen when the window changes its size. */
function useReadingPlace(page: number, size: Size, minimized: boolean) {
  /** How much of the page is above the screen, as a part of its height. */
  const partAbove = useRef(0);

  useLayoutEffect(() => {
    if (currentPanel) partAbove.current = currentPanel.scrollTop / pageHeight(currentPanel);
  }, [page]);
  useLayoutEffect(() => {
    if (!currentPanel) return;
    // The space below the page grows with a transition. Skip it to reach the end of the page.
    currentPanel.firstElementChild?.getAnimations()[0]?.finish();
    currentPanel.scrollTop = partAbove.current * pageHeight(currentPanel);
  }, [size, minimized]);

  return () => {
    // During a resize, the browser scrolls the page before it has its new place.
    if (!currentPanel || currentPanel.clientHeight !== size.height) return;
    const { scrollTop, scrollHeight, clientHeight } = currentPanel;
    const part = scrollTop / pageHeight(currentPanel);
    // A taller window can't scroll as far down, so keep the lower place for when it shrinks again.
    const isAtEnd = scrollTop + clientHeight >= scrollHeight - 1;
    if (!isAtEnd || part > partAbove.current) partAbove.current = part;
  };
}

/**
 * Rolling the wheel past the end of a page turns it. With Ctrl it changes the size. Browsers report
 * a trackpad pinch as a wheel with Ctrl too.
 */
function useWheel(strip: RefObject<HTMLDivElement | null>, releaseStrip: () => void) {
  useEffect(() => {
    const element = strip.current;
    if (!element) return;
    let lastPinchAt = 0;
    let pinchedSize = 1;
    let zoomBefore = 1;
    let lastRollAt = 0;
    let canTurn = false;
    let travelled = 0;

    const changeSize = (event: WheelEvent) => {
      const { view, zoom, textSize } = get().look;
      // A pinch comes in many tiny steps. Add them up, or rounding the text size would lose them.
      if (event.timeStamp - lastPinchAt > 180) {
        pinchedSize = view === 'text' ? textSize : zoom;
        zoomBefore = zoom;
      }
      lastPinchAt = event.timeStamp;
      // The wheel of a mouse comes in a few big steps, so limit each one.
      const step = Math.min(10, Math.max(-10, -event.deltaY));
      pinchedSize *= Math.exp(step * 0.01);
      if (view === 'text') changeTextSize(pinchedSize, event.clientY);
      else changeZoom(settleZoom(pinchedSize, zoomBefore), event.clientX, event.clientY);
    };

    const turnAtEdge = (event: WheelEvent) => {
      if (!currentPanel) return;
      const { scrollTop, scrollHeight, clientHeight } = currentPanel;
      const isAtEdge =
        event.deltaY > 0 ? scrollTop + clientHeight >= scrollHeight - 2 : scrollTop <= 1;
      // Only a roll that starts at the edge turns the page, and only once.
      const isNewRoll = event.timeStamp - lastRollAt > 180;
      lastRollAt = event.timeStamp;
      if (isNewRoll) {
        canTurn = isAtEdge;
        travelled = 0;
      }
      if (!canTurn || !isAtEdge) return;
      // In mode 1, deltaY counts lines and not pixels.
      travelled += event.deltaMode === 1 ? event.deltaY * 30 : event.deltaY;
      if (Math.abs(travelled) < 50) return;
      canTurn = false;
      const { page, book } = get();
      const next = page + Math.sign(travelled);
      if (!book || next < 0 || next >= book.pageCount) return;
      if (next < page) turnBack();
      else turnTo(next);
    };

    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey) {
        event.preventDefault();
        changeSize(event);
        return;
      }
      // Two fingers sideways on a trackpad scroll the strip.
      if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
        releaseStrip();
        return;
      }
      turnAtEdge(event);
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [strip]);
}

/**
 * Pinches are not exact, so one that ends near 100% snaps to it. A pinch doesn't go below 100%,
 * or below the size the page already had.
 */
function settleZoom(zoom: number, zoomBefore: number): number {
  const wanted = Math.max(zoom, Math.min(1, zoomBefore));
  return Math.abs(wanted - 1) < 0.04 ? 1 : wanted;
}

type Pinch = {
  panel: HTMLElement | null;
  paper: HTMLElement | null;
  distance: number;
  zoom: number;
  textSize: number;
  x: number;
  y: number;
};

const fingerDistance = (touches: TouchList) =>
  Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);

/** Two fingers change the size of the page, or of the letters in the large-text view. */
function usePinch(strip: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const element = strip.current;
    if (!element) return;
    let start: Pinch | null = null;
    let scale = 1;

    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 2) return;
      event.preventDefault();
      const { zoom, textSize } = get().look;
      const first = event.touches[0];
      const second = event.touches[1];
      const paper = currentPanel?.querySelector<HTMLElement>('.paper') ?? null;
      start = {
        panel: currentPanel,
        paper,
        distance: fingerDistance(event.touches),
        zoom,
        textSize,
        x: (first.clientX + second.clientX) / 2,
        y: (first.clientY + second.clientY) / 2,
      };
      scale = 1;
      if (!paper) return;
      const box = paper.getBoundingClientRect();
      paper.style.transformOrigin = `${start.x - box.left}px ${start.y - box.top}px`;
    };

    const onTouchMove = (event: TouchEvent) => {
      if (!start || event.touches.length !== 2) return;
      event.preventDefault();
      scale = fingerDistance(event.touches) / start.distance;
      if (get().look.view === 'text') {
        changeTextSize(start.textSize * scale, start.y);
        return;
      }
      // Only stretch the paper for now. It is drawn in the new size when the fingers let go.
      const smallest = 0.9 / Math.max(1, start.zoom);
      scale = Math.min(zoomLimits.most / start.zoom, Math.max(smallest, scale));
      if (start.paper) start.paper.style.transform = `scale(${scale})`;
    };

    const onTouchEnd = () => {
      if (!start) return;
      const { panel, paper, x, y, zoom } = start;
      start = null;
      if (!paper || get().look.view === 'text') return;
      paper.style.transform = '';
      // The page can turn during a pinch, because it follows whoever reads aloud.
      if (panel === currentPanel) changeZoom(settleZoom(zoom * scale, zoom), x, y);
    };

    element.addEventListener('touchstart', onTouchStart, { passive: false });
    element.addEventListener('touchmove', onTouchMove, { passive: false });
    element.addEventListener('touchend', onTouchEnd);
    element.addEventListener('touchcancel', onTouchEnd);
    return () => {
      element.removeEventListener('touchstart', onTouchStart);
      element.removeEventListener('touchmove', onTouchMove);
      element.removeEventListener('touchend', onTouchEnd);
      element.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [strip]);
}
