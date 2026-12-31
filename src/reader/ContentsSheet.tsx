import { Search, X } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { toggleBookmark } from '../book/currentBook.ts';
import { findOnPage, type Hit } from '../pdf/search.ts';
import { QuizButton } from '../quiz/QuizCard.tsx';
import { emojiOf } from './moods.ts';
import { removeMark } from '../room/highlights.ts';
import { markKey } from '../room/messages.ts';
import { isHost } from '../room/permissions.ts';
import { turnTo } from '../room/turns.ts';
import { get, type Place, set, useApp } from '../state.ts';
import { Avatar } from '../ui/Profile.tsx';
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
  const { hits, isSearching, isPictures } = useSearch(query);
  const isAsking = isWord(query.trim());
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
          <Search size={16} aria-hidden="true" />
          <input
            type="text"
            inputMode="search"
            enterKeyHint="search"
            placeholder="Search this book"
            aria-label="Search this book"
            autoComplete="off"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              // Puts a phone's keyboard away, so the results can be seen. Some keyboards use Enter to finish a word.
              const isTouch = matchMedia('(pointer: coarse)').matches;
              if (event.key === 'Enter' && isTouch && !event.nativeEvent.isComposing)
                event.currentTarget.blur();
            }}
          />
          {query && (
            <button className="icon" aria-label="Clear" onClick={() => setQuery('')}>
              <X size={17} aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      {isAsking ? (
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
          {hits.length >= mostHits && (
            <p className="empty">Only the first {hits.length} places are shown.</p>
          )}
          {hits.length === 0 && isSearching && <p className="empty">Searching…</p>}
          {hits.length === 0 && !isSearching && (
            <p className="empty">
              {isPictures
                ? 'The pages of this book are pictures, so they can’t be searched.'
                : `“${query.trim()}” is not in this book.`}
            </p>
          )}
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

function MarkList() {
  const marks = useApp((state) => state.marks);
  const bookmarks = useApp((state) => state.bookmarks);
  const me = useApp((state) => state.me);
  const amHost = useApp(isHost);
  // One that arrives while the list is open goes to the end, so no row moves away from a finger.
  const [known] = useState(() => new Set(marks.map(markKey)));
  if (marks.length + bookmarks.length === 0) {
    return <p className="empty">Words you highlight and pages you bookmark are listed here.</p>;
  }
  const rows = [
    ...bookmarks.map((page) => ({
      page,
      isNew: false,
      row: (
        <div key={`page ${page}`} className="row">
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
      ),
    })),
    ...marks.map((mark) => {
      const isMine = mark.by === null || mark.by === me?.id;
      const face = !isMine && (
        <span className="row-face">
          <Avatar id={mark.by!} size={20} />
        </span>
      );
      return {
        page: mark.page,
        isNew: !known.has(markKey(mark)),
        row: (
          <div key={markKey(mark)} className="row">
            <button onClick={() => goToWords(mark)}>
              <span className={mark.mood ? 'row-mark reaction' : 'row-mark'}>
                {mark.mood && `${emojiOf(mark.mood)} `}
                {mark.text}
              </span>
              {amHost && face}
              <small>{mark.page + 1}</small>
            </button>
            {isMine || amHost ? (
              <button
                className="icon"
                aria-label={mark.mood ? 'Remove this reaction' : 'Remove this highlight'}
                onClick={() => removeMark(mark.id)}
              >
                <X size={17} aria-hidden="true" />
              </button>
            ) : (
              face
            )}
          </div>
        ),
      };
    }),
  ];
  return rows
    .sort((one, two) => Number(one.isNew) - Number(two.isNew) || one.page - two.page)
    .map((one) => one.row);
}

function WordList() {
  const words = useApp((state) => state.words);
  const isKept = useApp((state) => state.book?.pages.kind === 'here');
  if (words.length === 0) {
    return (
      <p className="empty">
        {isKept
          ? 'Words you look up are listed here, so you can practise them later.'
          : 'Words you look up are listed here until you close this book.'}
      </p>
    );
  }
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

/** One letter is too little to search for, but one Chinese character is a word. */
const isWord = (text: string) => text.length > 1 || /\p{Script=Han}/u.test(text);

type Result = { hits: Hit[]; isSearching: boolean; isPictures: boolean };
const nothingYet: Result = { hits: [], isSearching: true, isPictures: false };

/** Reads the book page by page, from the first page on, and shows results as they come. */
function useSearch(query: string) {
  const [result, setResult] = useState(nothingYet);
  // Before the screen is painted, or it would say for a moment that a word nobody has looked for is not in the book.
  useLayoutEffect(() => {
    const wanted = query.trim();
    const { book } = get();
    if (!isWord(wanted) || book?.pages.kind !== 'here') {
      setResult(nothingYet);
      return;
    }
    setResult((last) => ({ ...last, isSearching: true }));
    const { pdf } = book.pages;
    let isCurrent = true;
    const search = async () => {
      let hits: Hit[] = [];
      let pictures = 0;
      let shownAt = performance.now();
      setResult(nothingYet);
      for (let page = 0; page < book.pageCount && hits.length < mostHits; page += 1) {
        const text = await pdf.text(page).catch(() => null);
        if (!isCurrent) return;
        if (text) hits = hits.concat(findOnPage(text, page, wanted));
        if (text?.words.length === 0) pictures += 1;
        if (performance.now() - shownAt > 120) {
          shownAt = performance.now();
          setResult({ ...nothingYet, hits });
        }
      }
      setResult({ hits, isSearching: false, isPictures: pictures > book.pageCount / 2 });
    };
    const timer = setTimeout(search, 250);
    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [query]);
  return result;
}
