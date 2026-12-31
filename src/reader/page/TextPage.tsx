import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { isCutByLineEnd, isReadable, type PageText } from '../../pdf/pageText.ts';
import type { Finger, Mark } from '../../room/messages.ts';
import { get, type OpenBook, type Place, useApp } from '../../state.ts';
import { Avatar } from '../../ui/Profile.tsx';
import { moodLabel, moodOf } from '../moods.ts';
import { bringIntoView } from './bringIntoView.ts';
import { isDarkPicture, isFollowingReader, Signs } from './PicturePage.tsx';
import { Ribbon } from './Ribbon.tsx';
import { usePageText } from './usePageText.ts';
import { useWordTouch } from './useWordTouch.ts';

/** Shows the words of a page as large, flowing text that fits any screen. */
export function TextPage({ book, page }: { book: OpenBook; page: number }) {
  const text = usePageText(book, page);
  const letters = useApp((state) => state.look.letters);
  const textSize = useApp((state) => state.look.textSize);

  const surface = useWordTouch(page, (clientX, clientY, isHolding) => {
    const touched = wordAt(clientX, clientY);
    if (touched >= 0 || !isHolding) return touched;
    // A highlight also continues beside the column, between two lines and past the end of a line.
    const column = surface.current?.querySelector('.flow > p, .flow > h2')?.getBoundingClientRect();
    if (!column) return -1;
    const x = Math.min(Math.max(clientX, column.left + 2), column.right - 2);
    for (const offset of [0, -14, 14, -28, 28]) {
      const y = clientY + offset;
      for (let distance = 0; distance < column.width; distance += 12) {
        const word = Math.max(wordAt(x - distance, y), wordAt(x + distance, y));
        if (word >= 0) return word;
      }
    }
    return -1;
  });

  const hasWords =
    text !== null && text.paragraphs.some((paragraph) => paragraph.kind !== 'page number');
  // A cover is shown as a picture, even when its title is real text.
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
        {canFlow && <Paragraphs text={text} page={page} surface={surface} />}
        {canFlow && <Reactions text={text} page={page} />}
        {text !== null && !canFlow && <OnlyPicture book={book} page={page} why={whyPicture} />}
      </article>
    </div>
  );
}

function wordAt(x: number, y: number): number {
  const element = document.elementFromPoint(x, y);
  const word = element?.closest<HTMLElement>('[data-word]')?.dataset.word;
  return word === undefined ? -1 : Number(word);
}

type ParagraphsProps = { text: PageText; page: number; surface: RefObject<HTMLElement | null> };

function Paragraphs({ text, page, surface }: ParagraphsProps) {
  const marks = useApp((state) => state.marks);
  const fingers = useApp((state) => state.fingers);
  const held = useApp((state) => state.held);
  const asked = useApp((state) => state.asked);
  const found = useApp((state) => state.found);
  const voice = useApp((state) => (state.voice?.page === page ? state.voice : null));
  useEffect(() => {
    if (!voice || !get().following) return;
    const elementOf = (word: number) =>
      surface.current?.querySelector<HTMLElement>(`[data-word="${word}"]`);
    const first = elementOf(voice.from);
    if (first) bringIntoView(first, 'smooth', elementOf(voice.to) ?? undefined);
  }, [voice]);

  const pageMarks = useMemo(() => marks.filter((mark) => mark.page === page), [marks, page]);
  const { inked, deep, moody } = useMemo(
    () => findHighlights(page, text.words.length, pageMarks, fingers, held),
    [pageMarks, fingers, held, page, text],
  );
  /** Who points at which word. */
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
    .filter((paragraph) => paragraph.kind !== 'page number')
    .map(({ from, to, kind }) => {
      const words = [];
      for (let index = from; index <= to; index += 1) {
        const word = text.words[index];
        const isCut = isCutByLineEnd(text.words, index) && index < to;
        const face = faces.get(index);
        words.push(
          <FlowWord
            key={index}
            index={index}
            text={isCut ? word.text.slice(0, -1) : word.text}
            hasSpace={!isCut && !word.glued && index < to}
            isInked={inked.has(index)}
            isDeep={deep.has(index)}
            isMoody={moody.has(index)}
            isSpoken={voice !== null && index >= voice.from && index <= voice.to}
            isRinged={index === askedWord || isFound(index)}
            isTarget={isFound(index) && index === found?.from}
            face={face}
            faceMood={face === undefined ? '' : moodOf(pageMarks, face, fingers[face])}
          />,
        );
      }
      if (kind === 'heading') return <h2 key={from}>{words}</h2>;
      return (
        <p key={from} dir="auto">
          {words}
        </p>
      );
    });
}

