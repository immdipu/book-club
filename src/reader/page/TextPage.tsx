import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { isCutByLineEnd, isReadable, type PageText } from '../../pdf/pageText.ts';
import { moodLabel, moodOf } from '../moods.ts';
import { isDarkPicture, isFollowingReader, Signs } from './PicturePage.tsx';
import { Ribbon } from './Ribbon.tsx';
import { bringIntoView } from './bringIntoView.ts';
import { usePageText } from './usePageText.ts';
import { useWordTouch } from './useWordTouch.ts';
import type { Mark } from '../../room/messages.ts';
import { get, type OpenBook, useApp } from '../../state.ts';
import { Avatar } from '../../ui/Profile.tsx';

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
  else if (!isCover)
    whyPicture = 'This PDF hides some of its letters, so its words can’t be made larger.';
  return (
    <div className="text-page" ref={surface}>
      <article className={`flow letters-${letters}`} style={{ fontSize: textSize }} dir="auto">
        <Ribbon page={page} />
        {canFlow && <Paragraphs text={text} page={page} spoken={surface} />}
        {canFlow && <Reactions text={text} page={page} />}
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

function Paragraphs({
  text,
  page,
  spoken,
}: {
  text: PageText;
  page: number;
  spoken: RefObject<HTMLElement | null>;
}) {
  const marks = useApp((state) => state.marks);
  const fingers = useApp((state) => state.fingers);
  const held = useApp((state) => state.held);
  const asked = useApp((state) => state.asked);
  const found = useApp((state) => state.found);
  const voice = useApp((state) => (state.voice?.page === page ? state.voice : null));
  useEffect(() => {
    const first =
      voice &&
      get().following &&
      spoken.current?.querySelector<HTMLElement>(`[data-word="${voice.from}"]`);
    const last = voice && spoken.current?.querySelector<HTMLElement>(`[data-word="${voice.to}"]`);
    if (first) bringIntoView(first, 'smooth', last ?? undefined);
  }, [voice]);

  const { inked, deep, moody } = useMemo(() => {
    const inked = new Set<number>();
    /** Words with a reaction. */
    const moody = new Set<number>();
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
    }
    for (const finger of Object.values(fingers)) {
      // Words that were just kept already have their colour.
      const isKept = kept.some(
        (mark) => !mark.mood && mark.from === finger.from && mark.to === finger.to,
      );
      if (finger.page === page && !isKept) paint(finger.from, finger.to, true);
    }
    if (held?.page === page) paint(held.from, held.to, true);
    return { inked, deep, moody };
  }, [marks, fingers, held, page, text]);

  const faces = useMemo(() => {
    const byWord = new Map<number, string>();
    for (const [id, finger] of Object.entries(fingers))
      if (finger.page === page) byWord.set(finger.from, id);
    return byWord;
  }, [fingers, page]);

  const askedWord = asked?.page === page ? asked.word : -1;
  const isFound = (index: number) =>
    found?.page === page && index >= found.from && index <= found.to;
  return text.paragraphs
    .filter((one) => one.kind !== 'page number')
    .map((one) => {
      const words = [];
      for (let index = one.from; index <= one.to; index += 1) {
        const isCut = isCutByLineEnd(text.words, index) && index < one.to;
        const word = text.words[index];
        const face = faces.get(index);
        words.push(
          <FlowWord
            key={index}
            index={index}
            text={isCut ? word.text.slice(0, -1) : word.text}
            space={!isCut && !word.glued && index < one.to}
            isInked={inked.has(index)}
            isDeep={deep.has(index)}
            isMoody={moody.has(index)}
            mood={
              face === undefined
                ? ''
                : moodOf(
                    marks.filter((mark) => mark.page === page),
                    face,
                    fingers[face],
                  )
            }
            isSpoken={voice !== null && index >= voice.from && index <= voice.to}
            isRinged={index === askedWord || isFound(index)}
            isTarget={isFound(index) && index === found?.from}
            face={face}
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

/** What stands in the margin beside each line. Which words share a line depends on the screen, so this measures it. */
function Reactions({ text, page }: { text: PageText; page: number }) {
  const marks = useApp((state) => state.marks);
  const fingers = useApp((state) => state.fingers);
  const holder = useRef<HTMLDivElement>(null);
  // The letters of the book stand a little lower in their line.
  const middle = useApp((state) => (state.look.letters === 'book' ? 0.55 : 0.5));
  const [labels, setLabels] = useState<{ top: number; label: string }[]>([]);
  useLayoutEffect(() => {
    const flow = holder.current!.parentElement!;
    /** How far down the middle of the word's line is. */
    const middleOf = (word: number) => {
      const element = flow.querySelector<HTMLElement>(`[data-word="${word}"]`);
      const lineHeight = element?.getClientRects()[0]?.height ?? 0;
      return element ? element.offsetTop + lineHeight * middle : -1;
    };
    const place = () => {
      const byLine = new Map<number, Mark[]>();
      for (const mark of marks) {
        if (!mark.mood || mark.page !== page) continue;
        const top = middleOf(mark.from);
        byLine.set(top, [...(byLine.get(top) ?? []), mark]);
      }
      // A face takes the place for a moment, and shows its own reaction.
      for (const finger of Object.values(fingers))
        if (finger.page === page) byLine.delete(middleOf(finger.from));
      byLine.delete(-1);
      setLabels([...byLine].map(([top, group]) => ({ top, label: moodLabel(group) })));
    };
    place();
    const watcher = new ResizeObserver(place);
    watcher.observe(flow);
    return () => watcher.disconnect();
  }, [marks, fingers, text, page, middle]);
  return (
    <div ref={holder}>
      {labels.map(({ top, label }) => (
        <span key={`${top} ${label}`} className="mood" style={{ top }}>
          <Signs label={label} />
        </span>
      ))}
    </div>
  );
}

type FlowWordProps = {
  index: number;
  text: string;
  space: boolean;
  isInked: boolean;
  isDeep: boolean;
  isMoody: boolean;
  /** What the person who points at this word feels about it. */
  mood: string;
  /** The app reads this word aloud right now. */
  isSpoken: boolean;
  isRinged: boolean;
  /** The first of the words someone jumped to. */
  isTarget: boolean;
  /** Who points at this word. */
  face?: string;
};

const FlowWord = memo(function FlowWord(props: FlowWordProps) {
  const { index, text, space, isInked, isDeep, isMoody, mood, isSpoken, isRinged, isTarget, face } =
    props;
  const element = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (element.current && isTarget) bringIntoView(element.current, 'instant');
  }, [isTarget]);
  useEffect(() => {
    if (element.current && face && isFollowingReader()) bringIntoView(element.current, 'smooth');
  }, [face]);
  return (
    <span
      ref={element}
      data-word={index}
      className={`${isInked ? 'inked' : ''} ${isDeep ? 'deep' : ''} ${isMoody ? 'moody' : ''} ${isSpoken ? 'spoken' : ''} ${isRinged ? 'asked' : ''}`}
    >
      {face && (
        <span className="flow-face">
          <Avatar id={face} size={20} />
          {mood && <span className="face-mood">{mood}</span>}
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
    show().then(
      (ready) => isCurrent && setAddress(ready),
      () => {},
    );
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
