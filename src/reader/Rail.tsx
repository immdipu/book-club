import { type PointerEvent, type RefObject, useLayoutEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { otherReaders, readerOf } from '../room/permissions.ts';
import { turnTo } from '../room/turns.ts';
import { useApp } from '../state.ts';
import { Avatar, inkOf } from '../ui/Profile.tsx';
import { spreadPins } from './railLayout.ts';

const maxFaces = 3;
const faceStep = 8;
/** On a shorter rail the faces would cover each other, so people are shown as dots. */
const shortRailWidth = 225;

/** Where a page is on the rail, from 0 to 1. */
const positionOf = (page: number, lastPage: number) => (lastPage === 0 ? 0 : page / lastPage);

/** A slider over all pages of the book, with the people who are on other pages. */
export function Rail() {
  const book = useApp((state) => state.book)!;
  const page = useApp((state) => state.page);
  const bookmarks = useApp((state) => state.bookmarks);
  const track = useRef<HTMLDivElement>(null);
  const width = useWidth(track);
  const [draggedPage, setDraggedPage] = useState<number | null>(null);
  const isDragging = draggedPage !== null;
  const shownPage = draggedPage ?? page;
  const lastPage = book.pageCount - 1;
  const position = positionOf(shownPage, lastPage);
  const isShort = width < shortRailWidth;

  const pageUnder = (event: PointerEvent) => {
    const box = track.current!.getBoundingClientRect();
    const part = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    return Math.round(part * lastPage);
  };

  return (
    <div className={`rail ${isShort ? 'short' : ''} ${isDragging ? 'dragging' : ''}`}>
      <div
        className="rail-touch"
        onPointerDown={(event) => {
          // A tap on the page number at the end must not go to the last page.
          const isOnNumber = event.clientX > track.current!.getBoundingClientRect().right + 12;
          if (event.button !== 0 || isOnNumber) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          setDraggedPage(pageUnder(event));
        }}
        onPointerMove={(event) => {
          if (isDragging) setDraggedPage(pageUnder(event));
        }}
        onPointerUp={() => {
          if (isDragging) turnTo(draggedPage);
          setDraggedPage(null);
        }}
        onPointerCancel={() => setDraggedPage(null)}
      >
        {/* Android moves a tap to a focusable element close by. Only the thin track can take the focus, or the
            slider would get the taps on the words next to it. */}
        <div
          className="rail-track"
          ref={track}
          role="slider"
          tabIndex={0}
          aria-label="Page"
          aria-valuemin={1}
          aria-valuemax={book.pageCount}
          aria-valuenow={shownPage + 1}
        >
          <span className="rail-done" style={{ transform: `scaleX(${position})` }} />
          {bookmarks.map((bookmark) => (
            <span
              key={bookmark}
              className="rail-bookmark"
              style={{ left: `${positionOf(bookmark, lastPage) * 100}%` }}
            />
          ))}
          <span className="rail-handle" style={{ transform: `translateX(${position * width}px)` }}>
            <span className="rail-knob" />
          </span>
        </div>
        <span
          className="rail-count"
          style={{ ['--digits' as string]: String(book.pageCount).length }}
        >
          {shownPage + 1} <span>of {book.pageCount}</span>
        </span>
      </div>
      <RailFaces shownPage={shownPage} lastPage={lastPage} width={width} isShort={isShort} />
      {isDragging && <RailBubble page={draggedPage} />}
    </div>
  );
}

type RailFacesProps = { shownPage: number; lastPage: number; width: number; isShort: boolean };

function RailFaces({ shownPage, lastPage, width, isShort }: RailFacesProps) {
  const readers = useApp(useShallow((state) => (state.together ? otherReaders(state) : [])));
  const others = useApp((state) => state.others);
  const hasReader = useApp((state) => readerOf(state) !== null);
  const roomPage = useApp((state) => state.table?.page ?? 0);

  // Followers are about to be on the room's page. Their faces stay with it, or they would jump at every turn.
  const pageOf = (id: string) => (hasReader && others[id].following ? roomPage : others[id].page);

  // People on the same page stand together. Those on the page shown here need no face.
  const groups = new Map<number, string[]>();
  for (const id of readers) {
    const page = pageOf(id);
    if (page !== shownPage) groups.set(page, [...(groups.get(page) ?? []), id]);
  }
  const groupSizes = [...groups.values()].map((ids) => ids.length);
  const largestGroup = Math.min(maxFaces, Math.max(1, ...groupSizes));

  // Wider than a dot, so that no dot lies on the handle and takes the finger that wants to drag it.
  const pinSize = isShort ? 20 : 26;
  const handle = positionOf(shownPage, lastPage) * width;
  const places = spreadPins(
    [...groups.keys()].map((page) => ({ id: String(page), at: positionOf(page, lastPage) })),
    width,
    pinSize,
    (largestGroup - 1) * faceStep,
    handle,
  );

  return (
    <div className="rail-faces">
      {/* An iframe reloads when it moves in the DOM, so the order here never changes. */}
      {[...readers].sort().map((id) => {
        const page = pageOf(id);
        const place = (groups.get(page) ?? []).indexOf(id);
        const isShown = place >= 0 && place < maxFaces;
        const x = isShown ? places[page] + place * faceStep : handle;
        return (
          <button
            key={id}
            className={isShown ? 'rail-face' : 'rail-face away'}
            style={{ transform: `translateX(${x}px)`, zIndex: maxFaces - place }}
            aria-label={`Go to page ${page + 1}, where this person is`}
            onClick={() => turnTo(page)}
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
  );
}

function RailBubble({ page }: { page: number }) {
  const book = useApp((state) => state.book)!;
  const chapter = book.chapters.filter((chapter) => chapter.page <= page).at(-1);
  return (
    <div className="rail-bubble">
      <b>Page {page + 1}</b>
      {chapter && <span>{chapter.title}</span>}
    </div>
  );
}

function useWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current!;
    const measure = () => setWidth(element.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return width;
}
