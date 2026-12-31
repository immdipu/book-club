import { ChevronDown, Highlighter, Volume2, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { rememberWord } from '../book/currentBook.ts';
import { isCutByLineEnd, type PageText, textBetween, wholeWord } from '../pdf/pageText.ts';
import { emojiOf } from '../reader/moods.ts';
import { usePageText } from '../reader/page/usePageText.ts';
import { addMark, removeMark, showFinger } from '../room/highlights.ts';
import { isSelfBlocked } from '../room/permissions.ts';
import { get, type OpenBook, set, useApp } from '../state.ts';
import { Avatar } from '../ui/Profile.tsx';
import { lowFrame, useMedia } from '../ui/useMedia.ts';
import { canSpeak, speak } from '../voice/speech.ts';
import { DictionaryOffline, type Entry, lookUp, translate } from './dictionary.ts';
import { chooseLanguage, languageOf, languages, myLanguage } from './languages.ts';
import { cleanWord, type Meaning } from './wikitext.ts';

/** Finds a place for the card that leaves the word itself visible, again when the phone is turned. */
function usePlace(page: number, index: number) {
  const isLowFrame = useMedia(lowFrame);
  const card = useRef<HTMLElement>(null);
  const [place, setPlace] = useState<{ className: string; style?: CSSProperties }>({
    className: '',
  });
  useLayoutEffect(() => {
    const boxOf = (selector: string) =>
      document.querySelector(`.panel:not([inert]) :is(${selector})`)?.getBoundingClientRect();
    const find = () => {
      const reader = card.current?.closest('.reader')?.getBoundingClientRect();
      const paper = boxOf('.paper, .flow');
      if (!reader || !paper) return;
      // Someone may have turned the page while the card is open. When the window changes after that, the card
      // finds a place as if the word stood at the very top.
      const isOnPage = get().page === page;
      const word = isOnPage
        ? boxOf(`.asked-word, [data-word="${index}"]`)
        : new DOMRect(reader.left, reader.top);
      if (!word) return;

      const isLowWindow = reader.height < 480;
      // Below the top bar, unless the window is too low for that.
      const highest = reader.height < 360 ? 10 : 56;
      const roomBeside = reader.right - paper.right;
      if (roomBeside >= 300) {
        const top = Math.max(highest, Math.min(word.top - reader.top - 24, reader.height - 380));
        const style = {
          left: paper.right - reader.left + 14,
          width: Math.min(roomBeside - 28, 360),
          top,
          maxHeight: reader.height - top - 12,
        };
        setPlace({ className: 'beside', style });
        return;
      }
      // A low, wide window has no room above or below the word, so the card takes the side that is further from it.
      if (isLowWindow && reader.width > 560) {
        const roomLeft = word.left - reader.left;
        const roomRight = reader.right - word.right;
        const side = roomRight > roomLeft ? { left: 'auto', right: 10 } : { left: 10 };
        const width = Math.min(Math.max(roomLeft, roomRight) - 22, 360);
        setPlace({
          className: 'beside',
          style: { ...side, top: highest, width, maxHeight: reader.height - highest - 10 },
        });
        return;
      }
      // The side with more room, and as tall as it can be there with the word still in sight.
      const roomAbove = word.top - reader.top;
      const roomBelow = reader.bottom - word.bottom;
      const space = Math.max(roomAbove, roomBelow);
      const className = `${roomAbove > roomBelow ? 'at-top' : ''} ${isLowFrame ? 'compact' : ''}`;
      const gap = isLowFrame ? 10 : 26;
      setPlace({ className, style: { maxHeight: Math.min(space - gap, reader.height * 0.7) } });
    };
    find();
    // The card moves only with the window, not when a page that was turned away disappears.
    const watcher = new ResizeObserver(
      (entries) => entries.some((one) => one.target.isConnected) && find(),
    );
    // The page gets its new place and size a moment after the window.
    const watched = '.strip-inner, .panel:not([inert]), .panel:not([inert]) :is(.paper, .flow)';
    for (const one of document.querySelectorAll(watched)) watcher.observe(one);
    return () => watcher.disconnect();
  }, [page, index, isLowFrame]);
  return { card, place };
}

type Answer = Entry | 'none' | 'offline' | null;

export function WordCard() {
  const asked = useApp((state) => state.asked);
  const book = useApp((state) => state.book);
  if (!asked || !book) return null;
  return (
    <AskedWord
      key={`${asked.page}-${asked.word}`}
      book={book}
      page={asked.page}
      index={asked.word}
    />
  );
}

function AskedWord({ book, page, index }: { book: OpenBook; page: number; index: number }) {
  const text = usePageText(book, page);
  const word = text?.words[index] ? cleanWord(wholeWord(text.words, index)) : '';
  if (!text || !word) return null;
  return <Meaning word={word} page={page} index={index} text={text} />;
}

function Meaning({
  word,
  page,
  index,
  text,
}: {
  word: string;
  page: number;
  index: number;
  text: PageText;
}) {
  const [answer, setAnswer] = useState<Answer>(null);
  const hasCompany = useApp((state) => state.together && state.people.length > 1);
  const bookLanguage = languageOf(
    word,
    text.words.map((one) => one.text),
  );

  useEffect(() => {
    let isCurrent = true;
    lookUp(word, bookLanguage).then(
      (entry) => {
        if (!isCurrent) return;
        setAnswer(entry ?? 'none');
        if (entry) void rememberWord(entry.base, page, index);
      },
      (error) => isCurrent && setAnswer(error instanceof DictionaryOffline ? 'offline' : 'none'),
    );
    return () => {
      isCurrent = false;
    };
  }, [word, bookLanguage, page, index]);

  const entry = answer && typeof answer === 'object' ? answer : null;
  const { card, place } = usePlace(page, index);
  const canTranslate = entry ? entry.language === 'en' : answer === null && bookLanguage === 'en';
  // In a low frame every line counts, so there the button is a small one beside the word.
  const isCompact = place.className.includes('compact');
  const askTheRoom = hasCompany ? ' Ask the room about it.' : '';

  return (
    <section
      ref={card}
      className={`word-card ${place.className}`}
      style={place.style}
      aria-label={`Meaning of ${word}`}
    >
      <header>
        <h2>{entry?.word ?? word}</h2>
        {canSpeak() && (
          <button
            className="icon"
            aria-label={`Hear ${word}`}
            onClick={() => speak(word, bookLanguage)}
          >
            <Volume2 size={18} aria-hidden="true" />
          </button>
        )}
        {isCompact && <HighlightButton page={page} index={index} text={text} isSmall />}
        <button className="icon close" aria-label="Close" onClick={() => set({ asked: null })}>
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      {canTranslate && <Translation entry={entry} />}
      <div className="meanings" aria-live="polite">
        {answer === null && <Waiting />}
        {answer === 'none' && (
          <p className="no-meaning">No meaning found for this word.{askTheRoom}</p>
        )}
        {answer === 'offline' && (
          <p className="no-meaning">The dictionary can’t be reached right now.{askTheRoom}</p>
        )}
        {entry && <Meanings entry={entry} />}
      </div>
      <footer>
        {!isCompact && <HighlightButton page={page} index={index} text={text} />}
        {entry && (
          <small>
            Wiktionary, <span>CC BY-SA</span>
          </small>
        )}
      </footer>
    </section>
  );
}

/** The word in the person's own language. For most people this is the quickest answer, so it comes first. */
function Translation({ entry }: { entry: Entry | null }) {
  const [language, setLanguage] = useState(myLanguage);
  const [found, setFound] = useState<string[] | null>(null);
  // Names in twenty alphabets take a phone a moment the first time. The card comes first, and the list after it.
  const [hasList, setHasList] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setHasList(true), 400);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    setFound(null);
    if (!entry || !language) return;
    let isCurrent = true;
    translate(entry.base, entry.meanings[0].kind, language).then(
      (words) => isCurrent && setFound(words),
      () => isCurrent && setFound([]),
    );
    return () => {
      isCurrent = false;
    };
  }, [entry, language]);

  return (
    <div className="translation">
      {language && (
        <b dir="auto" className={found?.length === 0 ? 'no-meaning' : undefined} aria-live="polite">
          {found === null && '…'}
          {found?.length === 0 && 'No translation'}
          {found?.join(', ')}
        </b>
      )}
      <label className="language">
        <select
          value={language}
          aria-label="Translate to"
          onChange={(event) => {
            chooseLanguage(event.target.value);
            setLanguage(event.target.value);
          }}
        >
          <option value="">{language ? 'No translation' : 'Translate to…'}</option>
          {languages
            .filter((one) => hasList || one.code === language)
            .map((one) => (
              <option key={one.code} value={one.code}>
                {one.name}
              </option>
            ))}
        </select>
        <ChevronDown size={16} aria-hidden="true" />
      </label>
    </div>
  );
}