/** The words that are highlighted, those that need a deeper color, and those with a reaction. */
function findHighlights(
  page: number,
  wordCount: number,
  pageMarks: Mark[],
  fingers: Record<string, Finger>,
  held: Place | null,
) {
  const inked = new Set<number>();
  const deep = new Set<number>();
  const moody = new Set<number>();
  const paint = (from: number, to: number, isLive: boolean) => {
    for (let word = from; word <= Math.min(to, wordCount - 1); word += 1) {
      // Words that someone holds right now would not show on a highlight.
      if (isLive && inked.has(word)) deep.add(word);
      inked.add(word);
    }
  };
  for (const mark of pageMarks) {
    if (!mark.mood) {
      paint(mark.from, mark.to, false);
      continue;
    }
    for (let word = mark.from; word <= mark.to; word += 1) moody.add(word);
  }
  for (const finger of Object.values(fingers)) {
    // Words that were just kept already have their color.
    const isKept = pageMarks.some(
      (mark) => !mark.mood && mark.from === finger.from && mark.to === finger.to,
    );
    if (finger.page === page && !isKept) paint(finger.from, finger.to, true);
  }
  if (held?.page === page) paint(held.from, held.to, true);
  return { inked, deep, moody };
}

/** The reactions beside each line. The lines depend on the screen, so they have to be measured. */
function Reactions({ text, page }: { text: PageText; page: number }) {
  const marks = useApp((state) => state.marks);
  const fingers = useApp((state) => state.fingers);
  const holder = useRef<HTMLDivElement>(null);
  // The letters of the book font stand a little lower in their line.
  const lineMiddle = useApp((state) => (state.look.letters === 'book' ? 0.55 : 0.5));
  const [labels, setLabels] = useState<{ top: number; label: string }[]>([]);
  useLayoutEffect(() => {
    const flow = holder.current!.parentElement!;
    /** The middle of the line in which a word stands, or -1 when the word is not shown. */
    const middleOf = (word: number) => {
      const element = flow.querySelector<HTMLElement>(`[data-word="${word}"]`);
      if (!element) return -1;
      const lineHeight = element.getClientRects()[0]?.height ?? 0;
      return element.offsetTop + lineHeight * lineMiddle;
    };
    const placeLabels = () => {
      const byLine = new Map<number, Mark[]>();
      for (const mark of marks) {
        if (!mark.mood || mark.page !== page) continue;
        const top = middleOf(mark.from);
        byLine.set(top, [...(byLine.get(top) ?? []), mark]);
      }
      // A face at this line takes the place of the reactions, and shows its own.
      for (const finger of Object.values(fingers))
        if (finger.page === page) byLine.delete(middleOf(finger.from));
      byLine.delete(-1);
      setLabels([...byLine].map(([top, group]) => ({ top, label: moodLabel(group) })));
    };
    placeLabels();
    const observer = new ResizeObserver(placeLabels);
    observer.observe(flow);
    return () => observer.disconnect();
  }, [marks, fingers, text, page, lineMiddle]);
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
  hasSpace: boolean;
  isInked: boolean;
  isDeep: boolean;
  isMoody: boolean;
  isSpoken: boolean;
  isRinged: boolean;
  /** The first of the words that someone jumped to. */
  isTarget: boolean;
  /** The id of the person who points at this word. */
  face?: string;
  faceMood: string;
};

const FlowWord = memo(function FlowWord(props: FlowWordProps) {
  const { index, text, hasSpace, isInked, isDeep, isMoody, isSpoken, isRinged } = props;
  const { isTarget, face, faceMood } = props;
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
          {faceMood && <span className="face-mood">{faceMood}</span>}
        </span>
      )}
      {hasSpace ? `${text} ` : text}
    </span>
  );
});

/** The picture of a page whose words can't be shown on their own. */
function OnlyPicture({ book, page, why }: { book: OpenBook; page: number; why: string }) {
  const [url, setUrl] = useState('');
  const [isDark, setIsDark] = useState(false);
  useEffect(() => {
    let ownUrl = '';
    let isCurrent = true;
    const load = async () => {
      // The remote pages keep this URL and revoke it themselves.
      if (book.pages.kind === 'sent') return book.pages.remote.picture(page);
      ownUrl = URL.createObjectURL(await book.pages.pdf.picture(page, 1200, 0.8));
      return ownUrl;
    };
    load().then(
      (loaded) => {
        if (isCurrent) setUrl(loaded);
      },
      () => {},
    );
    return () => {
      isCurrent = false;
      if (ownUrl) URL.revokeObjectURL(ownUrl);
    };
  }, [book, page]);
  return (
    <figure className="only-picture">
      {why && <figcaption>{why}</figcaption>}
      {url && (
        <img
          className={isDark ? 'dark' : undefined}
          src={url}
          alt=""
          draggable={false}
          onLoad={(event) => setIsDark(isDarkPicture(event.currentTarget))}
        />
      )}
    </figure>
  );
}
