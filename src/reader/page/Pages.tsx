import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type WheelEvent as ReactWheelEvent,
} from 'react';
import { flushSync } from 'react-dom';
import { setZoom } from '../../book/currentBook.ts';
import { PicturePage } from './PicturePage.tsx';
import { TextPage } from './TextPage.tsx';
import { turnTo } from '../../room/turns.ts';
import { changeLook, get, useApp } from '../../state.ts';

export const zoomLimits = { least: 0.25, most: 4 };
export const textSizeLimits = { least: 8, most: 80, step: 2 };

let currentPanel: HTMLElement | null = null;

/** Scrolls inside the page on screen. Returns false when it is already at the end. */
export function scrollPage(distance: number): boolean {
  if (!currentPanel) return false;
  const { scrollTop, scrollHeight, clientHeight } = currentPanel;
  const room = distance > 0 ? scrollHeight - clientHeight - scrollTop : scrollTop;
  if (room < 4) return false;
  currentPanel.scrollBy({ top: distance, behavior: prefersReducedMotion() ? 'instant' : 'smooth' });
  return true;
}

/** The height of the page itself, without the space for the bars. */
const pageHeight = (panel: HTMLElement) =>
  Math.max(1, panel.querySelector('.paper, .flow')?.clientHeight ?? 0);

/** Going back screen by screen, reading goes on at the end of the page before. */
export function turnBack() {
  currentPanel?.previousElementSibling?.scrollTo({ top: 1e6 });
  turnTo(get().page - 1);
}

/** The pointer often rests on the arrow that was just pressed. Rolling there moves the page too. */
export const scrollFromArrow = (event: ReactWheelEvent) => currentPanel?.scrollBy(0, event.deltaY);

export const prefersReducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * All pages lie side by side in one wide strip. Swiping is the browser's own scrolling, so it follows the finger.
 * Keys, buttons and the reader I follow put the strip on a page at once, and the papers slide after it.
 */
