import { X } from 'lucide-react';
import { decline, setControl, toggleAsking } from '../room/control.ts';
import {
  askersOf,
  hasControl,
  isOwner,
  isOwnerGone,
  otherReaders,
  ownerOf,
} from '../room/permissions.ts';
import { goToRoom } from '../room/roomPage.ts';
import { set, type State, useApp } from '../state.ts';
import { Avatar, Name } from '../ui/Profile.tsx';
import { useSettled } from '../ui/useSettled.ts';

/** The bar is only needed when somebody else is in the book. */
export const hasControlBar = (state: State) => otherReaders(state).length > 0 || isOwnerGone(state);

/** Says who has control. The owner gives it here, and the others ask for it here. */
export function ControlBar() {
  const isShown = useApp(hasControlBar);
  const owner = useApp(ownerOf);
  const amOwner = useApp(isOwner);
  const isInControl = useApp(hasControl);
  const asker = useApp((state) => askersOf(state)[0]);
  if (!isShown) return null;
  if (asker !== undefined) return <Asker key={asker} id={asker} />;
  if (amOwner || isInControl) return <InControl canShare={amOwner} />;
  if (owner !== undefined) return <Viewer owner={owner} />;
  return (
    <div className="control-bar">
      <span className="bar-text">The person who shared this book has left</span>
    </div>
  );
}

function InControl({ canShare }: { canShare: boolean }) {
  const isListening = useApp((state) => state.voice !== null);
  return (
    <div className="control-bar mine">
      <span className="bar-text">
        {isListening ? 'Listening together' : 'You have control'}
        <span className="bar-note">Everyone follows you</span>
      </span>
      {canShare && (
        <button className="quiet" onClick={() => set({ sheet: 'people' })}>
          Share control
        </button>
      )}
    </div>
  );
}

/** Someone who can only view follows the room, goes back to it, or asks for control. */
function Viewer({ owner }: { owner: string }) {
  const roomPage = useApp((state) => state.table?.place.page ?? 0);
  const isAway = useApp((state) => !state.following && state.page !== roomPage);
  const isListening = useApp((state) => state.voice !== null);
  const isAsking = useApp((state) => state.wantsControl);
  const activity = isListening ? 'Listening together' : 'Shares this book with you';
  return (
    <div className="control-bar">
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
        <button
          className={isAsking ? 'quiet on' : 'quiet'}
          aria-pressed={isAsking}
          onClick={toggleAsking}
        >
          {isAsking ? 'Asked' : 'Ask for control'}
        </button>
      )}
    </div>
  );
}

/** Somebody would like to have control, and the owner decides. */
function Asker({ id }: { id: string }) {
  // The buttons come up where "Share control" was, so a tap that was already on its way must not count.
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
  const isAsked = useApp((state) => askersOf(state).length > 0);
  if (!isAsked) return null;
  return <div className="small-control-bar">Someone asks for control</div>;
}
