import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { isCutByLineEnd, isReadable, type PageText } from '../book/pageText.ts';
import type { Mark } from '../room/messages.ts';
import { get, useApp, type OpenBook } from '../state.ts';
import { Avatar } from '../ui/Profile.tsx';
import { bringIntoView } from './bringIntoView.ts';
import { moodLabel, moodOf } from './moods.ts';
import { isDarkPicture } from './PicturePage.tsx';
import { Ribbon } from './Ribbon.tsx';
import { usePageText } from './usePageText.ts';
import { useWordTouch } from './useWordTouch.ts';

/** Shows the words of a page as large, flowing text that fits any screen. */
export function TextPage({ book, page }: { book: OpenBook; page: number }) {
  const text = usePageText(book, page);
  const letters = useApp((state) => state.look.letters);
  const textSize = useApp((state) => state.look.textSize);

  const surface = useWordTouch(page, (clientX, clientY, isHolding) => {
    const direct = wordUnder(clientX, clientY);
    if (direct >= 0 || !isHolding) return direct;
    // Beside the column, between two lines or past the end of a line, the highlighter keeps the closest word.
    const column = surface.current?.querySelector('.flow > p, .flow > h2')?.getBoundingClientRect();
    if (!column) return -1;
    const x = Math.min(Math.max(clientX, column.left + 2), column.right - 2);
    for (const offset of [0, -14, 14, -28, 28]) {
      const y = clientY + offset;
      for (let away = 0; away < column.width; away += 12) {
        const near = Math.max(wordUnder(x - away, y), wordUnder(x + away, y));
        if (near >= 0) return near;
      }
    }
    return -1;
  });

  const hasWords = text !== null && text.paragraphs.some((one) => one.kind !== 'page number');
  // A cover is a picture, even when its title is made of letters.
  const isCover = hasWords && page === 0 && text.words.length < 12;
  const canFlow = hasWords && isReadable(text) && !isCover;
  let whyPicture = '';
  if (!hasWords) whyPicture = 'This page is a picture, so its words can’t be made larger.';
  else if (!isCover) whyPicture = 'This PDF hides some of its letters, so its words can’t be made larger.';
  return (
    <div className="text-page" ref={surface}>
      <article className={`flow letters-${letters}`} style={{ fontSize: textSize }} dir="auto">
        <Ribbon page={page} />
        {canFlow && <Paragraphs text={text} page={page} />}
        {text !== null && !canFlow && <OnlyPicture book={book} page={page} why={whyPicture} />}
      </article>
    </div>
  );
}

function wordUnder(x: number, y: number): number {
  const element = document.elementFromPoint(x, y);
  const word = element?.closest<HTMLElement>('[data-word]')?.dataset.word;
  return word === undefined ? -1 : Number(word);
}

