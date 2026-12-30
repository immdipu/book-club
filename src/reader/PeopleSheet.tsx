import { Hand } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { currentReader } from '../room/messages.ts';
import { companions, mayTakeTurn, passTo, readAlone, readTogether, takeTurn, turnTo } from '../room/together.ts';
import { set, useApp } from '../state.ts';
import { Avatar, Name } from '../ui/Profile.tsx';
import { Sheet } from '../ui/Sheet.tsx';

export function PeopleSheet() {
  const people = useApp((state) => state.people);
  const me = useApp((state) => state.me);
  const others = useApp((state) => state.others);
  const table = useApp((state) => state.table);
  const together = useApp((state) => state.together);
  const page = useApp((state) => state.page);
  const canShare = useApp((state) => state.book?.pages.kind === 'here');
  const inRoomBook = useApp(useShallow(companions));
  const reader = currentReader(
    table,
    people.map((person) => person.id),
  );
  const mayPass = together && (reader === me?.id || mayTakeTurn());
  const listed = people.filter((person) => person.id !== me?.id);
  const closing = (action: () => void) => () => {
    action();
    set({ sheet: null });
  };

  return (
    <Sheet title="People reading">
      <h2 className="sheet-title">{mayPass ? 'Who reads next?' : 'Reading together'}</h2>
      <ul className="people">
        {listed.map(({ id }) => {
          const here = others[id];
          const isInBook = inRoomBook.includes(id);
          const isWaiting = isInBook && here.handUp && id !== reader;
          const isElsewhere = isInBook && together && here.page !== page;
          return (
            <li key={id} style={{ order: isWaiting ? 0 : 1 }}>
              <Avatar id={id} size={40} />
              <span className="person">
                <Name id={id} width={130} />
                <span>
                  {!isInBook && 'Not in this book'}
                  {isInBook && id === reader && `Reading aloud, page ${here.page + 1}`}
                  {isWaiting && (
                    <b>
                      <Hand size={14} aria-hidden="true" /> Wants to read
                    </b>
                  )}
                  {isInBook && id !== reader && !isWaiting && `On page ${here.page + 1}`}
                </span>
              </span>
              {isInBook && mayPass && id !== reader && (
                <button className={isWaiting ? 'solid' : 'soft'} onClick={() => passTo(id)}>
                  Choose
                </button>
              )}
              {isElsewhere && !mayPass && (
                <button className="soft" onClick={closing(() => turnTo(here.page))}>
                  Go there
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <div className="people-more">
        {together && mayTakeTurn() && reader !== me?.id && (
          <button className="plain" onClick={closing(takeTurn)}>
            I’ll read
          </button>
        )}
        {together && canShare && (
          <button className="plain" onClick={closing(readAlone)}>
            Read alone
          </button>
        )}
        {!together && canShare && (
          <button className="soft" onClick={closing(readTogether)}>
            {table?.book ? 'Read with the room' : 'Read together'}
          </button>
        )}
      </div>
    </Sheet>
  );
}
