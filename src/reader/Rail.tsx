import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { turnTo } from '../room/together.ts';
import { useApp } from '../state.ts';
import { Avatar, inkOf } from '../ui/Profile.tsx';
import { spreadPins } from './railLayout.ts';

/** The book from the first page to the last. Drag to move, and see which page everyone is on. */
export function Rail() {
  const book = useApp((state) => state.book)!;
  const page = useApp((state) => state.page);
  const table = useApp((state) => state.table);
  const together = useApp((state) => state.together);
  const others = useApp((state) => state.others);
  const ink = useApp((state) => state.ink);
  const bookmarks = useApp((state) => state.bookmarks);
  const track = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [dragged, setDragged] = useState<number | null>(null);
  const lastPage = book.pageCount - 1;
  const partOf = (one: number) => (lastPage === 0 ? 0 : one / lastPage);

  useLayoutEffect(() => {
    const element = track.current!;
    const measure = () => setWidth(element.clientWidth);
    measure();
    const watcher = new ResizeObserver(measure);
    watcher.observe(element);
    return () => watcher.disconnect();
  }, []);

  const pageUnder = (event: PointerEvent) => {
    const box = track.current!.getBoundingClientRect();
    const part = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    return Math.round(part * lastPage);
  };
  const shown = dragged ?? page;
  const companions = together ? Object.keys(others).filter((id) => others[id].book === table?.book?.id) : [];
  // My own handle keeps its true place and the faces make room for it.
  const places = spreadPins(
    companions.map((id) => ({ id, at: partOf(others[id].page) })),
    width,
    30,
    partOf(shown) * width,
  );
  const chapter = dragged === null ? undefined : book.chapters.filter((one) => one.page <= dragged).at(-1);

  return (
    <div className={dragged === null ? 'rail' : 'rail dragging'}>
      <div
        className="rail-touch"
        role="slider"
        tabIndex={0}
        aria-label="Page"
        aria-valuemin={1}
        aria-valuemax={book.pageCount}
        aria-valuenow={shown + 1}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          setDragged(pageUnder(event));
        }}
        onPointerMove={(event) => dragged !== null && setDragged(pageUnder(event))}
        onPointerUp={() => {
          if (dragged !== null) turnTo(dragged);
          setDragged(null);
        }}
        onPointerCancel={() => setDragged(null)}
      >
        <div className="rail-track" ref={track}>
          <span className="rail-done" style={{ transform: `scaleX(${partOf(shown)})`, background: inkOf(ink) }} />
          {bookmarks.map((one) => (
            <span key={one} className="rail-bookmark" style={{ left: `${partOf(one) * 100}%` }} />
          ))}
          <span className="rail-handle" style={{ transform: `translateX(${partOf(shown) * width}px)` }}>
            <span className="rail-knob" style={{ background: inkOf(ink) }} />
          </span>
        </div>
        <span className="rail-count">
          {shown + 1} <span>of {book.pageCount}</span>
        </span>
      </div>
      <div className="rail-faces">
        {/* A frame reloads when it moves inside the page, so the order here never changes. */}
        {[...companions].sort().map((id) => (
          <button
            key={id}
            className="rail-face"
            style={{ transform: `translateX(${places[id]}px)` }}
            aria-label={`Go to page ${others[id].page + 1}, where this person is`}
            onClick={() => turnTo(others[id].page)}
          >
            <Avatar id={id} size={26} />
          </button>
        ))}
      </div>
      {dragged !== null && (
        <div className="rail-bubble">
          <b>Page {dragged + 1}</b>
          {chapter && <span>{chapter.title}</span>}
        </div>
      )}
    </div>
  );
}
