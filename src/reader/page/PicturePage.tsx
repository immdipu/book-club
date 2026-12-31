import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { type PageText, textBetween, type Word } from '../../pdf/pageText.ts';
import { type Box, boxesFor, findWordAt } from '../../pdf/wordBoxes.ts';
import { type Finger, type Mark, markKey } from '../../room/messages.ts';
import { isBookGone, isMyTurn } from '../../room/permissions.ts';
import { get, type OpenBook, useApp } from '../../state.ts';
import { Avatar } from '../../ui/Profile.tsx';
import { lowFrame, useMedia } from '../../ui/useMedia.ts';
import { moodLabel, moodOf } from '../moods.ts';
import { hasTurnBar } from '../TurnBar.tsx';
import { bringIntoView } from './bringIntoView.ts';
import { Ribbon } from './Ribbon.tsx';
import { usePageText } from './usePageText.ts';
import { useWordTouch } from './useWordTouch.ts';

type Size = { width: number; height: number };

type OnDrawn = (picture: CanvasImageSource) => void;

/** Shows a page as it looks in the PDF. */
export function PicturePage({ book, page, space }: { book: OpenBook; page: number; space: Size }) {
  const zoom = useApp((state) => state.look.zoom);
  const minimized = useApp((state) => state.minimized);
  const text = usePageText(book, page);
  const [isDark, setIsDark] = useState(false);
  const checkColors = (picture: CanvasImageSource) => setIsDark(isDarkPicture(picture));
  const width = text?.width ?? book.width;
  const height = text?.height ?? book.height;

  const isLow = useMedia(lowFrame);
  const isTurnBarShown = useApp(hasTurnBar);
  const paperWidth = minimized
    ? space.width
    : Math.round(usualPaperWidth({ width, height }, space, isLow, isTurnBarShown) * zoom);
  const paperHeight = Math.round((paperWidth * height) / width);

  const surface = useWordTouch(page, (clientX, clientY, isHolding) => {
    const paper = surface.current?.querySelector('.paper');
    if (!paper || !text) return -1;
    const box = paper.getBoundingClientRect();
    const reachY = isHolding ? 60 : 9;
    // Beside the words, a highlight stays on the line of the finger.
    const reachX = isHolding ? 2000 : reachY;
    return findWordAt(
      text.words,
      (clientX - box.left) / box.width,
      (clientY - box.top) / box.height,
      reachX / box.width,
      reachY / box.height,
    );
  });

  return (
    <div className="picture-page" ref={surface}>
      {/* On a dark cover or slide, rings and highlights use the colors of the night theme. */}
      <div
        className="paper"
        data-theme={isDark ? 'night' : undefined}
        style={{ width: paperWidth, height: paperHeight }}
      >
        {book.pages.kind === 'here' ? (
          <DrawnPage book={book} page={page} width={paperWidth} onDrawn={checkColors} />
        ) : (
          <SentPage book={book} page={page} text={text} width={paperWidth} onDrawn={checkColors} />
        )}
        {text && <Marks page={page} text={text} height={paperHeight} />}
        {text && (
          <p className="for-screen-readers">{textBetween(text.words, 0, text.words.length - 1)}</p>
        )}
        <Ribbon page={page} />
      </div>
    </div>
  );
}

/** The width of the paper on screen at a zoom of 100%. */
function usualPaperWidth(page: Size, space: Size, isLow: boolean, isTurnBarShown: boolean): number {
  const isNarrow = space.width < 600;
  const gutter = isNarrow ? 8 : 28;
  const barSpace = isLow ? 66 : 144;
  const maxWidth = space.width - gutter * 2;
  const widthToFitHeight = ((space.height - barSpace) * page.width) / page.height;

  // A page may be taller than the screen, so that its letters stay readable.
  let readableWidth = page.width * 1.42;
  // On a phone the turn bar has its own row, and the page should end above it.
  // In a low window every page is taller than the screen anyway.
  if (isTurnBarShown && isNarrow && !isLow) readableWidth = page.width * 1.1;
  // A slide has large letters and should be seen as a whole. (Two book pages side by side are
  // less wide than this.)
  if (page.width > page.height * 1.6) readableWidth = 520;

  return Math.min(maxWidth, Math.max(widthToFitHeight, readableWidth));
}

/** True for covers, photos and dark slides. White paper with words is far above the limit. */
export function isDarkPicture(picture: CanvasImageSource): boolean {
  const canvas = document.createElement('canvas');
  canvas.width = 16;
  canvas.height = 16;
  const context = canvas.getContext('2d')!;
  context.drawImage(picture, 0, 0, 16, 16);
  const { data } = context.getImageData(0, 0, 16, 16);
  // This includes the alpha values, which are always 255 here. The limit takes that into account.
  const average = data.reduce((sum, value) => sum + value, 0) / data.length;
  return average < 176;
}

type DrawnPageProps = { book: OpenBook; page: number; width: number; onDrawn: OnDrawn };

