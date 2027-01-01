import { FileUp, X } from 'lucide-react';
import { type ReactNode, useEffect, useLayoutEffect, useRef } from 'react';
import { freeBookCover, freeBooks } from '../book/freeBooks.ts';
import { openFile, openFree, openSaved } from '../book/openBook.ts';
import { removeFromShelf } from '../book/shelf.ts';
import type { SavedBook } from '../book/storage.ts';
import { loadPdfJs } from '../pdf/pdf.ts';
import { isInsideRoom } from '../room/free4talk.ts';
import { joinTable, startReading } from '../room/opening.ts';
import { isOwner, ownerOf } from '../room/permissions.ts';
import { useApp } from '../state.ts';
import { Avatar, inkOf, Name } from '../ui/Profile.tsx';
import { BrowseBooks, FoundBooks, SearchField } from './FindBooks.tsx';

export function Home() {
  const people = useApp((state) => state.people);
  const ink = useApp((state) => state.ink);
  const canOpen = useApp(isOwner);
  // Free4Talk says who this is a moment after the app has started.
  const isKnown = useApp((state) => state.me !== null) || !isInsideRoom;

  // Load pdf.js early, so a book opens fast. With others in the room it waits, because the pages they are reading
  // may still be loading.
  const isAlone = people.length < 2;
  useEffect(() => {
    const timer = setTimeout(() => loadPdfJs().catch(() => {}), isAlone ? 500 : 3000);
    return () => clearTimeout(timer);
  }, [isAlone]);

  // The best results are at the top.
  const page = useRef<HTMLElement>(null);
  const query = useApp((state) => state.bookQuery);
  const topic = useApp((state) => state.topic);
  useLayoutEffect(() => {
    if (page.current) page.current.scrollTop = 0;
  }, [query, topic]);

  let className = 'home';
  if (!canOpen) className += ' guest';
  if (canOpen && topic !== null) className += ' searching';
  return (
    <main ref={page} className={className} style={{ ['--mine' as string]: inkOf(ink) }}>
      <section className="home-start">
        <div className="home-top">
          <span className="wordmark">Book Club</span>
          <span className="faces">
            {people.slice(0, 6).map((person) => (
              <Avatar key={person.id} id={person.id} size={28} />
            ))}
          </span>
        </div>
        <h1>
          <span>{canOpen ? 'Open a book,' : 'Read a book'}</span>
          <br />
          <span>{canOpen ? 'read it together' : 'together'}</span>
        </h1>
        {isKnown && canOpen && (
          <>
            <OpenButton />
            <p className="home-note">
              Everyone who opens Book Club here can read the whole PDF. Only share PDFs you’re
              allowed to share.
            </p>
          </>
        )}
        {isKnown && !canOpen && <Waiting />}
      </section>
      {isKnown && canOpen && <Shelves />}
    </main>
  );
}

/** Only the owner opens books. For everyone else the book opens by itself. */
function Waiting() {
  const owner = useApp(ownerOf);
  const book = useApp((state) => state.table?.book);
  const isOpening = useApp((state) => state.opening !== null);
  if (book && !isOpening) {
    return (
      <button className="now-reading" onClick={() => void joinTable()}>
        <span className="now-reading-text">
          <b>Read with the room</b>
          <span>{book.title}</span>
        </span>
      </button>
    );
  }
  return (
    <>
      {owner && (
        <p className="choosing">
          <Avatar id={owner} size={32} />
          <span>
            <Name id={owner} width={150} />
            is choosing a book
          </span>
        </p>
      )}
      <p className="home-note">
        {owner && 'It opens here by itself. '}
        To read a PDF of your own, open Book Club yourself.
      </p>
    </>
  );
}

function Shelves() {
  const isSearching = useApp((state) => state.topic !== null);
  const hasWords = useApp((state) => state.bookQuery.trim() !== '');
  const canKeepBooks = useApp((state) => state.canKeepBooks);
  // The free books would jump down under the finger when "Your books" appears above them.
  if (canKeepBooks === null) return null;
  return (
    <div className="shelves">
      <SearchField />
      {isSearching && hasWords && <FoundBooks />}
      {isSearching && !hasWords && <BrowseBooks />}
      {!isSearching && <OwnAndFreeBooks />}
    </div>
  );
}

function OwnAndFreeBooks() {
  const library = useApp((state) => state.library);
  const canKeepBooks = useApp((state) => state.canKeepBooks);
  return (
    <>
      {library.length > 0 && (
        <Shelf
          title="Your books"
          note={
            canKeepBooks
              ? 'Kept only in this browser. It may clear them if space runs low.'
              : 'This browser can’t keep your books, pages and highlights.'
          }
        >
          {library.map((book) => (
            <SavedCover key={book.key} book={book} />
          ))}
        </Shelf>
      )}
      <Shelf title="Free books">
        {freeBooks.map((book) => (
          <button
            key={book.id}
            className="book"
            onClick={() => void startReading((signal) => openFree(book.id, signal))}
          >
            <Cover src={freeBookCover(book.id)} title={book.title} coverColor={book.coverColor} />
            <span className="book-title">{book.title}</span>
            <span className="book-note">{book.level}</span>
          </button>
        ))}
      </Shelf>
    </>
  );
}

const pickerId = 'pick-pdf';

function OpenButton() {
  return (
    <button className="primary big" onClick={() => document.getElementById(pickerId)?.click()}>
      <FileUp size={22} aria-hidden="true" />
      Open a PDF
    </button>
  );
}

/** Not part of Home, because a dropped PDF can open while the file dialog is still open. */
export function PdfPicker() {
  return (
    <input
      id={pickerId}
      type="file"
      accept="application/pdf,.pdf"
      hidden
      onChange={(event) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (file) void startReading((signal) => openFile(file, signal));
      }}
    />
  );
}

function Shelf({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="shelf">
      <h2>{title}</h2>
      {note && <p className="shelf-note">{note}</p>}
      <div className="shelf-books">{children}</div>
    </section>
  );
}

function Cover({
  src,
  title,
  progress,
  coverColor,
}: {
  src: string;
  title: string;
  progress?: number;
  coverColor?: string;
}) {
  return (
    <span className="cover" style={{ background: coverColor }}>
      {src ? (
        <img src={src} alt="" loading="lazy" draggable={false} />
      ) : (
        <span className="cover-blank">{title}</span>
      )}
      {progress !== undefined && progress > 0 && (
        <span className="cover-progress">
          <span style={{ width: `${Math.max(4, progress * 100)}%` }} />
        </span>
      )}
    </span>
  );
}

function SavedCover({ book }: { book: SavedBook }) {
  const progress = book.pageCount > 1 ? book.page / (book.pageCount - 1) : 1;
  return (
    <div className="book-slot">
      <button
        className="book"
        onClick={() => void startReading((signal) => openSaved(book.key, signal))}
      >
        <Cover src={book.cover} title={book.title} progress={progress} />
        <span className="book-title">{book.title}</span>
        <span className="book-note">
          Page {book.page + 1} of {book.pageCount}
        </span>
      </button>
      <button
        className="book-remove"
        aria-label={`Remove ${book.title} from this device`}
        onClick={() => removeFromShelf(book)}
      >
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
