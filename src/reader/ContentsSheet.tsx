import { Search, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { findOnPage, type Hit } from '../book/search.ts';
import { toggleBookmark } from '../reading.ts';
import { removeMark, turnTo } from '../room/together.ts';
import { get, set, useApp, type Place } from '../state.ts';
import { inkOf } from '../ui/Profile.tsx';
import { Sheet } from '../ui/Sheet.tsx';

type Tab = 'chapters' | 'marks' | 'words';

const goTo = (page: number) => {
  set({ sheet: null });
  turnTo(page);
};

let foundTimer: ReturnType<typeof setTimeout>;

/** Goes to some words and rings them for a moment. */
const goToWords = (words: Place) => {
  goTo(words.page);
  set({ found: { page: words.page, from: words.from, to: words.to } });
  clearTimeout(foundTimer);
  foundTimer = setTimeout(() => set({ found: null }), 3000);
};

export function ContentsSheet() {
  const book = useApp((state) => state.book)!;
  const page = useApp((state) => state.page);
  const [tab, setTab] = useState<Tab>(book.chapters.length > 0 ? 'chapters' : 'marks');
  const [query, setQuery] = useState('');
  const canSearch = book.pages.kind === 'here';
  const { hits, isSearching } = useSearch(query);
  const isAsking = query.trim().length > 1;
  const currentChapter = book.chapters.filter((one) => one.page <= page).at(-1);
  const list = useRef<HTMLDivElement>(null);

  // A long list opens at the chapter being read.
  useLayoutEffect(() => {
    const current = list.current?.querySelector('.current');
    if (!list.current || !current) return;
    const distance = current.getBoundingClientRect().top - list.current.getBoundingClientRect().top;
    list.current.scrollTop = distance - list.current.clientHeight / 3;
  }, [tab, isAsking]);

  return (
    <Sheet title="Contents" isTall>
      {canSearch && (
        <div className="search">
          <Search size={18} aria-hidden="true" />
          <input
            type="text"
            inputMode="search"
            enterKeyHint="search"
            placeholder="Search this book"
            aria-label="Search this book"
            autoComplete="off"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          {query && (
            <button className="icon" aria-label="Clear" onClick={() => setQuery('')}>
              <X size={17} aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      {isAsking ? (
        <div className="list" aria-live="polite">
          {hits.map((hit) => (
            <button key={`${hit.page}-${hit.from}`} onClick={() => goToWords(hit)}>
              <span>
                {hit.before} <mark>{hit.match}</mark> {hit.after}
              </span>
              <small>{hit.page + 1}</small>
            </button>
          ))}
          {hits.length === 0 && <p className="empty">{isSearching ? 'Searching…' : `“${query.trim()}” is not in this book.`}</p>}
        </div>
      ) : (
        <>
          <div className="choice" role="group" aria-label="Show">
            <button aria-pressed={tab === 'chapters'} onClick={() => setTab('chapters')}>
              Contents
            </button>
            <button aria-pressed={tab === 'marks'} onClick={() => setTab('marks')}>
              Highlights
            </button>
            <button aria-pressed={tab === 'words'} onClick={() => setTab('words')}>
              Words
            </button>
          </div>
          <div className="list" ref={list}>
            {tab === 'chapters' &&
              book.chapters.map((chapter, index) => (
                <button
                  key={index}
                  className={chapter === currentChapter ? 'current' : undefined}
                  style={{ paddingLeft: 12 + chapter.depth * 18 }}
                  onClick={() => goTo(chapter.page)}
                >
                  <span>{chapter.title}</span>
                  <small>{chapter.page + 1}</small>
                </button>
              ))}
            {tab === 'chapters' && book.chapters.length === 0 && <p className="empty">This PDF has no list of contents.</p>}
            {tab === 'marks' && <MarkList />}
            {tab === 'words' && <WordList />}
          </div>
        </>
      )}
    </Sheet>
  );
}

function MarkList() {
  const marks = useApp((state) => state.marks);
  const bookmarks = useApp((state) => state.bookmarks);
  const me = useApp((state) => state.me);
  if (marks.length + bookmarks.length === 0) {
    return <p className="empty">Words you highlight and pages you bookmark are listed here.</p>;
  }
  const rows = [
    ...bookmarks.map((page) => ({
      page,
      row: (
        <div key={`page ${page}`} className="row">
          <button onClick={() => goTo(page)}>
            <span className="row-bookmark">Bookmark</span>
            <small>{page + 1}</small>
          </button>
          <button className="icon" aria-label="Remove this bookmark" onClick={() => toggleBookmark(page)}>
            <X size={17} aria-hidden="true" />
          </button>
        </div>
      ),
    })),
    ...marks.map((mark) => ({
      page: mark.page,
      row: (
        <div key={mark.id} className="row">
          <button onClick={() => goToWords(mark)}>
            <span className="row-mark" style={{ borderColor: inkOf(mark.ink) }}>
              {mark.text}
            </span>
            <small>{mark.page + 1}</small>
          </button>
          {(mark.by === null || mark.by === me?.id) && (
            <button className="icon" aria-label="Remove this highlight" onClick={() => removeMark(mark.id)}>
              <X size={17} aria-hidden="true" />
            </button>
          )}
        </div>
      ),
    })),
  ];
  return rows.sort((one, two) => one.page - two.page).map((one) => one.row);
}

function WordList() {
  const words = useApp((state) => state.words);
  if (words.length === 0) return <p className="empty">Words you look up are listed here, so you can practise them later.</p>;
  return words.map((one) => (
    <button key={one.word} onClick={() => goTo(one.page)}>
      <span>
        <b>{one.word}</b>
        <span className="row-sentence">{one.sentence}</span>
      </span>
      <small>{one.page + 1}</small>
    </button>
  ));
}

const mostHits = 100;

/** Reads the book page by page, starting where the reader is, and shows results as they come. */
function useSearch(query: string) {
  const [result, setResult] = useState<{ hits: Hit[]; isSearching: boolean }>({ hits: [], isSearching: false });
  useEffect(() => {
    const wanted = query.trim();
    const { book } = get();
    if (wanted.length < 2 || book?.pages.kind !== 'here') {
      setResult({ hits: [], isSearching: false });
      return;
    }
    const { pdf } = book.pages;
    let isCurrent = true;
    const search = async () => {
      let hits: Hit[] = [];
      let shownAt = performance.now();
      setResult({ hits, isSearching: true });
      for (let page = 0; page < book.pageCount && hits.length < mostHits; page += 1) {
        const text = await pdf.text(page).catch(() => null);
        if (!isCurrent) return;
        if (text) hits = hits.concat(findOnPage(text, page, wanted));
        if (performance.now() - shownAt > 120) {
          shownAt = performance.now();
          setResult({ hits, isSearching: true });
        }
      }
      setResult({ hits, isSearching: false });
    };
    const timer = setTimeout(search, 250);
    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [query]);
  return result;
}