function HighlightButton({
  page,
  index,
  text,
  isSmall,
}: {
  page: number;
  index: number;
  text: PageText;
  isSmall?: boolean;
}) {
  const me = useApp((state) => state.me);
  const people = useApp((state) => state.people);
  const together = useApp((state) => state.together);
  const marks = useApp((state) => state.marks);
  const isStopped = useApp(isSelfBlocked);
  const here = marks.filter((one) => one.page === page && index >= one.from && index <= one.to);
  const mine = here.find((one) => one.by === null || one.by === me?.id);
  const theirs = here.find(
    (one) => !one.mood && people.some((person) => person.id === one.by && person.id !== me?.id),
  );

  if (mine) {
    const remove = () => {
      removeMark(mine.id);
      set({ asked: null });
    };
    const label = mine.mood ? `Remove ${emojiOf(mine.mood)}` : 'Remove highlight';
    if (isSmall) {
      return (
        <button className="icon is-on" aria-label={label} onClick={remove}>
          <X size={14} aria-hidden="true" />
          {mine.mood ? emojiOf(mine.mood) : <Highlighter size={18} aria-hidden="true" />}
        </button>
      );
    }
    return (
      <button onClick={remove}>
        <X size={16} aria-hidden="true" />
        {label}
      </button>
    );
  }
  if (theirs?.by) {
    return (
      <span className="marked-by">
        <Avatar id={theirs.by} size={26} />
        {!isSmall && 'highlighted this'}
      </span>
    );
  }
  const highlight = () => {
    const to = isCutByLineEnd(text.words, index) ? index + 1 : index;
    addMark(page, index, to, textBetween(text.words, index, to));
    set({ asked: null });
    // My face beside the line tells the others who wants them to look at it.
    showFinger({ page, from: index, to, done: true });
  };
  const label =
    together && people.length > 1 && !isStopped ? 'Highlight for everyone' : 'Highlight';
  if (isSmall) {
    return (
      <button className="icon" aria-label={label} onClick={highlight}>
        <Highlighter size={18} aria-hidden="true" />
      </button>
    );
  }
  return (
    <button onClick={highlight}>
      <Highlighter size={16} aria-hidden="true" />
      {label}
    </button>
  );
}

const labelOf = (meaning?: Meaning) =>
  meaning &&
  [meaning.kind.toLowerCase(), meaning.isRude && 'rude', meaning.from].filter(Boolean).join(', ');

function Meanings({ entry }: { entry: Entry }) {
  const [isLong, setLong] = useState(false);
  const shown = isLong ? entry.meanings.slice(0, 12) : entry.meanings.slice(0, 2);
  return (
    <>
      <ul>
        {shown.map((meaning, place) => (
          <li key={place}>
            {labelOf(meaning) !== labelOf(shown[place - 1]) && <i>{labelOf(meaning)}</i>}
            {meaning.text}
          </li>
        ))}
      </ul>
      {!isLong && entry.meanings.length > 2 && (
        <button className="more" onClick={() => setLong(true)}>
          More meanings
        </button>
      )}
    </>
  );
}

const Waiting = () => (
  <div className="waiting" aria-label="Looking up the word">
    <span />
    <span />
  </div>
);