/** A page of a PDF on this device. */
function DrawnPage({ book, page, width, onDrawn }: DrawnPageProps) {
  const holder = useRef<HTMLDivElement>(null);
  const [isDamaged, setIsDamaged] = useState(false);
  useEffect(() => {
    if (book.pages.kind !== 'here') return;
    let isCurrent = true;
    const canvas = document.createElement('canvas');
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2.5);
    const drawing = book.pages.pdf.draw(page, canvas, width * pixelRatio);
    drawing.finished.then(
      () => {
        // The old picture stays until the new one is ready, so zooming doesn't flash white.
        holder.current?.replaceChildren(canvas);
        if (isCurrent) onDrawn(canvas);
      },
      () => {
        if (isCurrent) setIsDamaged(true);
      },
    );
    return () => {
      isCurrent = false;
      drawing.cancel();
    };
  }, [book, page, width]);
  return (
    <>
      <div className="picture" ref={holder} />
      {isDamaged && <p className="page-gone">This page of the PDF is damaged.</p>}
    </>
  );
}

type SentPageProps = DrawnPageProps & { text: PageText | null };

/** A page that another device sends. Its words arrive before its picture. */
function SentPage({ book, page, text, width, onDrawn }: SentPageProps) {
  const [url, setUrl] = useState('');
  const [isShown, setIsShown] = useState(false);
  const isGone = useApp(isBookGone);
  useEffect(() => {
    if (book.pages.kind !== 'sent') return;
    let isCurrent = true;
    setUrl('');
    setIsShown(false);
    void book.pages.remote.picture(page).then((loaded) => {
      if (isCurrent) setUrl(loaded);
    });
    return () => {
      isCurrent = false;
    };
  }, [book, page]);

  // A scanned page has no words.
  const hasWords = text !== null && text.words.length > 0;
  return (
    <>
      {!isShown && hasWords && <DraftPage text={text} width={width} />}
      {!isShown && !hasWords && !isGone && <span className="page-waiting" />}
      {!isShown && !hasWords && isGone && (
        <p className="page-gone">This page did not arrive before the book left.</p>
      )}
      {url && (
        <div className={isShown ? 'picture' : 'picture hidden'}>
          <img
            src={url}
            alt=""
            draggable={false}
            onLoad={(event) => {
              setIsShown(true);
              onDrawn(event.currentTarget);
            }}
          />
        </div>
      )}
    </>
  );
}

/** The words of a page in their places, shown until the picture arrives. */
function DraftPage({ text, width }: { text: PageText; width: number }) {
  const height = (width * text.height) / text.width;
  return (
    <svg className="draft" viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      {text.words.map((word, index) => (
        <text
          key={index}
          x={word.x * width}
          y={(word.y + word.h * 0.76) * height}
          fontSize={word.h * height * 0.9}
          textLength={Math.max(1, word.w * width)}
          lengthAdjust="spacingAndGlyphs"
        >
          {word.text}
        </text>
      ))}
    </svg>
  );
}

const placeOf = (box: Box): CSSProperties => ({
  left: `${box.x * 100}%`,
  top: `${box.y * 100}%`,
  width: `${box.w * 100}%`,
  height: `${box.h * 100}%`,
});

/** Highlights, reactions, and the faces of people who point at a line. */
function Marks({ page, text, height }: { page: number; text: PageText; height: number }) {
  const { words } = text;
  const allMarks = useApp((state) => state.marks);
  const fingers = useApp((state) => state.fingers);
  const held = useApp((state) => state.held);
  const asked = useApp((state) => (state.asked?.page === page ? state.asked : null));
  const found = useApp((state) => (state.found?.page === page ? state.found : null));
  const voice = useApp((state) => (state.voice?.page === page ? state.voice : null));
  const marks = useMemo(() => allMarks.filter((mark) => mark.page === page), [allMarks, page]);
  const reactions = useMemo(() => reactionsByLine(marks, words), [marks, text]);
  const margins = useMemo(() => findMargins(words), [text]);
  const pointers = Object.entries(fingers).filter(
    ([, finger]) => finger.page === page && words[finger.from],
  );
  // Words that were just kept already have their color.
  const isKept = (finger: Finger) =>
    marks.some((mark) => !mark.mood && mark.from === finger.from && mark.to === finger.to);

  const strokes = (key: string, from: number, to: number, kind: string) =>
    boxesFor(words, from, to).map((box, index) => (
      <span key={`${key}-${index}`} className={`stroke ${kind}`} style={placeOf(box)} />
    ));

  const askedWord = asked ? words[asked.word] : undefined;
  return (
    <div className="marks">
      <div className="strokes">
        {voice && (
          <Spoken key={voice.from} places={boxesFor(words, voice.from, voice.to).map(placeOf)} />
        )}
        {marks.map((mark) =>
          strokes(markKey(mark), mark.from, mark.to, mark.mood ? 'moody' : 'kept'),
        )}
        {pointers.map(
          ([id, finger]) => !isKept(finger) && strokes(id, finger.from, finger.to, 'live'),
        )}
        {held?.page === page && strokes('held', held.from, held.to, 'live')}
      </div>
      {askedWord && <span className="asked-word" style={placeOf(askedWord)} />}
      {found && (
        <Rings
          key={`${found.from}-${found.to}`}
          places={boxesFor(words, found.from, found.to).map(placeOf)}
        />
      )}
      {reactions.map(([line, group]) => {
        // A face at this line takes the place of the reactions, and shows its own.
        if (pointers.some(([, finger]) => words[finger.from].line === line)) return null;
        const label = moodLabel(group);
        const word = words[group[0].from];
        return (
          <Reaction
            key={`${line} ${label}`}
            label={label}
            word={word}
            margins={margins}
            pageHeight={height}
          />
        );
      })}
      {pointers.map(([id, finger]) => {
        const { y, h, line } = words[finger.from];
        const side = margins.sideOf(line);
        return (
          <PointingFace
            key={id}
            id={id}
            mood={moodOf(marks, id, finger)}
            side={side}
            edge={margins[side]}
            top={y + h / 2}
          />
        );
      })}
    </div>
  );
}

