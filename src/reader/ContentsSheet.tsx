import { Search, X } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { toggleBookmark } from '../book/currentBook.ts';
import { findOnPage, type Hit } from '../pdf/search.ts';
import { QuizButton } from '../quiz/QuizCard.tsx';
import { removeMark } from '../room/highlights.ts';
import { type Mark, markKey } from '../room/messages.ts';
import { isOwner } from '../room/permissions.ts';
import { turnTo } from '../room/roomPage.ts';
import { get, type Place, set, useApp } from '../state.ts';
import { Avatar } from '../ui/Profile.tsx';
import { Sheet } from '../ui/Sheet.tsx';
import { emojiOf } from './moods.ts';

type Tab = 'chapters' | 'marks' | 'words';
type SearchResult = { hits: Hit[]; isSearching: boolean; isPictures: boolean };

const maxHits = 100;
const noResult: SearchResult = { hits: [], isSearching: true, isPictures: false };

let foundTimer: ReturnType<typeof setTimeout>;

function goTo(page: number) {
  set({ sheet: null });
  turnTo(page);
}

function goToWords({ page, from, to }: Place) {
  goTo(page);
  set({ found: { page, from, to } });
  clearTimeout(foundTimer);
  foundTimer = setTimeout(() => set({ found: null }), 3000);
}

export function ContentsSheet() {
  const book = useApp((state) => state.book)!;
  const page = useApp((state) => state.page);
  const [tab, setTab] = useState<Tab>(book.chapters.length > 0 ? 'chapters' : 'marks');
  const [query, setQuery] = useState('');
  const result = useSearch(query);
  const list = useRef<HTMLDivElement>(null);
  const canSearch = book.pages.kind === 'here';
  const hasQuery = isSearchable(query.trim());
  const currentChapter = book.chapters.filter((chapter) => chapter.page <= page).at(-1);

  // Open a long list at the current chapter.
  useLayoutEffect(() => {
    const current = list.current?.querySelector('.current');
    if (!list.current || !current) return;
    const distance = current.getBoundingClientRect().top - list.current.getBoundingClientRect().top;
    list.current.scrollTop = distance - list.current.clientHeight / 3;
  }, [tab, hasQuery]);

  return (
    <Sheet title="Contents" isTall>
      {canSearch && <SearchField query={query} onChange={setQuery} />}
      {hasQuery ? (
        <SearchResults query={query.trim()} result={result} />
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
          {tab === 'words' && <QuizButton />}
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
            {tab === 'chapters' && book.chapters.length === 0 && (
              <p className="empty">This PDF has no list of contents.</p>
            )}
            {tab === 'marks' && <MarkList />}
            {tab === 'words' && <WordList />}
          </div>
        </>
      )}
    </Sheet>
  );
}

