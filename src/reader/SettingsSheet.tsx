import { type RefObject, useLayoutEffect, useRef } from 'react';
import { Sheet } from '../ui/Sheet.tsx';
import { VoiceList } from '../voice/VoiceList.tsx';
import { LookSettings } from './LookSettings.tsx';

/** The settings, and behind "More voices" a second page in the same sheet. It slides in from the right. */
export function SettingsSheet({ isShowingVoices }: { isShowingVoices: boolean }) {
  const menu = useRef<HTMLDivElement>(null);
  usePageChange(menu, isShowingVoices);
  return (
    <Sheet title={isShowingVoices ? 'Voices' : 'Text size and colours'}>
      <div className="menu" ref={menu}>
        <div className="menu-page" inert={isShowingVoices}>
          <LookSettings />
        </div>
        <div className="menu-page" inert={!isShowingVoices}>
          <VoiceList />
        </div>
      </div>
    </Sheet>
  );
}

/** The slide itself is in sheets.css. This lets the sheet grow or shrink along with it, and moves the focus. */
function usePageChange(menu: RefObject<HTMLDivElement | null>, isShowingVoices: boolean) {
  const lastHeight = useRef(0);
  useLayoutEffect(() => {
    const element = menu.current!;
    // The browser calls this later than the effect below, which still finds the height from before the change. When
    // someone goes back in the middle of the slide, it is the height of that moment.
    const observer = new ResizeObserver(() => {
      lastHeight.current = element.offsetHeight;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const element = menu.current!;
    // The sheet has just opened.
    if (lastHeight.current === 0) return;
    const buttonBack = isShowingVoices ? '.menu-back' : '.more-voices';
    element.querySelector<HTMLElement>(buttonBack)?.focus({ preventScroll: true });
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const heights = [lastHeight.current, element.offsetHeight].map((height) => `${height}px`);
    const easing = getComputedStyle(element).getPropertyValue('--move');
    // A second tap on "More voices" would choose the voice that slides under the finger.
    const pointerEvents = ['none', 'none'];
    const animation = element.animate(
      { height: heights, pointerEvents },
      { duration: 260, easing },
    );
    return () => animation.cancel();
  }, [isShowingVoices]);
}
