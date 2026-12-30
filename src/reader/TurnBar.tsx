import { Hand } from 'lucide-react';
import { currentReader } from '../room/messages.ts';
import { followReader, isBookGone, leaveBook, mayTakeTurn, takeTurn, toggleHand } from '../room/together.ts';
import { set, useApp, type State } from '../state.ts';
import { Avatar, inkOf } from '../ui/Profile.tsx';

const readerOf = (state: State) =>
  currentReader(
    state.table,
    state.people.map((person) => person.id),
  );

/** Taking turns only matters once somebody else is in the book. */
export function showsTurns(state: State): boolean {
  if (!state.together || !state.me) return false;
  const bookId = state.table?.book?.id;
  const hasCompany = state.people.some((person) => person.id !== state.me?.id && state.others[person.id]?.book === bookId);
  return hasCompany || readerOf(state) !== state.me.id;
}

/** Says whose turn it is to read aloud, and offers the one thing you can do about it. */
export function TurnBar() {
  const isShown = useApp(showsTurns);
  const reader = useApp(readerOf);
  const others = useApp((state) => state.others);
  const me = useApp((state) => state.me);
  const following = useApp((state) => state.following);
  const page = useApp((state) => state.page);
  const handUp = useApp((state) => state.handUp);
  const ink = useApp((state) => state.ink);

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
  if (reader === me.id) {
    return (
      <div className="turn-bar mine" style={{ background: inkOf(ink) }}>
        <Avatar id={me.id} size={32} />
        <span className="turn-text">Your turn to read</span>
        <button className="on-color" onClick={() => set({ sheet: 'people' })}>
          Pass the turn
        </button>
      </div>
    );
  }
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
      <Avatar id={reader} size={32} />
      <span className="turn-text">
        {isAway ? `is reading page ${readerPage + 1}` : 'is reading aloud'}
      </span>
      {isAway ? (
        <button className="solid" onClick={followReader}>
          Go there
        </button>
      ) : mayTakeTurn() ? (
        <button className="soft" onClick={takeTurn}>
          I’ll read
        </button>
      ) : (
        <button className={handUp ? 'soft on' : 'soft'} aria-pressed={handUp} onClick={toggleHand}>
          <Hand size={17} aria-hidden="true" />
          {handUp ? 'You asked' : 'Ask to read'}
        </button>
      )}
    </div>
  );
}
