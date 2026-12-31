import { Hand } from 'lucide-react';
import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { block, unblock } from '../room/blocking.ts';
import { closeForEveryone, readAlone, readTogether } from '../room/leaving.ts';
import {
  isSelfBlocked,
  canJoin,
  companions,
  isBlocked,
  isHost,
  isMyTurn,
  canCloseForEveryone,
  canTakeTurn,
  readerOf,
} from '../room/permissions.ts';
import { passTo, takeTurn, turnTo } from '../room/turns.ts';
import { get, set, useApp } from '../state.ts';
import { Avatar, Name } from '../ui/Profile.tsx';
import { Sheet } from '../ui/Sheet.tsx';
import { useSettled } from '../ui/useSettled.ts';

export function PeopleSheet() {
  const people = useApp((state) => state.people);
  const me = useApp((state) => state.me);
  const others = useApp((state) => state.others);
  // Whoever asked to read stands first. That order stays while the list is open, so no row moves away from a finger.
  const [hands] = useState(() => get().hands);
  const together = useApp((state) => state.together);
  const page = useApp((state) => state.page);
  const canShare = useApp((state) => state.book?.pages.kind === 'here');
  const inRoomBook = useApp(useShallow(companions));
  const isRoomReading = useApp((state) => canJoin(state) && companions(state).length > 0);
  const reader = useApp(readerOf);
  const mayTake = useApp(canTakeTurn);
  const mayPass = useApp((state) => isMyTurn(state) || (state.together && canTakeTurn(state)));
  const mayClose = useApp(canCloseForEveryone);
  const mayBlock = useApp(isHost);
  const isStopped = useApp(isSelfBlocked);
  const blocked = useApp(
    useShallow((state) => state.people.map(({ id }) => id).filter((id) => isBlocked(state, id))),
  );
  const opener = useApp((state) => (state.table?.book ? state.table.holder : null));
  // Someone can scribble or open a book, and leave. The host can still block them, before they come back.
  const gone = useApp(
    useShallow((state) => {
      if (!isHost(state)) return [];
      const makers = new Set(state.marks.map((mark) => mark.by));
      if (state.table?.book && state.me?.role === 'OWNER') makers.add(state.table.holder);
      return [...makers].filter(
        (id) => id !== null && !state.people.some((person) => person.id === id),
      ) as string[];
    }),
  );
  const listed = [...people.map((person) => person.id).filter((id) => id !== me?.id), ...gone];
  // The list grows upwards on a phone, so for a moment after someone came every row is in another place.
  const isMoving = useSettled(listed.length, listed.length) !== listed.length;
  const whyGone = (id: string) =>
    id === opener ? 'Left, but opened this book' : 'Left, but highlights are still here';
  const closing = (action: () => void) => () => {
    action();
    set({ sheet: null });
  };

  let title = 'In the room';
  if (together && inRoomBook.length > 0) title = mayPass ? 'Who reads next?' : 'Reading together';

  return (
    <Sheet title="People reading">
      <h2 className="sheet-title">{title}</h2>
      <ul className={isMoving ? 'people moving' : 'people'}>
        {listed.map((id) => {
          const here = others[id];
          const isInBook = inRoomBook.includes(id);
          const isOut = blocked.includes(id);
          const isWaiting = isInBook && here.handUp && id !== reader && !isOut;
          const isElsewhere = isInBook && together && here.page !== page;
          return (
            <li key={id} style={{ order: hands.includes(id) ? hands.indexOf(id) : hands.length }}>
              <Avatar id={id} size={30} />
              <span className="person">
                <Name id={id} width={130} />
                <span>
                  {isOut && 'Blocked, can only read along'}
                  {!isInBook && !isOut && (gone.includes(id) ? whyGone(id) : 'Not in this book')}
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
                // Two buttons, so the second tap of a double tap does not take the first one back.
                <button
                  key={isOut ? 'unblock' : 'block'}
                  className="plain block"
                  onClick={() => (isOut ? unblock(id) : block(id))}
                >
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
