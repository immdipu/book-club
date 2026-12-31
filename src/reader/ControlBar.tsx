import { X } from 'lucide-react';
import { decline, setControl, toggleAsking } from '../room/control.ts';
import { askersOf, hasControl, otherReaders, ownerOf } from '../room/permissions.ts';
import { goToRoom } from '../room/roomPage.ts';
import { set, type State, useApp } from '../state.ts';
import { Avatar, Name } from '../ui/Profile.tsx';
import { useSettled } from '../ui/useSettled.ts';
import { useSwipeAway } from '../ui/useSwipeAway.ts';
import { isPaused } from '../voice/listening.ts';

/** People who view have the bar until they close it. As long as it is there, the page is a little smaller. */
export const hasControlBar = (state: State) =>
  otherReaders(state).length > 0 && !hasControl(state) && !state.isControlBarClosed;

export const hasAsker = (state: State) => askersOf(state).length > 0;

/** Here people ask for control, and the owner answers. */
export function ControlBar() {
  const isShown = useApp(hasControlBar);
  const owner = useApp(ownerOf);
  const asker = useApp((state) => askersOf(state)[0]);
  if (asker !== undefined) return <Asker key={asker} id={asker} />;
  return isShown && owner !== undefined ? <Viewer owner={owner} /> : null;
}

/**
 * Someone who can only view follows the room, goes back to it, or asks for control. They swipe the bar away on a phone
 * and close it with a button on a computer.
 */
function Viewer({ owner }: { owner: string }) {
  const roomPage = useApp((state) => state.table?.place.page ?? 0);
  const isAway = useApp((state) => !state.following && state.page !== roomPage);
  const isListening = useApp((state) => state.voice !== null);
  const isInPause = useApp(isPaused);
  const { swipeable, leave } = useSwipeAway(() => set({ isControlBarClosed: true }));
  let activity = 'Shares this book';
  if (isListening) activity = isInPause ? 'Listening is paused' : 'Listening together';
  return (
    <div className="control-bar" {...swipeable}>
      <Avatar id={owner} size={26} />
      <span className="bar-text">
        <Name id={owner} width={150} />
        <span className="bar-note">{isAway ? `On page ${roomPage + 1}` : activity}</span>
      </span>
      {isAway ? (
        <button className="primary" onClick={goToRoom}>
          Go there
        </button>
      ) : (
        <AskButton />
      )}
      <button className="icon bar-close" aria-label="Close" onClick={() => leave(0)}>
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

export function AskButton() {
  const isAsking = useApp((state) => state.wantsControl);
  return (
    <button
      className={isAsking ? 'quiet on' : 'quiet'}
      aria-pressed={isAsking}
      onClick={toggleAsking}
    >
      {isAsking ? 'Asked' : 'Ask for control'}
    </button>
  );
}

/** Somebody would like to have control, and the owner decides. */
function Asker({ id }: { id: string }) {
  // The bar comes up over the page, so a tap that was already on its way must not count.
  const isReady = useSettled(id) === id;
  return (
    <div className="control-bar">
      <Avatar id={id} size={26} />
      <span className="bar-text">
        <Name id={id} width={150} />
        <span className="bar-note">Asks for control</span>
      </span>
      <button className="primary" disabled={!isReady} onClick={() => setControl(id, true)}>
        Give control
      </button>
      <button className="icon" aria-label="Not now" disabled={!isReady} onClick={() => decline(id)}>
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

/** For Free4Talk's small floating window, which only has room for one line. */
export function SmallControlBar() {
  const isAsked = useApp(hasAsker);
  if (!isAsked) return null;
  return <div className="small-control-bar">Someone asks for control</div>;
}
