import { Hand } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { block, closeForEveryone, passTo, readAlone, readTogether, takeTurn, turnTo, unblock } from '../room/together.ts';
import {
  amBlocked,
  canJoin,
  companions,
  isBlocked,
  isHost,
  isMyTurn,
  mayCloseForEveryone,
  mayTakeTurn,
  readerOf,
} from '../room/who.ts';
import { set, useApp } from '../state.ts';
import { Avatar, Name } from '../ui/Profile.tsx';
import { Sheet } from '../ui/Sheet.tsx';

export function PeopleSheet() {
  const people = useApp((state) => state.people);
  const me = useApp((state) => state.me);
  const others = useApp((state) => state.others);
  const hands = useApp((state) => state.hands);
  const together = useApp((state) => state.together);
  const page = useApp((state) => state.page);
  const canShare = useApp((state) => state.book?.pages.kind === 'here');
  const inRoomBook = useApp(useShallow(companions));
  const isRoomReading = useApp((state) => canJoin(state) && companions(state).length > 0);
  const reader = useApp(readerOf);
  const mayTake = useApp(mayTakeTurn);
  const mayPass = useApp((state) => isMyTurn(state) || (state.together && mayTakeTurn(state)));
  const mayClose = useApp(mayCloseForEveryone);
  const mayBlock = useApp(isHost);
  const isStopped = useApp(amBlocked);
  const blocked = useApp(useShallow((state) => state.people.map(({ id }) => id).filter((id) => isBlocked(state, id))));
  // Someone can scribble and leave. As long as their highlights are here, the host can still block them.
  const gone = useApp(
    useShallow((state) => {
      if (!isHost(state)) return [];
      const makers = new Set(state.marks.map((mark) => mark.by).filter((id) => id !== null));
      return [...makers].filter((id) => !state.people.some((person) => person.id === id));
    }),
  );
  const listed = [...people.map((person) => person.id).filter((id) => id !== me?.id), ...gone];
  const closing = (action: () => void) => () => {
    action();
    set({ sheet: null });
  };

  let title = 'In the room';
  if (together && inRoomBook.length > 0) title = mayPass ? 'Who reads next?' : 'Reading together';

  return (
    <Sheet title="People reading">
      <h2 className="sheet-title">{title}</h2>
      <ul className="people">
        {listed.map((id) => {
          const here = others[id];
          const isInBook = inRoomBook.includes(id);
          const isOut = blocked.includes(id);
          const isWaiting = isInBook && here.handUp && id !== reader && !isOut;
          const isElsewhere = isInBook && together && here.page !== page;
          return (
            <li key={id} style={{ order: isWaiting ? hands.indexOf(id) : hands.length }}>
              <Avatar id={id} size={30} />
              <span className="person">
                <Name id={id} width={130} />
                <span>
                  {isOut && 'Blocked, can only read along'}
                  {!isInBook && !isOut && (gone.includes(id) ? 'Left, but highlights are still here' : 'Not in this book')}
                  {isInBook && id === reader && `Reading aloud, page ${here.page + 1}`}
                  {isWaiting && (
                    <b>
                      <Hand size={14} aria-hidden="true" /> Wants to read
                    </b>
                  )}
                  {isInBook && id !== reader && !isWaiting && !isOut && `On page ${here.page + 1}`}
                </span>
              </span>
              {isInBook && mayPass && id !== reader && !isOut && (
                <button className={isWaiting ? 'primary' : 'quiet'} onClick={() => passTo(id)}>
                  Choose
                </button>
              )}
              {isElsewhere && !mayPass && (
                <button className="quiet" onClick={closing(() => turnTo(here.page))}>
                  Go there
                </button>
              )}
              {mayBlock && (
                <button className="plain block" onClick={() => (isOut ? unblock(id) : block(id))}>
                  {isOut ? 'Unblock' : 'Block'}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <div className="people-more">
        {together && mayTake && reader !== me?.id && (
          <button className="plain" onClick={closing(takeTurn)}>
            I’ll read
          </button>
        )}
        {together && canShare && (
          <button className="plain" onClick={closing(readAlone)}>
            Read alone
          </button>
        )}
        {!together && canShare && (isRoomReading || !isStopped) && (
          <button className="quiet" onClick={closing(readTogether)}>
            {isRoomReading ? 'Read with the room' : 'Read together'}
          </button>
        )}
        {mayClose && (
          <button className="plain close-for-everyone" onClick={closing(closeForEveryone)}>
            Close for everyone
          </button>
        )}
      </div>
    </Sheet>
  );
}
