import { Search, X } from 'lucide-react';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { openFound } from '../book/openBook.ts';
import { type FoundBook, loadBooksFor, searchBooks } from '../find/bookList.ts';
import { coverOf, openBookDrawing } from '../find/covers.ts';
import { startReading } from '../room/opening.ts';
import { set, useApp } from '../state.ts';

export function SearchField() {
  const query = useApp((state) => state.bookQuery);
  const input = useRef<HTMLInputElement>(null);
  const clear = () => {
    set({ bookQuery: '' });
    input.current?.focus();
  };
  return (
    <div className="find">
      <Search size={19} aria-hidden="true" />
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
        // Gets the popular books early, so they are there when the first word is typed.
        onFocus={() => void loadBooksFor('').catch(() => {})}
        onChange={(event) => set({ bookQuery: event.target.value })}
        onKeyDown={(event) => {
          if (event.key === 'Escape') clear();
          // Hides the keyboard of a phone.
          if (event.key === 'Enter') event.currentTarget.blur();
        }}
      />
      {query && (
        <button className="find-clear" aria-label="Clear the search" onClick={clear}>
          <X size={18} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

type Loaded = { query: string; isComplete: boolean };

/** Loads the books for these words. Returns null until they are there or have failed. */
function useBooksFor(query: string): Loaded | null {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  useEffect(() => {
    let isGone = false;
    const show = (isComplete: boolean) => {
      if (!isGone) setLoaded({ query, isComplete });
    };
    // Waits for a pause, so nothing is downloaded for half a word.
    const pause = setTimeout(() => {
      loadBooksFor(query).then(
        () => show(true),
        () => show(false),
      );
    }, 300);
    return () => {
      isGone = true;
      clearTimeout(pause);
    };
  }, [query]);
  return loaded?.query === query ? loaded : null;
}

export function FoundBooks() {
  // Typing goes on while a slow phone is still searching.
  const query = useDeferredValue(useApp((state) => state.bookQuery.trim()));
  const loaded = useBooksFor(query);
  // `loaded` is here because the rare books come a moment after the popular ones.
  const books = useMemo(() => searchBooks(query), [query, loaded]);

  if (books.length > 0) {
    return (
      <ul className="found">
        {books.map((book) => (
          <li key={book.id}>
            <FoundRow book={book} />
          </li>
        ))}
      </ul>
    );
  }
  if (!loaded) return <p className="found-nothing">Searching…</p>;
  if (!loaded.isComplete) {
    return (
      <p className="found-nothing">
        The list of books couldn’t load. Check your connection and try again.
      </p>
    );
  }
  return (
    <p className="found-nothing">
      <b>No free book found for “{query}”.</b>
      Newer books still have copyright, so they are not here. If you have the PDF, you can open it
      in this app.
    </p>
  );
}

function FoundRow({ book }: { book: FoundBook }) {
  const notes = notesOf(book);
  return (
    <button
      className="found-book"
      onClick={() => void startReading((signal) => openFound(book, signal))}
    >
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
  if (book.pdf?.megabytes) notes.push(`textbook, ${book.pdf.megabytes} MB`);
  if (book.pdf?.cover) notes.push('picture book');
  if (book.language) notes.push(`in ${languageNames.of(book.language)}`);
  if (book.isEasy && !book.pdf) notes.push('easy to read');
  if (book.isFreeInUsaOnly) notes.push('may have copyright in your country');
  const text = notes.join(', ');
  return text.slice(0, 1).toUpperCase() + text.slice(1);
}

function FoundCover({ book }: { book: FoundBook }) {
  if (book.pdf?.cover) {
    return <img className="found-cover" src={book.pdf.cover} alt="" loading="lazy" />;
  }
  const { cloth, drawing } = coverOf(Number(book.id.split('/')[1]) || book.title.length);
  return (
    <svg className="found-cover" viewBox="0 42 288 411.6" aria-hidden="true">
      <path fill={cloth} d="M0 0H288V453.6H0Z" />
      <path fill={drawing} d={openBookDrawing.left} />
      <path fill={drawing} d={openBookDrawing.right} opacity="0.75" />
    </svg>
  );
}
