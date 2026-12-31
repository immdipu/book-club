import { useEffect, useRef, type PointerEvent, type ReactNode } from 'react';
import { set } from '../state.ts';

const close = () => set({ sheet: null });

/** Slides up from the bottom on a phone, and opens below the top bar on a wide screen. */
export function Sheet({
  title,
  isTall = false,
  children,
}: {
  title: string;
  isTall?: boolean;
  children: ReactNode;
}) {
  const sheet = useRef<HTMLDivElement>(null);
  const drag = useRef<{ startY: number; startTime: number; offset: number } | null>(null);

  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    // Without preventScroll, phones scroll the whole app while the sheet slides up.
    sheet.current?.focus({ preventScroll: true });
    return () => {
      // The focus may be in the room's chat by now.
      if (document.hasFocus()) previousFocus?.focus?.({ preventScroll: true });
    };
  }, []);

  const startDrag = (event: PointerEvent) => {
    if (matchMedia('(min-width: 720px)').matches) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { startY: event.clientY, startTime: event.timeStamp, offset: 0 };
    sheet.current!.style.transition = 'none';
  };

  const moveDrag = (event: PointerEvent) => {
    if (!drag.current) return;
    const distance = event.clientY - drag.current.startY;
    // Down it follows the finger, up it only gives a little.
    drag.current.offset = distance < 0 ? distance / 6 : distance;
    sheet.current!.style.transform = `translateY(${drag.current.offset}px)`;
  };

  const endDrag = (event: PointerEvent) => {
    if (!drag.current) return;
    const { offset, startTime } = drag.current;
    drag.current = null;
    const speed = offset / Math.max(1, event.timeStamp - startTime);
    const element = sheet.current!;
    element.style.transition = '';
    const isFarEnough = offset > element.offsetHeight * 0.35;
    const isFlick = offset > 24 && speed > 0.5;
    if (isFarEnough || isFlick) close();
    else element.style.transform = '';
  };

  return (
    <>
      <div className="sheet-back" onClick={close} />
      <div
        className={isTall ? 'sheet tall' : 'sheet'}
        role="dialog"
        aria-label={title}
        tabIndex={-1}
        ref={sheet}
      >
        <div
          className="sheet-grip"
          onPointerDown={startDrag}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          aria-hidden="true"
        >
          <span />
        </div>
        {children}
      </div>
    </>
  );
}
