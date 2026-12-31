import { Hand, X } from 'lucide-react';
import { leaveBook } from '../room/leaving.ts';
import { answerOffer, openMyOffer, takeBackOffer } from '../room/offers.ts';
import {
  isSelfBlocked,
  companions,
  deciderOf,
  isBookGone,
  isHandUp,
  isMyTurn,
  isOffering,
  canChangeBook,
  canTakeTurn,
  offersToMe,
  readerOf,
} from '../room/permissions.ts';
import { goToRoom, passTo, takeTurn, toggleHand } from '../room/turns.ts';
import { set, type State, useApp } from '../state.ts';
import { Avatar, Name } from '../ui/Profile.tsx';
import { useSettled } from '../ui/useSettled.ts';

/** Taking turns only matters once somebody else is in the book, or would like to open another one. */
export function hasTurnBar(state: State): boolean {
  if (!state.me) return false;
  if (offersToMe(state).length > 0) return true;
  if (!state.together) return isOffering(state);
  return companions(state).length > 0 || isBookGone(state);
}

/** Says whose turn it is to read aloud, and offers the one thing you can do about it. */
export function TurnBar() {
  const isShown = useApp(hasTurnBar);
  const reader = useApp(readerOf);
  const me = useApp((state) => state.me);
  const following = useApp((state) => state.following);
  const page = useApp((state) => state.page);
  const roomPage = useApp((state) => state.table?.page ?? 0);
  const isGone = useApp(isBookGone);
  const isListening = useApp((state) => state.voice !== null);
  const isAsking = useApp(isOffering);
  const offer = useApp((state) => offersToMe(state)[0]);

  if (!isShown || !me) return null;
  if (isAsking) return <MyOffer />;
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
  const news = isListening ? 'Listening together' : 'Reading aloud';
  return (
    <div className={isAway ? 'turn-bar away' : 'turn-bar'}>
      <Avatar id={reader} size={26} />
      <span className="turn-text">
        <Name id={reader} width={150} />
        <span className="turn-note">{isAway ? `On page ${roomPage + 1}` : news}</span>
      </span>
      <ListenerButton isAway={isAway} />
    </div>
  );
}

/** What I can do while someone else reads: catch up, take the turn, or ask for it. */
function ListenerButton({ isAway }: { isAway: boolean }) {
  const mayTake = useApp(canTakeTurn);
  const handUp = useApp(isHandUp);
  const isStopped = useApp(isSelfBlocked);
  if (isAway) {
    return (
      <button className="primary" onClick={goToRoom}>
        Go there
      </button>
    );
  }
  if (mayTake) {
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

/** Someone would like to open another book, and it is up to me. */
function Offer({ id }: { id: string }) {
  const title = useApp((state) => state.others[id]?.offer);
  // It comes up where "Pass the turn" was, and they can change their mind about the book.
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

/** I asked to open my book for everyone. Until someone answers, I read it alone. */
function MyOffer() {
  const decider = useApp(deciderOf);
  const isFree = useApp(canChangeBook);
  return (
    <div className="turn-bar">
      {decider !== null && !isFree && <Avatar id={decider} size={26} />}
      <span className="turn-text">
        {isFree ? 'You can open this book now' : 'Asked to read together'}
        {decider !== null && !isFree && <span className="turn-note">Waiting for an answer</span>}
      </span>
      {isFree && (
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

/** When someone asked to read, the turn goes to them with one tap. */
function MyTurn({ id }: { id: string }) {
  const isListening = useApp((state) => state.leadsVoice);
  const waiting = useApp((state) => state.hands.find((one) => companions(state).includes(one)));
  // Somebody who asks at the last moment does not get the turn that was meant for another person.
  const isReady = useSettled(waiting) === waiting && waiting !== undefined;
  return (
    <div className="turn-bar mine">
      <Avatar id={waiting ?? id} size={26} />
      <span className="turn-text">
        {waiting === undefined ? (
          isListening ? (
            'Listening together'
          ) : (
            'Your turn to read'
          )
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

/** In Free4Talk's small floating window there is only room for the most important news. */
export function SmallTurnBar() {
  const news = useApp((state) => {
    if (!hasTurnBar(state)) return null;
    if (offersToMe(state).length > 0) return 'Someone wants to open a book';
    if (!isMyTurn(state)) return null;
    const isAsked = state.hands.some((id) => companions(state).includes(id));
    return isAsked ? 'Someone wants to read' : 'Your turn to read';
  });
  if (!news) return null;
  return <div className="small-turn-bar">{news}</div>;
}
