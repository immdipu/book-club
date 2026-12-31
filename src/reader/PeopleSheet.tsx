import { Hand } from 'lucide-react';
import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { block, unblock } from '../room/blocking.ts';
import { closeForEveryone, readAlone, readTogether } from '../room/leaving.ts';
import {
  canCloseForEveryone,
  canJoin,
  canTakeTurn,
  isBlocked,
  isHost,
  isMyTurn,
  isSelfBlocked,
  otherReaders,
  readerOf,
} from '../room/permissions.ts';
import { passTo, takeTurn, turnTo } from '../room/turns.ts';
import { get, set, useApp } from '../state.ts';
import { Avatar, Name } from '../ui/Profile.tsx';
import { Sheet } from '../ui/Sheet.tsx';
import { useSettled } from '../ui/useSettled.ts';

const andClose = (action: () => void) => () => {
  action();
  set({ sheet: null });
};

export function PeopleSheet() {
  const people = useApp((state) => state.people);
  const me = useApp((state) => state.me);
  // Whoever asked to read comes first. The order stays while the list is open, so no row moves away under a finger.
  const [hands] = useState(() => get().hands);
  const together = useApp((state) => state.together);
  const canShare = useApp((state) => state.book?.pages.kind === 'here');
  const hasCompanions = useApp((state) => otherReaders(state).length > 0);
  const isRoomReading = useApp((state) => canJoin(state) && otherReaders(state).length > 0);
  const reader = useApp(readerOf);
  const canTake = useApp(canTakeTurn);
  const canPass = useApp((state) => isMyTurn(state) || (state.together && canTakeTurn(state)));
  const canClose = useApp(canCloseForEveryone);
  const isStopped = useApp(isSelfBlocked);
  // Someone can highlight things or open a book and then leave. The host can still block them before they come back.
  const gone = useApp(
    useShallow((state) => {
      if (!isHost(state)) return [];
      const makers = new Set(state.marks.map((mark) => mark.by));
      if (state.table?.book && state.me?.role === 'OWNER') makers.add(state.table.holder);
      return [...makers].filter(
        (id): id is string => id !== null && !state.people.some((person) => person.id === id),
      );
    }),
  );
  const listed = [...people.map((person) => person.id).filter((id) => id !== me?.id), ...gone];
  // On a phone the list grows upwards, so every row moves when someone joins. Taps are off until it rests.
  const isMoving = useSettled(listed.length, listed.length) !== listed.length;

  let title = 'In the room';
  if (together && hasCompanions) title = canPass ? 'Who reads next?' : 'Reading together';

  return (
    <Sheet title="People reading">
      <h2 className="sheet-title">{title}</h2>
      <ul className={isMoving ? 'people moving' : 'people'}>
        {listed.map((id) => (
          <PersonRow
            key={id}
            id={id}
            order={hands.includes(id) ? hands.indexOf(id) : hands.length}
            hasLeft={gone.includes(id)}
            canPass={canPass}
          />
        ))}
      </ul>
      <div className="people-more">
        {together && canTake && reader !== me?.id && (
          <button className="plain" onClick={andClose(takeTurn)}>
            I’ll read
          </button>
        )}
        {together && canShare && (
          <button className="plain" onClick={andClose(readAlone)}>
            Read alone
          </button>
        )}
        {!together && canShare && (isRoomReading || !isStopped) && (
          <button className="quiet" onClick={andClose(readTogether)}>
            {isRoomReading ? 'Read with the room' : 'Read together'}
          </button>
        )}
        {canClose && (
          <button className="plain close-for-everyone" onClick={andClose(closeForEveryone)}>
            Close for everyone
          </button>
        )}
      </div>
    </Sheet>
  );
}

type PersonRowProps = { id: string; order: number; hasLeft: boolean; canPass: boolean };

function PersonRow({ id, order, hasLeft, canPass }: PersonRowProps) {
  const presence = useApp((state) => state.others[id]);
  const page = useApp((state) => state.page);
  const together = useApp((state) => state.together);
  const isInBook = useApp((state) => otherReaders(state).includes(id));
  const isReader = useApp((state) => readerOf(state) === id);
  const isOut = useApp((state) => !hasLeft && isBlocked(state, id));
  const hasOpenedBook = useApp((state) => Boolean(state.table?.book) && state.table?.holder === id);
  const canBlock = useApp(isHost);
  const isWaiting = isInBook && presence.handUp && !isReader && !isOut;
  const isElsewhere = isInBook && together && presence.page !== page;

  let absence = 'Not in this book';
  if (hasLeft) {
    absence = hasOpenedBook ? 'Left, but opened this book' : 'Left, but highlights are still here';
  }

  return (
    <li style={{ order }}>
      <Avatar id={id} size={30} />
      <span className="person">
        <Name id={id} width={130} />
        <span>
          {isOut && 'Blocked, can only read along'}
          {!isInBook && !isOut && absence}
          {isInBook && isReader && `Reading aloud, page ${presence.page + 1}`}
          {isWaiting && (
            <b>
              <Hand size={14} aria-hidden="true" /> Wants to read
            </b>
          )}
          {isInBook && !isReader && !isWaiting && !isOut && `On page ${presence.page + 1}`}
        </span>
      </span>
      {isInBook && canPass && !isReader && !isOut && (
        <button className={isWaiting ? 'primary' : 'quiet'} onClick={() => passTo(id)}>
          Choose
        </button>
      )}
      {isElsewhere && !canPass && (
        <button className="quiet" onClick={andClose(() => turnTo(presence.page))}>
          Go there
        </button>
      )}
      {canBlock && (
        // The key makes these two buttons, so the second tap of a double tap does not undo the first.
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
}
