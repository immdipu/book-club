import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { type PageText, textBetween } from '../../pdf/pageText.ts';
import { boxesFor, findWordAt } from '../../pdf/wordBoxes.ts';
import { hasTurnBar } from '../TurnBar.tsx';
import { moodLabel, moodOf } from '../moods.ts';
import { Ribbon } from './Ribbon.tsx';
import { bringIntoView } from './bringIntoView.ts';
import { usePageText } from './usePageText.ts';
import { useWordTouch } from './useWordTouch.ts';
import { type Finger, type Mark, markKey } from '../../room/messages.ts';
import { isBookGone, isMyTurn } from '../../room/permissions.ts';
import { get, type OpenBook, useApp } from '../../state.ts';
import { Avatar } from '../../ui/Profile.tsx';
import { lowFrame, useMedia } from '../../ui/useMedia.ts';

/** Shows a page as it looks in the PDF. */
export function PicturePage({
  book,
  page,
  space,
}: {
  book: OpenBook;
  page: number;
  space: { width: number; height: number };
}) {
  const zoom = useApp((state) => state.look.zoom);
  const minimized = useApp((state) => state.minimized);
  const text = usePageText(book, page);
  const [isDark, setDark] = useState(false);
  const checkColors = (picture: CanvasImageSource) => setDark(isDarkPicture(picture));
  const width = text?.width ?? book.width;
  const height = text?.height ?? book.height;

  const isLow = useMedia(lowFrame);
  // On a phone the turn bar takes a row of its own, and the last lines of a page must stay above it.
  // In a low window every page is taller than the screen, so there the letters keep their size.
  const isTight = useApp(hasTurnBar) && space.width < 600 && !isLow;
  // What the bars take away, above and below.
  const barSpace = isLow ? 66 : 144;
  const gutter = space.width < 600 ? 8 : 28;
  const widest = space.width - gutter * 2;
  const fitsHeight = ((space.height - barSpace) * width) / height;
  // A slide has large letters and is looked at as a whole. Two book pages side by side are not that wide.
  const isSlide = width > height * 1.6;
  // Letters of a usual book must stay readable, so a big page may be taller than the screen.
  const readable = isSlide ? 520 : width * (isTight ? 1.1 : 1.42);
  const paperWidth = minimized
    ? space.width
    : Math.round(Math.min(widest, Math.max(fitsHeight, readable)) * zoom);
  const paperHeight = Math.round((paperWidth * height) / width);

  const surface = useWordTouch(page, (clientX, clientY, isHolding) => {
    const paper = surface.current?.querySelector('.paper');
    if (!paper || !text) return -1;
    const box = paper.getBoundingClientRect();
    const reach = isHolding ? 60 : 9;
    // Beside the words, a highlight stays on the line of the finger.
    const reachAcross = isHolding ? 2000 : reach;
    return findWordAt(
      text.words,
      (clientX - box.left) / box.width,
      (clientY - box.top) / box.height,
      reachAcross / box.width,
      reach / box.height,
    );
  });

  return (
    <div className="picture-page" ref={surface}>
      {/* Rings and highlights on a dark cover or slide look as they do at night. */}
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

/** True for covers, photos and dark slides. White paper with words is far above the limit. */
export function isDarkPicture(picture: CanvasImageSource): boolean {
  const small = document.createElement('canvas');
  small.width = 16;
  small.height = 16;
  const pen = small.getContext('2d')!;
  pen.drawImage(picture, 0, 0, 16, 16);
  const spots = pen.getImageData(0, 0, 16, 16).data;
  // The fourth number of each spot says how solid it is, which is always 255 here.
  const average = spots.reduce((sum, one) => sum + one, 0) / spots.length;
  return average < 176;
}

type OnDrawn = (picture: CanvasImageSource) => void;

function DrawnPage({
  book,
  page,
  width,
  onDrawn,
}: {
  book: OpenBook;
  page: number;
  width: number;
  onDrawn: OnDrawn;
}) {
  const holder = useRef<HTMLDivElement>(null);
  const [isDamaged, setDamaged] = useState(false);
  useEffect(() => {
    if (book.pages.kind !== 'here') return;
    let isCurrent = true;
    const canvas = document.createElement('canvas');
    const sharpness = Math.min(window.devicePixelRatio || 1, 2.5);
    const drawing = book.pages.pdf.draw(page, canvas, width * sharpness);
    drawing.finished.then(
      // The old picture stays until the new one is ready, so zooming never flashes white.
      () => {
        holder.current?.replaceChildren(canvas);
        if (isCurrent) onDrawn(canvas);
      },
      () => isCurrent && setDamaged(true),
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

type SentPageProps = {
  book: OpenBook;
  page: number;
  text: PageText | null;
  width: number;
  onDrawn: OnDrawn;
};

function SentPage({ book, page, text, width, onDrawn }: SentPageProps) {
  const [address, setAddress] = useState('');
  const [isShown, setShown] = useState(false);
  const isGone = useApp(isBookGone);
  useEffect(() => {
    if (book.pages.kind !== 'sent') return;
    let isCurrent = true;
    setAddress('');
    setShown(false);
    void book.pages.remote.picture(page).then((ready) => isCurrent && setAddress(ready));
    return () => {
      isCurrent = false;
    };
  }, [book, page]);

  // A scan has no words to show while its picture is on the way.
  const hasWords = text !== null && text.words.length > 0;
  return (
    <>
      {!isShown && hasWords && <DraftPage text={text} width={width} />}
      {!isShown && !hasWords && !isGone && <span className="page-waiting" />}
      {!isShown && !hasWords && isGone && (
        <p className="page-gone">This page did not arrive before the book left.</p>
      )}
      {address && (
        <div className={isShown ? 'picture' : 'picture hidden'}>
          <img
            src={address}
            alt=""
            draggable={false}
            onLoad={(event) => {
              setShown(true);
              onDrawn(event.currentTarget);
            }}
          />
        </div>
      )}
    </>
  );
}

/** The words of a page, set in place while its picture is still on the way. */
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

function Marks({ page, text, height }: { page: number; text: PageText; height: number }) {
  const allMarks = useApp((state) => state.marks);
  const fingers = useApp((state) => state.fingers);
  const held = useApp((state) => state.held);
  const asked = useApp((state) => (state.asked?.page === page ? state.asked : null));
  const found = useApp((state) => (state.found?.page === page ? state.found : null));
  const voice = useApp((state) => (state.voice?.page === page ? state.voice : null));
  const marks = useMemo(() => allMarks.filter((mark) => mark.page === page), [allMarks, page]);
  const reactions = useMemo(() => {
    const byLine = new Map<number, Mark[]>();
    for (const mark of marks) {
      const line = mark.mood && text.words[mark.from]?.line;
      if (line !== undefined) byLine.set(line, [...(byLine.get(line) ?? []), mark]);
    }
    return [...byLine];
  }, [marks, text]);
  const pointers = Object.entries(fingers).filter(
    ([, finger]) => finger.page === page && text.words[finger.from],
  );
  // Words that were just kept already have their colour.
  const isKept = (finger: Finger) =>
    marks.some((mark) => !mark.mood && mark.from === finger.from && mark.to === finger.to);

  const place = (box: { x: number; y: number; w: number; h: number }) => ({
    left: `${box.x * 100}%`,
    top: `${box.y * 100}%`,
    width: `${box.w * 100}%`,
    height: `${box.h * 100}%`,
  });
  const strokes = (key: string, from: number, to: number, kind: string) =>
    boxesFor(text.words, from, to).map((box, index) => (
      <span key={`${key}-${index}`} className={`stroke ${kind}`} style={place(box)} />
    ));

  // Faces and reactions stand in the margins, so they never cover the words. On a page with two columns each has its own.
  const margins = useMemo(() => {
    const lineStarts = new Map<number, number>();
    for (const { line, x } of text.words)
      lineStarts.set(line, Math.min(x, lineStarts.get(line) ?? 1));
    const left = `${Math.min(1, ...lineStarts.values()) * 100}%`;
    const right = `${Math.max(0, ...text.words.map((word) => word.x + word.w)) * 100}%`;
    return {
      left,
      right,
      isRight: (word: number) => lineStarts.get(text.words[word].line)! > 0.45,
    };
  }, [text]);
  const askedWord = asked ? text.words[asked.word] : undefined;
  return (
    <div className="marks">
      <div className="strokes">
        {voice && (
          <Spoken key={voice.from} places={boxesFor(text.words, voice.from, voice.to).map(place)} />
        )}
        {marks.map((mark) =>
          strokes(markKey(mark), mark.from, mark.to, mark.mood ? 'moody' : 'kept'),
        )}
        {pointers.map(
          ([id, finger]) => !isKept(finger) && strokes(id, finger.from, finger.to, 'live'),
        )}
        {held?.page === page && strokes('held', held.from, held.to, 'live')}
      </div>
      {askedWord && <span className="asked-word" style={place(askedWord)} />}
      {found && (
        <Rings
          key={`${found.from}-${found.to}`}
          places={boxesFor(text.words, found.from, found.to).map(place)}
        />
      )}
      {reactions.map(([line, group]) => {
        // A face takes the place in the margin for a moment, and shows its own reaction.
        if (pointers.some(([, finger]) => text.words[finger.from].line === line)) return null;
        const { y, h } = text.words[group[0].from];
        const label = moodLabel(group);
        const isRight = margins.isRight(group[0].from);
        // A label with two signs is 26 pixels wide. It ends at the edge of the screen or at the words, whichever comes first.
        const left = isRight
          ? `max(${margins.right}, min(${margins.right} + 5px, 100% - 26px))`
          : `min(${margins.left}, max(${margins.left} - 5px, 26px))`;
        return (
          <span
            key={`${line} ${label}`}
            className={isRight ? 'mood right' : 'mood'}
            // In small print the lines are closer together than two of these.
            style={{
              left,
              top: `${(y + h / 2) * 100}%`,
              fontSize: Math.min(12, h * height * 1.25),
            }}
          >
            <Signs label={label} />
          </span>
        );
      })}
      {pointers.map(([id, finger]) => {
        const { y, h } = text.words[finger.from];
        const side = margins.isRight(finger.from) ? 'right' : 'left';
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

/** The number beside a sign is a part of the text, and does not shine at night. */
export const Signs = ({ label }: { label: string }) => (
  <>
    <span className="signs">{label.replace(/\d+$/, '')}</span>
    {label.match(/\d+$/)?.[0]}
  </>
);

/** Shows where the words are that someone jumped to. */
function Rings({ places }: { places: CSSProperties[] }) {
  const first = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (first.current) bringIntoView(first.current, 'instant');
  }, []);
  return places.map((place, index) => (
    <span key={index} ref={index === 0 ? first : undefined} className="asked-word" style={place} />
  ));
}

/** The sentence that is read aloud. It stays in sight. */
function Spoken({ places }: { places: CSSProperties[] }) {
  const first = useRef<HTMLSpanElement>(null);
  const last = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (first.current && get().following)
      bringIntoView(first.current, 'smooth', last.current ?? undefined);
  }, []);
  return places.map((place, index) => (
    <span
      key={index}
      className="stroke spoken"
      style={place}
      ref={index === 0 ? first : index === places.length - 1 ? last : undefined}
    />
  ));
}

/** Everyone who reads along gets to see the line that someone points at. The page of whoever reads aloud stays where it is. */
export const isFollowingReader = () => get().following && !isMyTurn(get());

/** The face of someone who points at a line. */
function PointingFace(props: {
  id: string;
  mood: string;
  side: 'left' | 'right';
  edge: string;
  top: number;
}) {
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
