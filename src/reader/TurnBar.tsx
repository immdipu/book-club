import { Hand, X } from 'lucide-react';
import { leaveBook } from '../room/leaving.ts';
import { answerOffer, openMyOffer, takeBackOffer } from '../room/offers.ts';
import {
  canChangeBook,
  canTakeTurn,
  companions,
  deciderOf,
  isBookGone,
  isHandUp,
  isMyTurn,
  isOffering,
  isSelfBlocked,
  offersToMe,
  readerOf,
} from '../room/permissions.ts';
import { goToRoom, passTo, takeTurn, toggleHand } from '../room/turns.ts';
import { set, type State, useApp } from '../state.ts';
import { Avatar, Name } from '../ui/Profile.tsx';
import { useSettled } from '../ui/useSettled.ts';

/** The bar is only needed when somebody else is in the book, or when there is an offer to open another one. */
export function hasTurnBar(state: State): boolean {
  if (!state.me) return false;
  if (offersToMe(state).length > 0) return true;
  if (!state.together) return isOffering(state);
  return companions(state).length > 0 || isBookGone(state);
}

export function TurnBar() {
  const isShown = useApp(hasTurnBar);
  const reader = useApp(readerOf);
  const me = useApp((state) => state.me);
  const following = useApp((state) => state.following);
  const page = useApp((state) => state.page);
  const roomPage = useApp((state) => state.table?.page ?? 0);
  const isGone = useApp(isBookGone);
  const isListening = useApp((state) => state.voice !== null);
  const hasOffered = useApp(isOffering);
  const offer = useApp((state) => offersToMe(state)[0]);

  if (!isShown || !me) return null;
  if (hasOffered) return <MyOffer />;
  if (offer !== undefined) return <Offer key={offer} id={offer} />;
  if (isGone) {
    return (
      <div className="turn-bar">
        <span className="turn-text">
          The PDF’s owner left with the book.{' '}
          <span className="turn-more">You can still read the pages you have.</span>
        </span>
        <button className="quiet" onClick={leaveBook}>
          Other books
        </button>
      </div>
    );
  }
  if (reader === me.id) return <MyTurn id={me.id} />;
  if (reader === null) {
    return (
      <div className="turn-bar">
        <span className="turn-text">Nobody is reading aloud</span>
        <button className="primary" onClick={takeTurn}>
          I’ll read
        </button>
      </div>
    );
  }

  const isAway = !following && roomPage !== page;
  const activity = isListening ? 'Listening together' : 'Reading aloud';
  return (
    <div className={isAway ? 'turn-bar away' : 'turn-bar'}>
      <Avatar id={reader} size={26} />
      <span className="turn-text">
        <Name id={reader} width={150} />
        <span className="turn-note">{isAway ? `On page ${roomPage + 1}` : activity}</span>
      </span>
      <ListenerButton isAway={isAway} />
    </div>
  );
}

/** What a listener can do: catch up, take the turn, or ask for it. */
function ListenerButton({ isAway }: { isAway: boolean }) {
  const canTake = useApp(canTakeTurn);
  const handUp = useApp(isHandUp);
  const isStopped = useApp(isSelfBlocked);

  if (isAway) {
    return (
      <button className="primary" onClick={goToRoom}>
        Go there
      </button>
    );
  }
  if (canTake) {
    return (
      <button className="quiet" onClick={takeTurn}>
        I’ll read
      </button>
    );
  }
  if (isStopped) return null;
  return (
    <button className={handUp ? 'quiet on' : 'quiet'} aria-pressed={handUp} onClick={toggleHand}>
      <Hand size={16} aria-hidden="true" />
      {handUp ? 'Waiting' : 'Ask to read'}
    </button>
  );
}

/** Someone else would like to open another book, and this person decides. */
function Offer({ id }: { id: string }) {
  const title = useApp((state) => state.others[id]?.offer);
  // "Open it" appears where "Pass the turn" was, and the other person can switch to another book. So it waits a moment.
  const isReady = useSettled(title) === title;
  return (
    <div className="turn-bar">
      <Avatar id={id} size={26} />
      <span className="turn-text">
        <Name id={id} width={150} />
        <span className="turn-note offer" dir="auto">
          Wants to open {title}
        </span>
      </span>
      <button className="quiet" disabled={!isReady} onClick={() => answerOffer(id, true)}>
        Open it
      </button>
      <button className="icon" aria-label="Not now" onClick={() => answerOffer(id, false)}>
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

/** This person asked to open their book for everyone, and reads it alone until someone answers. */
function MyOffer() {
  const decider = useApp(deciderOf);
  const canOpen = useApp(canChangeBook);
  const isWaiting = decider !== null && !canOpen;
  return (
    <div className="turn-bar">
      {isWaiting && <Avatar id={decider} size={26} />}
      <span className="turn-text">
        {canOpen ? 'You can open this book now' : 'Asked to read together'}
        {isWaiting && <span className="turn-note">Waiting for an answer</span>}
      </span>
      {canOpen && (
        <button className="primary" onClick={openMyOffer}>
          For everyone
        </button>
      )}
      <button className="quiet" onClick={takeBackOffer}>
        Cancel
      </button>
    </div>
  );
}

/** When someone has asked to read, one tap passes the turn to them. Otherwise it opens the list of people. */
function MyTurn({ id }: { id: string }) {
  const isListening = useApp((state) => state.leadsVoice);
  const waiting = useApp((state) => state.hands.find((hand) => companions(state).includes(hand)));
  const activity = isListening ? 'Listening together' : 'Your turn to read';
  // Someone who asks at the last moment must not get a turn that was meant for another person.
  const isReady = useSettled(waiting) === waiting && waiting !== undefined;
  return (
    <div className="turn-bar mine">
      <Avatar id={waiting ?? id} size={26} />
      <span className="turn-text">
        {waiting === undefined ? (
          activity
        ) : (
          <>
            <Name id={waiting} width={150} />
            <span className="turn-note">Wants to read next</span>
          </>
        )}
      </span>
      <button
        className={waiting === undefined ? 'quiet' : 'primary'}
        onClick={() => (isReady ? passTo(waiting) : set({ sheet: 'people' }))}
      >
        Pass the turn
      </button>
    </div>
  );
}

/** For Free4Talk's small floating window, which only has room for one line. */
export function SmallTurnBar() {
  const message = useApp((state) => {
    if (!hasTurnBar(state)) return null;
    if (offersToMe(state).length > 0) return 'Someone wants to open a book';
    if (!isMyTurn(state)) return null;
    const isAsked = state.hands.some((id) => companions(state).includes(id));
    return isAsked ? 'Someone wants to read' : 'Your turn to read';
  });
  if (!message) return null;
  return <div className="small-turn-bar">{message}</div>;
}