function Paragraphs({ text, page }: { text: PageText; page: number }) {
  const marks = useApp((state) => state.marks);
  const fingers = useApp((state) => state.fingers);
  const held = useApp((state) => state.held);
  const asked = useApp((state) => state.asked);
  const found = useApp((state) => state.found);

  const { inked, deep, moody, moods } = useMemo(() => {
    const inked = new Set<number>();
    /** Words with a reaction, and what stands beside the first of them. */
    const moody = new Set<number>();
    const moods = new Map<number, Mark[]>();
    // Words that are held right now would not show on a highlight, so there it is deeper.
    const deep = new Set<number>();
    const paint = (from: number, to: number, isHeld: boolean) => {
      for (let word = from; word <= Math.min(to, text.words.length - 1); word += 1) {
        if (isHeld && inked.has(word)) deep.add(word);
        inked.add(word);
      }
    };
    const kept = marks.filter((mark) => mark.page === page);
    for (const mark of kept) {
      if (!mark.mood) {
        paint(mark.from, mark.to, false);
        continue;
      }
      for (let word = mark.from; word <= mark.to; word += 1) moody.add(word);
      moods.set(mark.from, [...(moods.get(mark.from) ?? []), mark]);
    }
    for (const finger of Object.values(fingers)) {
      // Words that were just kept already have their colour.
      const isKept = kept.some((mark) => !mark.mood && mark.from === finger.from && mark.to === finger.to);
      if (finger.page === page && !isKept) paint(finger.from, finger.to, true);
    }
    if (held?.page === page) paint(held.from, held.to, true);
    return { inked, deep, moody, moods };
  }, [marks, fingers, held, page, text]);

  const faces = useMemo(() => {
    const byWord = new Map<number, string>();
    for (const [id, finger] of Object.entries(fingers)) if (finger.page === page) byWord.set(finger.from, id);
    return byWord;
  }, [fingers, page]);

  const moodBeside = (index: number) => {
    const face = faces.get(index);
    if (face !== undefined) return moodOf(moods.get(index) ?? [], face, fingers[face]);
    return moodLabel(moods.get(index) ?? []);
  };
  const askedWord = asked?.page === page ? asked.word : -1;
  const isFound = (index: number) => found?.page === page && index >= found.from && index <= found.to;
  return text.paragraphs
    .filter((one) => one.kind !== 'page number')
    .map((one) => {
      const words = [];
      for (let index = one.from; index <= one.to; index += 1) {
        const isCut = isCutByLineEnd(text.words, index) && index < one.to;
        const word = text.words[index];
        words.push(
          <FlowWord
            key={index}
            index={index}
            text={isCut ? word.text.slice(0, -1) : word.text}
            space={!isCut && !word.glued && index < one.to}
            isInked={inked.has(index)}
            isDeep={deep.has(index)}
            isMoody={moody.has(index)}
            mood={moodBeside(index)}
            isRinged={index === askedWord || isFound(index)}
            isTarget={isFound(index) && index === found?.from}
            face={faces.get(index)}
          />,
        );
      }
      return one.kind === 'heading' ? (
        <h2 key={one.from}>{words}</h2>
      ) : (
        <p key={one.from} dir="auto">
          {words}
        </p>
      );
    });
}

type FlowWordProps = {
  index: number;
  text: string;
  space: boolean;
  isInked: boolean;
  isDeep: boolean;
  isMoody: boolean;
  mood: string;
  isRinged: boolean;
  /** The first of the words someone jumped to. */
  isTarget: boolean;
  /** Who points at this word. */
  face?: string;
};

const FlowWord = memo(function FlowWord(props: FlowWordProps) {
  const { index, text, space, isInked, isDeep, isMoody, mood, isRinged, isTarget, face } = props;
  const element = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (element.current && isTarget) bringIntoView(element.current, 'instant');
  }, [isTarget]);
  useEffect(() => {
    if (element.current && face && get().following) bringIntoView(element.current, 'smooth');
  }, [face]);
  return (
    <span
      ref={element}
      data-word={index}
      className={`${isInked ? 'inked' : ''} ${isDeep ? 'deep' : ''} ${isMoody ? 'moody' : ''} ${isRinged ? 'asked' : ''}`}
    >
      {face && (
        <span className="flow-face">
          <Avatar id={face} size={20} />
          {mood && <span className="face-mood">{mood}</span>}
        </span>
      )}
      {mood && !face && (
        <span key={mood} className="mood">
          {mood}
        </span>
      )}
      {space ? `${text} ` : text}
    </span>
  );
});

function OnlyPicture({ book, page, why }: { book: OpenBook; page: number; why: string }) {
  const [address, setAddress] = useState('');
  const [isDark, setDark] = useState(false);
  useEffect(() => {
    let made = '';
    let isCurrent = true;
    const show = async () => {
      if (book.pages.kind === 'sent') return book.pages.remote.picture(page);
      made = URL.createObjectURL(await book.pages.pdf.picture(page, 1200, 0.8));
      return made;
    };
    show().then((ready) => isCurrent && setAddress(ready), () => {});
    return () => {
      isCurrent = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [book, page]);
  return (
    <figure className="only-picture">
      {why && <figcaption>{why}</figcaption>}
      {address && (
        <img
          className={isDark ? 'dark' : undefined}
          src={address}
          alt=""
          draggable={false}
          onLoad={(event) => setDark(isDarkPicture(event.currentTarget))}
        />
      )}
    </figure>
  );
}
