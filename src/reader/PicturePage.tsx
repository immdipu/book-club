import { useEffect, useMemo, useRef, useState } from 'react';
import { boxesFor, textBetween, wordAt, type PageText } from '../book/pageText.ts';
import { isBookGone } from '../room/together.ts';
import { useApp, type OpenBook } from '../state.ts';
import { Avatar, inkOf } from '../ui/Profile.tsx';
import { Ribbon } from './Ribbon.tsx';
import { usePageText } from './usePageText.ts';
import { useWordTouch } from './useWordTouch.ts';

const topSpace = 60;
const bottomSpace = 84;

/** Shows a page as it looks in the PDF. */
export function PicturePage({ book, page, space }: { book: OpenBook; page: number; space: { width: number; height: number } }) {
  const zoom = useApp((state) => state.look.zoom);
  const minimized = useApp((state) => state.minimized);
  const text = usePageText(book, page);
  const width = text?.width ?? book.width;
  const height = text?.height ?? book.height;

  const gutter = space.width < 600 ? 8 : 28;
  const widest = space.width - gutter * 2;
  const fitsHeight = ((space.height - topSpace - bottomSpace) * width) / height;
  // Letters of a usual book must stay readable, so a big page may be taller than the screen.
  const readable = width * 1.42;
  const paperWidth = minimized ? space.width : Math.round(Math.min(widest, Math.max(fitsHeight, readable)) * zoom);
  const paperHeight = Math.round((paperWidth * height) / width);

  const surface = useWordTouch(page, (clientX, clientY, isHolding) => {
    const paper = surface.current?.querySelector('.paper');
    if (!paper || !text) return -1;
    const box = paper.getBoundingClientRect();
    const reach = isHolding ? 60 : 9;
    return wordAt(
      text.words,
      (clientX - box.left) / box.width,
      (clientY - box.top) / box.height,
      reach / box.width,
      reach / box.height,
    );
  });

  return (
    <div className="picture-page" ref={surface}>
      <div className="paper" style={{ width: paperWidth, height: paperHeight }}>
        {book.pages.kind === 'here' ? (
          <DrawnPage book={book} page={page} width={paperWidth} />
        ) : (
          <SentPage book={book} page={page} text={text} width={paperWidth} />
        )}
        {text && <Marks page={page} text={text} />}
        {text && <p className="for-screen-readers">{textBetween(text.words, 0, text.words.length - 1)}</p>}
        <Ribbon page={page} />
      </div>
    </div>
  );
}

function DrawnPage({ book, page, width }: { book: OpenBook; page: number; width: number }) {
  const holder = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (book.pages.kind !== 'here') return;
    const canvas = document.createElement('canvas');
    const sharpness = Math.min(window.devicePixelRatio || 1, 2.5);
    const drawing = book.pages.pdf.draw(page, canvas, width * sharpness);
    drawing.finished.then(
      // The old picture stays until the new one is ready, so zooming never flashes white.
      () => holder.current?.replaceChildren(canvas),
      () => {},
    );
    return drawing.cancel;
  }, [book, page, width]);
  return <div className="picture" ref={holder} />;
}

function SentPage({ book, page, text, width }: { book: OpenBook; page: number; text: PageText | null; width: number }) {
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

  return (
    <>
      {!isShown && text && <DraftPage text={text} width={width} />}
      {!isShown && !text && !isGone && <span className="page-waiting" />}
      {!isShown && !text && isGone && <p className="page-gone">This page did not arrive before the book left.</p>}
      {address && (
        <div className={isShown ? 'picture' : 'picture hidden'}>
          <img src={address} alt="" draggable={false} onLoad={() => setShown(true)} />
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

function Marks({ page, text }: { page: number; text: PageText }) {
  const allMarks = useApp((state) => state.marks);
  const fingers = useApp((state) => state.fingers);
  const others = useApp((state) => state.others);
  const held = useApp((state) => state.held);
  const asked = useApp((state) => state.asked);
  const myInk = useApp((state) => state.ink);
  const marks = useMemo(() => allMarks.filter((mark) => mark.page === page), [allMarks, page]);

  const place = (box: { x: number; y: number; w: number; h: number }) => ({
    left: `${box.x * 100}%`,
    top: `${box.y * 100}%`,
    width: `${box.w * 100}%`,
    height: `${box.h * 100}%`,
  });
  const strokes = (key: string, from: number, to: number, ink: number, kind: string) =>
    boxesFor(text.words, from, to).map((box, index) => (
      <span key={`${key}-${index}`} className={`stroke ${kind}`} style={{ ...place(box), background: inkOf(ink) }} />
    ));

  // Faces stand in the margin, so they never cover the words.
  const leftEdge = useMemo(() => Math.min(1, ...text.words.map((word) => word.x)), [text]);
  const askedWord = asked?.page === page ? text.words[asked.word] : undefined;
  return (
    <div className="marks">
      {marks.map((mark) => strokes(mark.id, mark.from, mark.to, mark.ink, 'kept'))}
      {Object.entries(fingers)
        .filter(([, finger]) => finger.page === page)
        .map(([id, finger]) => strokes(id, finger.from, finger.to, others[id]?.ink ?? 0, 'live'))}
      {held?.page === page && strokes('held', held.from, held.to, myInk, 'live')}
      {askedWord && <span className="asked-word" style={place(askedWord)} />}
      {Object.entries(fingers)
        .filter(([, finger]) => finger.page === page && text.words[finger.from])
        .map(([id, finger]) => {
          const { y, h } = text.words[finger.from];
          return (
            <span key={id} className="finger-face" style={{ left: `${leftEdge * 100}%`, top: `${(y + h / 2) * 100}%` }}>
              <Avatar id={id} size={26} />
            </span>
          );
        })}
    </div>
  );
}
