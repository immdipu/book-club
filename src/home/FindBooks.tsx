import { ArrowLeft, Search, X } from 'lucide-react';
import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { openFound } from '../book/openBook.ts';
import {
  browseBooks,
  type FoundBook,
  loadBooksFor,
  searchBooks,
  shelvesOf,
} from '../find/bookList.ts';
import { coverOf, openBookDrawing } from '../find/covers.ts';
import { startReading } from '../room/opening.ts';
import { set, useApp } from '../state.ts';

/** The browser draws the way from the old screen to the new one, as home.css says. An old browser just shows the new one. */
function smoothly(change: () => void) {
  if (!document.startViewTransition) {
    change();
    return;
  }
  const transition = document.startViewTransition(() => flushSync(change));
  // It fails when something interrupts the movement. The new screen is there anyway.
  transition.ready.catch(() => {});

  // While it moves, the browser gives every tap to the whole page. So a tap ends the movement.
  const end = () => transition.skipTransition();
  // And the second click of a double click does not take the cursor out of the field.
  const keepCursor = (event: Event) => event.preventDefault();
  window.addEventListener('pointerdown', end);
  window.addEventListener('mousedown', keepCursor);
  void transition.finished.finally(() => {
    window.removeEventListener('pointerdown', end);
    window.removeEventListener('mousedown', keepCursor);
  });
}

