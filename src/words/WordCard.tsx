import { ChevronDown, Highlighter, Volume2, X } from 'lucide-react';
import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { rememberWord } from '../book/currentBook.ts';
import { isCutByLineEnd, type PageText, textBetween, wholeWord } from '../pdf/pageText.ts';
import { emojiOf } from '../reader/moods.ts';
import { usePageText } from '../reader/page/usePageText.ts';
import { addMark, removeMark, showFinger } from '../room/highlights.ts';
import type { Mark } from '../room/messages.ts';
import { hasControl } from '../room/permissions.ts';
import { get, type OpenBook, set, useApp } from '../state.ts';
import { Avatar } from '../ui/Profile.tsx';
import { lowFrame, useMedia } from '../ui/useMedia.ts';
import { canSpeak, speak } from '../voice/speech.ts';
import { DictionaryOffline, type Entry, lookUp, translate } from './dictionary.ts';
import { chooseLanguage, languageOf, languages, myLanguage } from './languages.ts';
import { cleanWord, type Meaning } from './wikitext.ts';

type CardPlace = { className: string; style?: CSSProperties };

/** Finds a place that leaves the word itself visible, relative to the reader. */
function placeFor(reader: DOMRect, paper: DOMRect, word: DOMRect, isLowFrame: boolean): CardPlace {
  // Below the top bar, unless the window is too low for that.
  const minTop = reader.height < 360 ? 10 : 56;
  const roomBeside = reader.right - paper.right;
  if (roomBeside >= 300) {
    const top = Math.max(minTop, Math.min(word.top - reader.top - 24, reader.height - 380));
    return {
      className: 'beside',
      style: {
        left: paper.right - reader.left + 14,
        width: Math.min(roomBeside - 28, 360),
        top,
        maxHeight: reader.height - top - 12,
      },
    };
  }

  // A low, wide window has no room above or below the word, so the card goes to the left or right of it.
  if (reader.height < 480 && reader.width > 560) {
    const roomLeft = word.left - reader.left;
    const roomRight = reader.right - word.right;
    const side = roomRight > roomLeft ? { left: 'auto', right: 10 } : { left: 10 };
    return {
      className: 'beside',
      style: {
        ...side,
        top: minTop,
        width: Math.min(Math.max(roomLeft, roomRight) - 22, 360),
        maxHeight: reader.height - minTop - 10,
      },
    };
  }

  const roomAbove = word.top - reader.top;
  const roomBelow = reader.bottom - word.bottom;
  const gap = isLowFrame ? 10 : 26;
  return {
    className: `${roomAbove > roomBelow ? 'at-top' : ''} ${isLowFrame ? 'compact' : ''}`,
    style: { maxHeight: Math.min(Math.max(roomAbove, roomBelow) - gap, reader.height * 0.7) },
  };
}

function usePlace(page: number, index: number) {
  const isLowFrame = useMedia(lowFrame);
  const card = useRef<HTMLElement>(null);
  const [place, setPlace] = useState<CardPlace>({ className: '' });
  useLayoutEffect(() => {
    const boxOf = (selector: string) =>
      document.querySelector(`.panel:not([inert]) :is(${selector})`)?.getBoundingClientRect();
    const updatePlace = () => {
      const reader = card.current?.closest('.reader')?.getBoundingClientRect();
      const paper = boxOf('.paper, .flow');
      if (!reader || !paper) return;
      // If the page was turned while the card is open, the word is gone. Then use the top left corner instead.
      const isOnPage = get().page === page;
      const word = isOnPage
        ? boxOf(`.asked-word, [data-word="${index}"]`)
        : new DOMRect(reader.left, reader.top);
      if (word) setPlace(placeFor(reader, paper, word, isLowFrame));
    };
    updatePlace();

    // The page gets its new size a moment after the window, so watch the page too.
    const observer = new ResizeObserver((entries) => {
      // A turned page that is removed also counts as a resize, but the card must not move then.
      if (entries.some((entry) => entry.target.isConnected)) updatePlace();
    });
    const watched = '.strip-inner, .panel:not([inert]), .panel:not([inert]) :is(.paper, .flow)';
    for (const element of document.querySelectorAll(watched)) observer.observe(element);
    return () => observer.disconnect();
  }, [page, index, isLowFrame]);
  return { card, place };
}

type Answer = Entry | 'none' | 'offline' | null;

export function WordCard() {
  const openWord = useApp((state) => state.openWord);
  const book = useApp((state) => state.book);
  if (!openWord || !book) return null;
  return (
    <AskedWord
      key={`${openWord.page}-${openWord.word}`}
      book={book}
      page={openWord.page}
      index={openWord.word}
    />
  );
}

function AskedWord({ book, page, index }: { book: OpenBook; page: number; index: number }) {
  const text = usePageText(book, page);
  const word = text?.words[index] ? cleanWord(wholeWord(text.words, index)) : '';
  if (!text || !word) return null;
  return <WordMeaning word={word} page={page} index={index} text={text} />;
}

