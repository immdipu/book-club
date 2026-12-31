import { useEffect, useRef, type PointerEvent, type ReactNode } from 'react';
import { set } from '../state.ts';

const close = () => set({ sheet: null });

/** A panel that comes up from the bottom on a phone and hangs from the top bar on a wide screen. */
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
  const drag = useRef<{ y: number; at: number; moved: number } | null>(null);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    // Without this, phones scroll the whole app to show the sheet that is still coming up.
    sheet.current?.focus({ preventScroll: true });
    return () => {
      // The person may be typing in the room's chat by now.
      if (document.hasFocus()) before?.focus?.({ preventScroll: true });
    };
  }, []);

  const down = (event: PointerEvent) => {
    if (matchMedia('(min-width: 720px)').matches) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { y: event.clientY, at: event.timeStamp, moved: 0 };
    sheet.current!.style.transition = 'none';
  };
  const move = (event: PointerEvent) => {
    if (!drag.current) return;
    const distance = event.clientY - drag.current.y;
    // Pulling up meets resistance, pulling down follows the finger.
    drag.current.moved = distance < 0 ? distance / 6 : distance;
    sheet.current!.style.transform = `translateY(${drag.current.moved}px)`;
  };
  const up = (event: PointerEvent) => {
    if (!drag.current) return;
    const { moved, at } = drag.current;
    drag.current = null;
    const speed = moved / Math.max(1, event.timeStamp - at);
    const element = sheet.current!;
    element.style.transition = '';
    if (moved > element.offsetHeight * 0.35 || (moved > 24 && speed > 0.5)) close();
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
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          aria-hidden="true"
        >
          <span />
        </div>
        {children}
      </div>
    </>
  );
}