function reactionsByLine(marks: Mark[], words: Word[]): [number, Mark[]][] {
  const byLine = new Map<number, Mark[]>();
  for (const mark of marks) {
    const line = words[mark.from]?.line;
    if (mark.mood && line !== undefined) byLine.set(line, [...(byLine.get(line) ?? []), mark]);
  }
  return [...byLine];
}

type Side = 'left' | 'right';

type Margins = { left: string; right: string; sideOf: (line: number) => Side };

/**
 * Faces and reactions stand in the margins, so they never cover the words.
 * On a page with two columns, the right column uses the right margin.
 */
function findMargins(words: Word[]): Margins {
  const lineStarts = new Map<number, number>();
  for (const { line, x } of words) lineStarts.set(line, Math.min(x, lineStarts.get(line) ?? 1));
  return {
    left: `${Math.min(1, ...lineStarts.values()) * 100}%`,
    right: `${Math.max(0, ...words.map((word) => word.x + word.w)) * 100}%`,
    sideOf: (line) => (lineStarts.get(line)! > 0.45 ? 'right' : 'left'),
  };
}

/** What people feel about a line, beside that line. */
function Reaction(props: { label: string; word: Word; margins: Margins; pageHeight: number }) {
  const { label, word, margins, pageHeight } = props;
  const isRight = margins.sideOf(word.line) === 'right';
  // A label with two signs is 26 pixels wide. It moves closer to the words to stay on the paper,
  // but never covers them.
  const left = isRight
    ? `max(${margins.right}, min(${margins.right} + 5px, 100% - 26px))`
    : `min(${margins.left}, max(${margins.left} - 5px, 26px))`;
  return (
    <span
      className={isRight ? 'mood right' : 'mood'}
      style={{
        left,
        top: `${(word.y + word.h / 2) * 100}%`,
        // In small print, labels of the usual size would overlap.
        fontSize: Math.min(12, word.h * pageHeight * 1.25),
      }}
    >
      <Signs label={label} />
    </span>
  );
}

/** The number after a sign is ordinary text, so it is outside the element that glows at night. */
export const Signs = ({ label }: { label: string }) => (
  <>
    <span className="signs">{label.replace(/\d+$/, '')}</span>
    {label.match(/\d+$/)?.[0]}
  </>
);

/** Rings around the words that someone jumped to. Its key changes with the words. */
function Rings({ places }: { places: CSSProperties[] }) {
  const first = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (first.current) bringIntoView(first.current, 'instant');
  }, []);
  return places.map((place, index) => (
    <span key={index} ref={index === 0 ? first : undefined} className="asked-word" style={place} />
  ));
}

/** The sentence that is read aloud. Its key changes with the sentence, so each one scrolls once. */
function Spoken({ places }: { places: CSSProperties[] }) {
  const first = useRef<HTMLSpanElement>(null);
  const last = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (first.current && get().following)
      bringIntoView(first.current, 'smooth', last.current ?? undefined);
  }, []);
  const refFor = (index: number) => {
    if (index === 0) return first;
    return index === places.length - 1 ? last : undefined;
  };
  return places.map((place, index) => (
    <span key={index} className="stroke spoken" style={place} ref={refFor(index)} />
  ));
}

/** Pointing at a line scrolls the page for everyone who follows, except whoever reads aloud. */
export const isFollowingReader = () => get().following && !isMyTurn(get());

/** The face of someone who points at a line. */
function PointingFace(props: { id: string; mood: string; side: Side; edge: string; top: number }) {
  const { id, mood, side, edge, top } = props;
  const face = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (face.current && isFollowingReader()) bringIntoView(face.current, 'smooth');
  }, [top]);
  return (
    <span ref={face} className={`finger-face ${side}`} style={{ left: edge, top: `${top * 100}%` }}>
      <Avatar id={id} size={26} />
      {mood && <span className="face-mood">{mood}</span>}
    </span>
  );
}
