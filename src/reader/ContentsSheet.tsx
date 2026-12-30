import { Search, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { findOnPage, type Hit } from '../book/search.ts';
import { turnTo } from '../room/together.ts';
import { get, set, useApp } from '../state.ts';
import { inkOf } from '../ui/Profile.tsx';
import { Sheet } from '../ui/Sheet.tsx';

type Tab = 'chapters' | 'marks' | 'words';

const goTo = (page: number) => {
  set({ sheet: null });
  turnTo(page);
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

  return (
    <Sheet title="Contents">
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
            <button
              key={`${hit.page}-${hit.from}`}
              onClick={() => {
                goTo(hit.page);
                set({ held: { page: hit.page, from: hit.from, to: hit.to, done: true } });
              }}
            >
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
          <div className="list">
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
  const rows = [
    ...bookmarks.map((page) => ({ key: `b${page}`, page, text: 'Bookmark', ink: null as number | null })),
    ...marks.map((mark) => ({ key: mark.id, page: mark.page, text: mark.text, ink: mark.ink as number | null })),
  ].sort((one, two) => one.page - two.page);
  if (rows.length === 0) return <p className="empty">Words you highlight and pages you bookmark are listed here.</p>;
  return rows.map((row) => (
    <button key={row.key} onClick={() => goTo(row.page)}>
      <span className={row.ink === null ? 'row-bookmark' : 'row-mark'} style={row.ink === null ? undefined : { borderColor: inkOf(row.ink) }}>
        {row.text}
      </span>
      <small>{row.page + 1}</small>
    </button>
  ));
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