function WordMeaning({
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
  const hasCompany = useApp((state) => state.people.length > 1);
  const bookLanguage = languageOf(
    word,
    text.words.map((other) => other.text),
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
  // A low frame has no room for the footer button, so a small one stands beside the word.
  const isCompact = place.className.includes('compact');
  const askRoomHint = hasCompany ? ' Ask the room about it.' : '';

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
        <button className="icon close" aria-label="Close" onClick={() => set({ openWord: null })}>
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      {canTranslate && <Translation entry={entry} />}
      <div className="meanings" aria-live="polite">
        {answer === null && <Waiting />}
        {answer === 'none' && (
          <p className="no-meaning">No meaning found for this word.{askRoomHint}</p>
        )}
        {answer === 'offline' && (
          <p className="no-meaning">The dictionary can’t be reached right now.{askRoomHint}</p>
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

/** Stands above the meanings, because for most people it is the quickest answer. */
function Translation({ entry }: { entry: Entry | null }) {
  const [language, setLanguage] = useState(myLanguage);
  const [translations, setTranslations] = useState<string[] | null>(null);
  // Drawing names in so many alphabets is slow on phones the first time, so the full list comes after the card.
  const [hasFullList, setHasFullList] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setHasFullList(true), 400);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    setTranslations(null);
    if (!entry || !language) return;
    let isCurrent = true;
    translate(entry.base, entry.meanings[0].kind, language).then(
      (words) => isCurrent && setTranslations(words),
      () => isCurrent && setTranslations([]),
    );
    return () => {
      isCurrent = false;
    };
  }, [entry, language]);

  return (
    <div className="translation">
      {language && (
        <b
          dir="auto"
          className={translations?.length === 0 ? 'no-meaning' : undefined}
          aria-live="polite"
        >
          {translations === null && '…'}
          {translations?.length === 0 && 'No translation'}
          {translations?.join(', ')}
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
            .filter(({ code }) => hasFullList || code === language)
            .map(({ code, name }) => (
              <option key={code} value={code}>
                {name}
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
  const marks = useApp((state) => state.marks);
  const isInControl = useApp(hasControl);
  const isForEveryone = people.length > 1 && isInControl;
  const marksHere = marks.filter(
    (mark) => mark.page === page && index >= mark.from && index <= mark.to,
  );
  const isMine = (mark: Mark) => mark.by === null || mark.by === me?.id;
  const removable = marksHere.filter((mark) => mark.by === null || isInControl);
  // The reactions of others are removed in the list, so here the word can still be highlighted.
  const markToRemove = removable.find(isMine) ?? removable.find((mark) => !mark.mood);

  if (markToRemove) {
    const { by, mood } = markToRemove;
    const remove = () => {
      removeMark(markToRemove);
      set({ openWord: null });
    };
    const label = mood ? `Remove ${emojiOf(mood)}` : 'Remove highlight';
    const avatar = by !== null && !isMine(markToRemove) && <Avatar id={by} size={20} />;
    if (isSmall) {
      return (
        <button className="icon is-on" aria-label={label} onClick={remove}>
          <X size={14} aria-hidden="true" />
          {avatar || (mood ? emojiOf(mood) : <Highlighter size={18} aria-hidden="true" />)}
        </button>
      );
    }
    return (
      <button onClick={remove}>
        <X size={16} aria-hidden="true" />
        {label}
        {avatar}
      </button>
    );
  }

  const sharedMark = marksHere.find(
    (mark) => !mark.mood && people.some((person) => person.id === mark.by),
  );
  if (sharedMark?.by) {
    return (
      <span className="marked-by">
        <Avatar id={sharedMark.by} size={26} />
        {!isSmall && 'highlighted this'}
      </span>
    );
  }

  const highlight = () => {
    const to = isCutByLineEnd(text.words, index) ? index + 1 : index;
    addMark(page, index, to, textBetween(text.words, index, to));
    set({ openWord: null });
    // This puts the person's face beside the words, so the others see who highlighted them.
    showFinger({ page, from: index, to, done: true });
  };
  const label = isForEveryone ? 'Highlight for everyone' : 'Highlight';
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

const labelOf = ({ kind, isRude, from }: Meaning) =>
  [kind.toLowerCase(), isRude && 'rude', from].filter(Boolean).join(', ');

function Meanings({ entry }: { entry: Entry }) {
  const [isLong, setIsLong] = useState(false);
  const shown = entry.meanings.slice(0, isLong ? 12 : 2);
  return (
    <>
      <ul>
        {shown.map((meaning, index) => {
          const label = labelOf(meaning);
          const isRepeated = index > 0 && label === labelOf(shown[index - 1]);
          return (
            <li key={index}>
              {!isRepeated && <i>{label}</i>}
              {meaning.text}
            </li>
          );
        })}
      </ul>
      {!isLong && entry.meanings.length > 2 && (
        <button className="more" onClick={() => setIsLong(true)}>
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
