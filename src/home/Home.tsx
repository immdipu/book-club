import { FileUp, X } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { freeBookCover, freeBooks } from '../book/freeBooks.ts';
import { openFile, openFree, openSaved } from '../book/openBook.ts';
import { forgetBook } from '../book/shelf.ts';
import type { SavedBook } from '../book/storage.ts';
import { loadPdfJs } from '../pdf/pdf.ts';
import { joinTable, startReading } from '../room/opening.ts';
import { canJoin, companions } from '../room/permissions.ts';
import { useApp } from '../state.ts';
import { Avatar, inkOf } from '../ui/Profile.tsx';

export function Home() {
  const library = useApp((state) => state.library);
  const canKeepBooks = useApp((state) => state.canKeepBooks);
  const people = useApp((state) => state.people);
  const ink = useApp((state) => state.ink);
  const isRoomReading = useApp((state) => canJoin(state) && companions(state).length > 0);

  // Gets ready to open a book while this person looks at the shelf. When others are here, the pages they read may be
  // on their way, and those go first.
  const isAlone = people.length < 2;
  useEffect(() => {
    const timer = setTimeout(() => loadPdfJs().catch(() => {}), isAlone ? 500 : 3000);
    return () => clearTimeout(timer);
  }, [isAlone]);

  return (
    <main className="home" style={{ ['--mine' as string]: inkOf(ink) }}>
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
          <span>Open a book,</span>
          <br />
          <span>read it together</span>
        </h1>
        {isRoomReading && <NowReading />}
        <OpenButton isFirst={!isRoomReading} />
        <p className="home-note">
          Everyone who opens Book Club here can read the whole PDF. Only share PDFs you’re allowed
          to share.
        </p>
      </section>

      <div className="shelves">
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
              <Cover src={freeBookCover(book.id)} title={book.title} cloth={book.cloth} />
              <span className="book-title">{book.title}</span>
              <span className="book-note">{book.level}</span>
            </button>
          ))}
        </Shelf>
      </div>
    </main>
  );
}

const pickerId = 'pick-pdf';

function OpenButton({ isFirst }: { isFirst: boolean }) {
  return (
    <button
      className={isFirst ? 'primary big' : 'quiet big'}
      onClick={() => document.getElementById(pickerId)?.click()}
    >
      <FileUp size={22} aria-hidden="true" />
      Open a PDF
    </button>
  );
}

/** Stays when the shelf goes away: the room may open a book while this person is still looking for their file. */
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

/** The room is reading, but I went back to the books. */
function NowReading() {
  const book = useApp((state) => state.table?.book);
  const readers = useApp(useShallow(companions));
  return (
    <button className="now-reading" onClick={() => void joinTable()}>
      <span className="faces">
        {readers.slice(0, 4).map((id) => (
          <Avatar key={id} id={id} size={32} />
        ))}
      </span>
      <span className="now-reading-text">
        <b>Read with the room</b>
        <span>{book?.title}</span>
      </span>
    </button>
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
  cloth,
}: {
  src: string;
  title: string;
  progress?: number;
  cloth?: string;
}) {
  return (
    <span className="cover" style={{ background: cloth }}>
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
        onClick={() => forgetBook(book)}
      >
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