function SearchField({ query, onChange }: { query: string; onChange: (query: string) => void }) {
  return (
    <div className="search">
      <Search size={16} aria-hidden="true" />
      <input
        type="text"
        inputMode="search"
        enterKeyHint="search"
        placeholder="Search this book"
        aria-label="Search this book"
        autoComplete="off"
        value={query}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          // On a touch screen Enter hides the keyboard, which covers the results. While composing, Enter only
          // finishes the word.
          const isTouch = matchMedia('(pointer: coarse)').matches;
          if (event.key === 'Enter' && isTouch && !event.nativeEvent.isComposing) {
            event.currentTarget.blur();
          }
        }}
      />
      {query && (
        <button className="icon" aria-label="Clear" onClick={() => onChange('')}>
          <X size={17} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

function SearchResults({ query, result }: { query: string; result: SearchResult }) {
  const { hits, isSearching, isPictures } = result;
  return (
    <div className="list">
      <p className="for-screen-readers" role="status">
        {isSearching ? 'Searching…' : `${hits.length} found`}
      </p>
      {hits.map((hit, index) => (
        <button key={index} onClick={() => goToWords(hit)}>
          <span>
            {hit.before} <mark>{hit.match}</mark> {hit.after}
          </span>
          <small>{hit.page + 1}</small>
        </button>
      ))}
      {hits.length >= maxHits && (
        <p className="empty">Only the first {hits.length} places are shown.</p>
      )}
      {hits.length === 0 && isSearching && <p className="empty">Searching…</p>}
      {hits.length === 0 && !isSearching && (
        <p className="empty">
          {isPictures
            ? 'The pages of this book are pictures, so they can’t be searched.'
            : `“${query}” is not in this book.`}
        </p>
      )}
    </div>
  );
}

function MarkList() {
  const marks = useApp((state) => state.marks);
  const bookmarks = useApp((state) => state.bookmarks);
  const me = useApp((state) => state.me);
  const amOwner = useApp(isOwner);
  // New highlights go to the end while the list is open, so no row moves away under a finger.
  const [knownMarks] = useState(() => new Set(marks.map(markKey)));

  if (marks.length + bookmarks.length === 0) {
    return <p className="empty">Words you highlight and pages you bookmark are listed here.</p>;
  }

  const rows = [
    ...bookmarks.map((page) => ({
      page,
      isNew: false,
      row: <BookmarkRow key={`page ${page}`} page={page} />,
    })),
    ...marks.map((mark) => ({
      page: mark.page,
      isNew: !knownMarks.has(markKey(mark)),
      row: (
        <MarkRow
          key={markKey(mark)}
          mark={mark}
          isMine={mark.by === null || mark.by === me?.id}
          amOwner={amOwner}
        />
      ),
    })),
  ];
  return rows
    .sort((a, b) => Number(a.isNew) - Number(b.isNew) || a.page - b.page)
    .map(({ row }) => row);
}

function BookmarkRow({ page }: { page: number }) {
  return (
    <div className="row">
      <button onClick={() => goTo(page)}>
        <span className="row-bookmark">Bookmark</span>
        <small>{page + 1}</small>
      </button>
      <button
        className="icon"
        aria-label="Remove this bookmark"
        onClick={() => toggleBookmark(page)}
      >
        <X size={17} aria-hidden="true" />
      </button>
    </div>
  );
}

function MarkRow({ mark, isMine, amOwner }: { mark: Mark; isMine: boolean; amOwner: boolean }) {
  const avatar = !isMine && (
    <span className="row-face">
      <Avatar id={mark.by!} size={20} />
    </span>
  );
  return (
    <div className="row">
      <button onClick={() => goToWords(mark)}>
        <span className={mark.mood ? 'row-mark reaction' : 'row-mark'}>
          {mark.mood && `${emojiOf(mark.mood)} `}
          {mark.text}
        </span>
        {amOwner && avatar}
        <small>{mark.page + 1}</small>
      </button>
      {isMine || amOwner ? (
        <button
          className="icon"
          aria-label={mark.mood ? 'Remove this reaction' : 'Remove this highlight'}
          onClick={() => removeMark(mark)}
        >
          <X size={17} aria-hidden="true" />
        </button>
      ) : (
        avatar
      )}
    </div>
  );
}

function WordList() {
  const words = useApp((state) => state.words);
  const isSaved = useApp((state) => state.book?.pages.kind === 'here');
  if (words.length === 0) {
    return (
      <p className="empty">
        {isSaved
          ? 'Words you look up are listed here, so you can practise them later.'
          : 'Words you look up are listed here until you close this book.'}
      </p>
    );
  }
  return words.map(({ word, sentence, page }) => (
    <button key={word} onClick={() => goTo(page)}>
      <span>
        <b>{word}</b>
        <span className="row-sentence">{sentence}</span>
      </span>
      <small>{page + 1}</small>
    </button>
  ));
}

/** A single letter is too short to search for, but a single Chinese character is a word. */
const isSearchable = (text: string) => text.length > 1 || /\p{Script=Han}/u.test(text);

/** Searches page by page and shows the hits as they come. */
function useSearch(query: string): SearchResult {
  const [result, setResult] = useState(noResult);
  // A layout effect, or “not in this book” would flash for a new query before its search starts.
  useLayoutEffect(() => {
    const wanted = query.trim();
    const { book } = get();
    if (!isSearchable(wanted) || book?.pages.kind !== 'here') {
      setResult(noResult);
      return;
    }
    setResult((last) => ({ ...last, isSearching: true }));
    const { pdf } = book.pages;
    let isCurrent = true;

    const search = async () => {
      let hits: Hit[] = [];
      let pictureCount = 0;
      let shownAt = performance.now();
      setResult(noResult);
      for (let page = 0; page < book.pageCount && hits.length < maxHits; page += 1) {
        const text = await pdf.text(page).catch(() => null);
        if (!isCurrent) return;
        if (text) hits = hits.concat(findOnPage(text, page, wanted));
        if (text?.words.length === 0) pictureCount += 1;
        if (performance.now() - shownAt > 120) {
          shownAt = performance.now();
          setResult({ ...noResult, hits });
        }
      }
      setResult({ hits, isSearching: false, isPictures: pictureCount > book.pageCount / 2 });
    };

    const timer = setTimeout(search, 250);
    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [query]);
  return result;
}
