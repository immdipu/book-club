import { Hand } from 'lucide-react';
import { currentReader } from '../room/messages.ts';
import { companions, followReader, isBookGone, leaveBook, mayTakeTurn, passTo, takeTurn, toggleHand } from '../room/together.ts';
import { set, useApp, type State } from '../state.ts';
import { Avatar, inkOf, Name } from '../ui/Profile.tsx';

const readerOf = (state: State) =>
  currentReader(
    state.table,
    state.people.map((person) => person.id),
  );

/** Taking turns only matters once somebody else is in the book. */
export function showsTurns(state: State): boolean {
  if (!state.together || !state.me) return false;
  return companions(state).length > 0 || readerOf(state) !== state.me.id;
}

/** Says whose turn it is to read aloud, and offers the one thing you can do about it. */
export function TurnBar() {
  const isShown = useApp(showsTurns);
  const reader = useApp(readerOf);
  const others = useApp((state) => state.others);
  const me = useApp((state) => state.me);
  const following = useApp((state) => state.following);
  const page = useApp((state) => state.page);
  const isGone = useApp(isBookGone);

  if (!isShown || !me) return null;
  if (isGone) {
    return (
      <div className="turn-bar">
        <span className="turn-text">The PDF’s owner left with the book. You can still read the pages you have.</span>
        <button className="soft" onClick={leaveBook}>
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
        <button className="solid" onClick={takeTurn}>
          I’ll read
        </button>
      </div>
    );
  }
  const readerPage = others[reader]?.page;
  const isAway = !following && readerPage !== undefined && readerPage !== page;
  return (
    <div className={isAway ? 'turn-bar away' : 'turn-bar'}>
      <Avatar id={reader} size={36} />
      <span className="turn-text">
        <Name id={reader} width={150} />
        <span className="turn-note">{isAway ? `On page ${readerPage + 1}` : 'Reading aloud'}</span>
      </span>
      <ListenerButton isAway={isAway} />
    </div>
  );
}

/** What I can do while someone else reads: catch up, take the turn, or ask for it. */
function ListenerButton({ isAway }: { isAway: boolean }) {
  const mayTake = useApp(mayTakeTurn);
  const handUp = useApp((state) => state.handUp);
  if (isAway) {
    return (
      <button className="solid" onClick={followReader}>
        Go there
      </button>
    );
  }
  if (mayTake) {
    return (
      <button className="soft" onClick={takeTurn}>
        I’ll read
      </button>
    );
  }
  return (
    <button className={handUp ? 'soft on' : 'soft'} aria-pressed={handUp} onClick={toggleHand}>
      <Hand size={17} aria-hidden="true" />
      {handUp ? 'Waiting' : 'Ask to read'}
    </button>
  );
}

/** When someone asked to read, the turn goes to them with one tap. */
function MyTurn({ id }: { id: string }) {
  const ink = useApp((state) => state.ink);
  const waiting = useApp((state) => companions(state).find((one) => state.others[one].handUp));
  return (
    <div className="turn-bar mine" style={{ background: inkOf(ink) }}>
      <Avatar id={waiting ?? id} size={36} />
      <span className="turn-text">
        {waiting === undefined ? (
          'Your turn to read'
        ) : (
          <>
            <Name id={waiting} width={150} isOnInk />
            <span className="turn-note">Wants to read</span>
          </>
        )}
      </span>
      <button className="on-color" onClick={() => (waiting === undefined ? set({ sheet: 'people' }) : passTo(waiting))}>
        Pass the turn
      </button>
    </div>
  );
}

/** In Free4Talk's small floating window there is only room for the most important news. */
export function SmallTurnBar() {
  const isMine = useApp((state) => showsTurns(state) && readerOf(state) === state.me?.id);
  const ink = useApp((state) => state.ink);
  if (!isMine) return null;
  return (
    <div className="small-turn-bar" style={{ background: inkOf(ink) }}>
      Your turn to read
    </div>
  );
}