export function SearchField() {
  const query = useApp((state) => state.bookQuery);
  const topic = useApp((state) => state.topic);
  const input = useRef<HTMLInputElement>(null);
  const open = () => {
    if (topic === null) smoothly(() => set({ topic: '' }));
  };
  const close = () => {
    input.current?.blur();
    if (topic === null) return;
    // Or the books that were above the field would move through it.
    input.current?.closest('.home')?.scrollTo(0, 0);
    smoothly(() => set({ bookQuery: '', topic: null }));
  };
  const clear = () => {
    set({ bookQuery: '' });
    input.current?.focus();
  };
  return (
    <div className="find">
      {topic !== null ? (
        <button className="find-button" aria-label="Close the search" onClick={close}>
          <ArrowLeft size={19} aria-hidden="true" />
        </button>
      ) : (
        <Search size={19} aria-hidden="true" />
      )}
      <input
        ref={input}
        value={query}
        placeholder="Search 75,000 free books"
        aria-label="Search free books"
        inputMode="search"
        enterKeyHint="search"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        maxLength={100}
        // Not on focus, or nobody could pass the field with the Tab key.
        // A moment before the tap counts. So the list is often there already, and the books open smoothly.
        onPointerEnter={() => loadBooksFor('').catch(() => {})}
        onClick={open}
        onChange={(event) => set({ bookQuery: event.target.value, topic: topic ?? '' })}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            if (query) clear();
            else close();
          }
          // Hides the keyboard of a phone.
          if (event.key === 'Enter') event.currentTarget.blur();
        }}
      />
      {query && (
        <button className="find-button" aria-label="Clear the search" onClick={clear}>
          <X size={18} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

type Loaded = { query: string; isComplete: boolean };

/** Loads the books for these words. Returns null until they are there or have failed. Another topic tries again. */
function useBooksFor(query: string, topic = ''): Loaded | null {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  useEffect(() => {
    let isGone = false;
    const show = (isComplete: boolean) => {
      if (!isGone) setLoaded({ query, isComplete });
    };
    // Waits for a pause in the typing, so nothing is downloaded for half a word.
    const wait = query ? 300 : 0;
    const pause = setTimeout(() => {
      loadBooksFor(query).then(
        () => show(true),
        () => show(false),
      );
    }, wait);
    return () => {
      isGone = true;
      clearTimeout(pause);
    };
  }, [query, topic]);
  return loaded?.query === query ? loaded : null;
}

export function FoundBooks() {
  // Typing goes on while a slow phone is still searching.
  const query = useDeferredValue(useApp((state) => state.bookQuery.trim()));
  const loaded = useBooksFor(query);
  // `loaded` is here because the rare books come a moment after the popular ones.
  const { books, isOnlyClose } = useMemo(() => searchBooks(query), [query, loaded]);

  if (books.length > 0 && !isOnlyClose) return <FoundList books={books} />;
  if (!loaded) return <p className="found-nothing">Searching…</p>;
  if (!loaded.isComplete) return <ListFailed />;
  return (
    <>
      <p className="found-nothing">
        <b>
          {books.length > 0 ? 'No exact match' : 'No free book found'} for “{query}”.
        </b>
        Newer books still have copyright, so they are not here. If you have the PDF, you can open it
        in this app.
      </p>
      {books.length > 0 && (
        <section className="shelf">
          <h2>Close to your search</h2>
          <FoundList books={books.slice(0, 5)} />
        </section>
      )}
      <section className="shelf">
        <h2>Popular books</h2>
        <Books className="book-grid" books={browseBooks('').slice(0, 12)} />
      </section>
    </>
  );
}

const ListFailed = () => (
  <p className="found-nothing">
    The list of books couldn’t load. Check your connection and try again.
  </p>
);

/** The letters are explained in topics.ts. */
const shownTopics = [
  { letter: '', name: 'Popular' },
  { letter: '+', name: 'Easy to read' },
  { letter: 'l', name: 'Love' },
  { letter: 'q', name: 'Philosophy' },
  { letter: 'e', name: 'Detective' },
  { letter: 'a', name: 'Adventure' },
  { letter: 'c', name: 'Children' },
  { letter: 'A', name: 'Picture books' },
  { letter: 'w', name: 'Scary' },
  { letter: 'x', name: 'Fantasy' },
  { letter: 'u', name: 'Funny' },
  { letter: 'y', name: 'Short stories' },
  { letter: 'B', name: 'Textbooks' },
];

/** What people see before they type: kinds of books, and the popular ones of each kind. */
export function BrowseBooks() {
  const topic = useApp((state) => state.topic) ?? '';
  const loaded = useBooksFor('', topic);
  const shelves = useMemo(() => shelvesOf(topic), [topic, loaded]);
  const buttons = useRef<HTMLDivElement>(null);
  // Also after coming back from a book. In the middle, it shows that there are more kinds at both sides.
  useLayoutEffect(() => {
    const chosen = buttons.current?.querySelector('[aria-pressed="true"]');
    chosen?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }, [topic]);
  return (
    <div className="browse">
      <div ref={buttons} className="topics" role="group" aria-label="Kinds of books">
        {shownTopics.map(({ letter, name }) => (
          <button
            key={letter}
            aria-pressed={letter === topic}
            onClick={() => {
              set({ topic: letter });
              // Hides the keyboard of a phone.
              if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
            }}
          >
            {name}
          </button>
        ))}
      </div>
      {shelves.map(({ name, books }) =>
        name === '' ? (
          <Books key={topic} className="book-grid" books={books} />
        ) : (
          <section key={name} className="shelf">
            <h2>{name}</h2>
            <Books className="shelf-books" books={books} />
          </section>
        ),
      )}
      {shelves.length === 0 && !loaded && <p className="found-nothing">Loading…</p>}
      {loaded && !loaded.isComplete && <ListFailed />}
    </div>
  );
}

/** "Frankenstein; or, The modern Prometheus" is too long for the place below a cover. */
const shortTitle = (title: string) => title.split(/[;:(]| — /)[0].trim() || title;

function Books({ books, className }: { books: FoundBook[]; className: string }) {
  return (
    <ul className={className}>
      {books.map((book) => (
        <li key={book.id}>
          <button className="book" onClick={() => openIt(book)}>
            <span className="cover">
              <FoundCover book={book} />
              {!book.cover && (
                <span className="cover-words" aria-hidden="true">
                  <b>{shortTitle(book.title)}</b>
                  <span>{book.author}</span>
                </span>
              )}
            </span>
            <span className="book-title">{shortTitle(book.title)}</span>
            <span className="book-note">{book.author}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

const FoundList = ({ books }: { books: FoundBook[] }) => (
  <ul className="found">
    {books.map((book) => (
      <li key={book.id}>
        <FoundRow book={book} />
      </li>
    ))}
  </ul>
);

const openIt = (book: FoundBook) => void startReading((signal) => openFound(book, signal));

function FoundRow({ book }: { book: FoundBook }) {
  const notes = notesOf(book);
  return (
    <button className="found-book" onClick={() => openIt(book)}>
      <FoundCover book={book} />
      <span className="found-text">
        <span className="found-title">{book.title}</span>
        {book.author && <span className="found-author">{book.author}</span>}
        {notes && <span className="found-note">{notes}</span>}
      </span>
    </button>
  );
}

const languageNames = new Intl.DisplayNames(['en'], { type: 'language' });

function notesOf(book: FoundBook): string {
  const notes: string[] = [];
  if (book.pdf) notes.push(book.cover ? 'picture book' : 'textbook');
  if (book.megabytes) notes.push(`${book.megabytes} MB`);
  if (book.language) notes.push(`in ${languageNames.of(book.language)}`);
  if (book.isEasy && !book.pdf) notes.push('easy to read');
  if (book.isFreeInUsaOnly) notes.push('may have copyright in your country');
  const text = notes.join(', ');
  return text.slice(0, 1).toUpperCase() + text.slice(1);
}

function FoundCover({ book }: { book: FoundBook }) {
  if (book.cover) {
    return (
      <img
        className="found-cover"
        src={book.cover}
        alt=""
        loading="lazy"
        onLoad={(event) => event.currentTarget.animate({ opacity: [0, 1] }, 200)}
      />
    );
  }
  const { cloth, drawing } = coverOf(Number(book.id.split('/')[1]) || book.title.length);
  return (
    <svg
      className="found-cover"
      viewBox="0 42 288 411.6"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <path fill={cloth} d="M0 0H288V453.6H0Z" />
      <path fill={drawing} d={openBookDrawing.left} />
      <path fill={drawing} d={openBookDrawing.right} opacity="0.75" />
    </svg>
  );
}