export function Pages() {
  const book = useApp((state) => state.book);
  const page = useApp((state) => state.page);
  const view = useApp((state) => state.look.view);
  const minimized = useApp((state) => state.minimized);
  const strip = useRef<HTMLDivElement>(null);
  const papers = useRef<HTMLDivElement>(null);
  /** The page the app itself put on screen. Until the strip rests there, scrolling is not the person's own. */
  const goingTo = useRef<number | null>(null);
  const restTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const turnedAt = useRef(0);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const lastWidth = useRef(0);
  /** The part of the page that is above the screen. It stays the same in every size of the window. */
  const partAbove = useRef(0);

  useLayoutEffect(() => {
    const element = strip.current;
    if (!element) return;
    const measure = () => setSize({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const watcher = new ResizeObserver(measure);
    watcher.observe(element);
    return () => watcher.disconnect();
  }, []);

  const putOn = (wantedPage: number) => {
    const element = strip.current;
    if (!element) return;
    const left = wantedPage * element.clientWidth;
    if (Math.abs(element.scrollLeft - left) >= 1) element.scrollTo({ left, behavior: 'instant' });
  };

  /** Once the strip has been still for a moment, it is the person's again. */
  const waitForRest = () => {
    clearTimeout(restTimer.current);
    restTimer.current = setTimeout(() => {
      goingTo.current = null;
    }, 150);
  };

  /** The strip is already on the new page. The papers start where they were and slide into place. */
  const slideFrom = (distance: number) => {
    papers.current?.animate([{ transform: `translateX(${distance}px)` }, { transform: 'none' }], {
      duration: 280,
      easing: 'cubic-bezier(0.22, 0.8, 0.2, 1)',
    });
  };

  useLayoutEffect(() => {
    const element = strip.current;
    if (!element || size.width === 0) return;
    const wasResized = lastWidth.current !== size.width;
    lastWidth.current = size.width;
    const shown = Math.round(element.scrollLeft / size.width);
    if (!wasResized && shown === page && goingTo.current === null) return;
    goingTo.current = page;
    putOn(page);
    waitForRest();
    const isNeighbour = Math.abs(shown - page) === 1;
    // Someone who flips through quickly wants to see pages, not movement.
    const isFlipping = performance.now() - turnedAt.current < 150;
    turnedAt.current = performance.now();
    if (isNeighbour && !isFlipping && !wasResized && !prefersReducedMotion())
      slideFrom((page - shown) * size.width);
  }, [page, size.width]);
  useEffect(() => () => clearTimeout(restTimer.current), []);

  useLayoutEffect(() => {
    if (currentPanel) partAbove.current = currentPanel.scrollTop / pageHeight(currentPanel);
  }, [page]);
  useLayoutEffect(() => {
    if (!currentPanel) return;
    // The free space below the page grows softly after the small window, but the end of the page needs it at once.
    currentPanel.firstElementChild?.getAnimations()[0]?.finish();
    currentPanel.scrollTop = partAbove.current * pageHeight(currentPanel);
  }, [size, minimized]);

  const rememberPlace = () => {
    // While the window changes its size, the browser moves the page before it has its new place.
    if (!currentPanel || currentPanel.clientHeight !== size.height) return;
    const { scrollTop, scrollHeight, clientHeight } = currentPanel;
    const part = scrollTop / pageHeight(currentPanel);
    // A window that shows more of the page stops earlier. The person's own place is still further down.
    const isAtEnd = scrollTop + clientHeight >= scrollHeight - 1;
    if (!isAtEnd || part > partAbove.current) partAbove.current = part;
  };

  const letGo = () => {
    goingTo.current = null;
  };
  useWheelTurns(strip, letGo);
  usePinch(strip);

  if (!book) return null;

  const onScroll = () => {
    const element = strip.current;
    // While the window changes its size, the browser moves the strip before the pages have their new places.
    if (!element || element.clientWidth !== size.width) return;
    if (goingTo.current !== null) {
      // A swipe that was still rolling out can push the strip a little further.
      putOn(goingTo.current);
      waitForRest();
      return;
    }
    const nearest = Math.round(element.scrollLeft / size.width);
    if (nearest !== get().page) turnTo(nearest);
  };

  const shownPages = [page - 1, page, page + 1].filter((one) => one >= 0 && one < book.pageCount);
  return (
    <>
      <div
        className="strip"
        ref={strip}
        onScroll={onScroll}
        onTouchStart={letGo}
        onPointerDown={letGo}
      >
        <div className="strip-inner" style={{ width: book.pageCount * size.width }}>
          {/* Swipes stop here. These places stay still while the papers slide. */}
          {shownPages.map((one) => (
            <div key={one} className="stop" style={{ left: one * size.width, width: size.width }} />
          ))}
          <div className="papers" ref={papers}>
            {size.width > 0 &&
              shownPages.map((one) => (
                <div
                  key={one}
                  className="panel"
                  style={{ left: one * size.width, width: size.width }}
                  onScroll={one === page ? rememberPlace : undefined}
                  ref={(element) => {
                    if (element && one === page) currentPanel = element;
                  }}
                  aria-hidden={one !== page}
                  inert={one !== page}
                >
                  {view === 'text' ? (
                    <TextPage book={book} page={one} />
                  ) : (
                    <PicturePage book={book} page={one} space={size} />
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

/** Rolling the wheel past the end of a page goes to the next one, once per roll. */
function useWheelTurns(strip: React.RefObject<HTMLDivElement | null>, letGo: () => void) {
  useEffect(() => {
    const element = strip.current;
    if (!element) return;
    let lastAt = 0;
    let canTurn = false;
    let travelled = 0;
    let pinchedAt = 0;
    let pinched = 1;
    let pinchedFrom = 1;
    const roll = (event: WheelEvent) => {
      if (event.ctrlKey) {
        event.preventDefault();
        const { view, zoom, textSize } = get().look;
        // A pinch on a trackpad comes in many tiny steps. They have to add up before the size is rounded.
        if (event.timeStamp - pinchedAt > 180) {
          pinched = view === 'text' ? textSize : zoom;
          pinchedFrom = zoom;
        }
        pinchedAt = event.timeStamp;
        // The wheel of a mouse comes in a few big steps.
        const step = Math.min(10, Math.max(-10, -event.deltaY));
        pinched *= Math.exp(step * 0.01);
        if (view === 'text') changeTextSize(pinched, event.clientY);
        else changeZoom(afterPinch(pinched, pinchedFrom), event.clientX, event.clientY);
        return;
      }
      if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
        // Two fingers sideways on a trackpad: the person scrolls the strip themself.
        letGo();
        return;
      }
      if (!currentPanel) return;
      const { scrollTop, scrollHeight, clientHeight } = currentPanel;
      const isAtEdge =
        event.deltaY > 0 ? scrollTop + clientHeight >= scrollHeight - 2 : scrollTop <= 1;
      const isNewRoll = event.timeStamp - lastAt > 180;
      lastAt = event.timeStamp;
      if (isNewRoll) {
        canTurn = isAtEdge;
        travelled = 0;
      }
      if (!canTurn || !isAtEdge) return;
      travelled += event.deltaMode === 1 ? event.deltaY * 30 : event.deltaY;
      if (Math.abs(travelled) < 50) return;
      canTurn = false;
      const { page, book } = get();
      const next = page + Math.sign(travelled);
      if (!book || next < 0 || next >= book.pageCount) return;
      if (next < page) turnBack();
      else turnTo(next);
    };
    element.addEventListener('wheel', roll, { passive: false });
    return () => element.removeEventListener('wheel', roll);
  }, [strip]);
}

/** Fingers are not exact, so a pinch rests at the usual size, and never makes the page smaller than that. */
function afterPinch(zoom: number, before: number): number {
  const wanted = Math.max(zoom, Math.min(1, before));
  return Math.abs(wanted - 1) < 0.04 ? 1 : wanted;
}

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

/** Changes the size of the letters. The words at this height of the screen stay about where they are. */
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

/** Two fingers: a bigger page, or bigger letters in the large-text view. */
function usePinch(strip: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const element = strip.current;
    if (!element) return;
    type Start = {
      panel: HTMLElement | null;
      paper: HTMLElement | null;
      distance: number;
      zoom: number;
      textSize: number;
      x: number;
      y: number;
    };
    let start: Start | null = null;
    let scale = 1;
    const spread = (touches: TouchList) =>
      Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);

    const begin = (event: TouchEvent) => {
      if (event.touches.length !== 2) return;
      event.preventDefault();
      const { zoom, textSize } = get().look;
      const [one, two] = [event.touches[0], event.touches[1]];
      const paper = currentPanel?.querySelector<HTMLElement>('.paper') ?? null;
      start = {
        panel: currentPanel,
        paper,
        distance: spread(event.touches),
        zoom,
        textSize,
        x: (one.clientX + two.clientX) / 2,
        y: (one.clientY + two.clientY) / 2,
      };
      scale = 1;
      if (!paper) return;
      const box = paper.getBoundingClientRect();
      paper.style.transformOrigin = `${start.x - box.left}px ${start.y - box.top}px`;
    };
    const move = (event: TouchEvent) => {
      if (!start || event.touches.length !== 2) return;
      event.preventDefault();
      scale = spread(event.touches) / start.distance;
      if (get().look.view === 'text') {
        changeTextSize(start.textSize * scale, start.y);
        return;
      }
      scale = Math.min(
        zoomLimits.most / start.zoom,
        Math.max(0.9 / Math.max(1, start.zoom), scale),
      );
      if (start.paper) start.paper.style.transform = `scale(${scale})`;
    };
    const end = () => {
      if (!start) return;
      const { panel, paper, x, y, zoom } = start;
      start = null;
      if (!paper || get().look.view === 'text') return;
      paper.style.transform = '';
      // The reader may have turned the page under my fingers.
      if (panel === currentPanel) changeZoom(afterPinch(zoom * scale, zoom), x, y);
    };
    element.addEventListener('touchstart', begin, { passive: false });
    element.addEventListener('touchmove', move, { passive: false });
    element.addEventListener('touchend', end);
    element.addEventListener('touchcancel', end);
    return () => {
      element.removeEventListener('touchstart', begin);
      element.removeEventListener('touchmove', move);
      element.removeEventListener('touchend', end);
      element.removeEventListener('touchcancel', end);
    };
  }, [strip]);
}
