import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { spreadPins } from './railLayout.ts';
import { companions, readerOf } from '../room/permissions.ts';
import { turnTo } from '../room/turns.ts';
import { useApp } from '../state.ts';
import { Avatar, inkOf } from '../ui/Profile.tsx';

const mostFaces = 3;
const faceStep = 8;
/** On a shorter rail than this, faces would cover each other. People are dots in their own colour there. */
const shortRail = 225;

/** The book from the first page to the last. Drag to move, and see who is on another page. */
export function Rail() {
  const book = useApp((state) => state.book)!;
  const page = useApp((state) => state.page);
  const readers = useApp(useShallow((state) => (state.together ? companions(state) : [])));
  const others = useApp((state) => state.others);
  const hasReader = useApp((state) => readerOf(state) !== null);
  const roomPage = useApp((state) => state.table?.page ?? 0);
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
  // Whoever follows is about to be on the room's page. Their face stays with it, or it would jump up at every turn.
  const pageOf = (id: string) => (hasReader && others[id].following ? roomPage : others[id].page);
  // People on the same page stand together. The ones on my page are with me, so they need no face here.
  const groups = new Map<number, string[]>();
  for (const id of readers) {
    const where = pageOf(id);
    if (where !== shown) groups.set(where, [...(groups.get(where) ?? []), id]);
  }
  const isShort = width < shortRail;
  // More than a dot needs, or dots would lie on my handle and take the finger that wants to pull it.
  const pinSize = isShort ? 20 : 26;
  const largestGroup = Math.min(
    mostFaces,
    Math.max(1, ...[...groups.values()].map((ids) => ids.length)),
  );
  // My own handle keeps its true place and the faces make room for it.
  const handle = partOf(shown) * width;
  const places = spreadPins(
    [...groups.keys()].map((where) => ({ id: String(where), at: partOf(where) })),
    width,
    pinSize,
    (largestGroup - 1) * faceStep,
    handle,
  );
  const chapter =
    dragged === null ? undefined : book.chapters.filter((one) => one.page <= dragged).at(-1);

  return (
    <div className={`rail ${isShort ? 'short' : ''} ${dragged === null ? '' : 'dragging'}`}>
      <div
        className="rail-touch"
        onPointerDown={(event) => {
          // The number at the end looks like a part of the slider, but a tap there must not go to the last page.
          const isOnNumber = event.clientX > track.current!.getBoundingClientRect().right + 12;
          if (event.button !== 0 || isOnNumber) return;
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
        {/* Android gives taps close to whatever takes the focus to that thing. So only the thin line does, or the
            slider would get the taps on the words next to it. */}
        <div
          className="rail-track"
          ref={track}
          role="slider"
          tabIndex={0}
          aria-label="Page"
          aria-valuemin={1}
          aria-valuemax={book.pageCount}
          aria-valuenow={shown + 1}
        >
          <span className="rail-done" style={{ transform: `scaleX(${partOf(shown)})` }} />
          {bookmarks.map((one) => (
            <span key={one} className="rail-bookmark" style={{ left: `${partOf(one) * 100}%` }} />
          ))}
          <span
            className="rail-handle"
            style={{ transform: `translateX(${partOf(shown) * width}px)` }}
          >
            <span className="rail-knob" />
          </span>
        </div>
        <span
          className="rail-count"
          style={{ ['--digits' as string]: String(book.pageCount).length }}
        >
          {shown + 1} <span>of {book.pageCount}</span>
        </span>
      </div>
      <div className="rail-faces">
        {/* A frame reloads when it moves inside the page, so the order here never changes. */}
        {[...readers].sort().map((id) => {
          const where = pageOf(id);
          const group = groups.get(where) ?? [];
          const place = group.indexOf(id);
          const isShown = place >= 0 && place < mostFaces;
          return (
            <button
              key={id}
              className={isShown ? 'rail-face' : 'rail-face away'}
              style={{
                transform: `translateX(${isShown ? places[where] + place * faceStep : handle}px)`,
                zIndex: mostFaces - place,
              }}
              aria-label={`Go to page ${where + 1}, where this person is`}
              onClick={() => turnTo(where)}
            >
              {isShort ? (
                <span className="rail-dot" style={{ background: inkOf(others[id].ink) }} />
              ) : (
                <Avatar id={id} size={20} />
              )}
            </button>
          );
        })}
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
