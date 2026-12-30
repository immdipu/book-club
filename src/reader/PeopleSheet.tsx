import { Hand } from 'lucide-react';
import { currentReader } from '../room/messages.ts';
import { mayTakeTurn, passTo, readAlone, readTogether, takeTurn, turnTo } from '../room/together.ts';
import { set, useApp } from '../state.ts';
import { Avatar, Name } from '../ui/Profile.tsx';
import { Sheet } from '../ui/Sheet.tsx';

export function PeopleSheet() {
  const people = useApp((state) => state.people);
  const me = useApp((state) => state.me);
  const others = useApp((state) => state.others);
  const table = useApp((state) => state.table);
  const together = useApp((state) => state.together);
  const canShare = useApp((state) => state.book?.pages.kind === 'here');
  const reader = currentReader(
    table,
    people.map((person) => person.id),
  );
  const mayPass = together && (reader === me?.id || mayTakeTurn());
  const listed = people.filter((person) => person.id !== me?.id);

  return (
    <Sheet title="People reading">
      <h2 className="sheet-title">{mayPass ? 'Who reads next?' : 'Reading together'}</h2>
      <ul className="people">
        {listed.map(({ id }) => {
          const here = others[id];
          const isInBook = together && here !== undefined && here.book !== null && here.book === table?.book?.id;
          return (
            <li key={id} style={{ order: here?.handUp ? 0 : 1 }}>
              <Avatar id={id} size={40} />
              <span className="person">
                <Name id={id} width={130} />
                <span>
                  {!isInBook && 'Not in this book'}
                  {isInBook && id === reader && `Reading aloud, page ${here.page + 1}`}
                  {isInBook && id !== reader && here.handUp && (
                    <b>
                      <Hand size={14} aria-hidden="true" /> Wants to read
                    </b>
                  )}
                  {isInBook && id !== reader && !here.handUp && `On page ${here.page + 1}`}
                </span>
              </span>
              {isInBook && mayPass && id !== reader && (
                <button className="solid" onClick={() => passTo(id)}>
                  Pass the turn
                </button>
              )}
              {isInBook && !mayPass && (
                <button
                  className="soft"
                  onClick={() => {
                    turnTo(here.page);
                    set({ sheet: null });
                  }}
                >
                  Go there
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <div className="people-more">
        {together && mayTakeTurn() && reader !== me?.id && (
          <button
            className="plain"
            onClick={() => {
              takeTurn();
              set({ sheet: null });
            }}
          >
            I’ll read
          </button>
        )}
        {together && canShare && (
          <button
            className="plain"
            onClick={() => {
              readAlone();
              set({ sheet: null });
            }}
          >
            Read alone
          </button>
        )}
        {!together && canShare && !table?.book && (
          <button
            className="plain"
            onClick={() => {
              readTogether();
              set({ sheet: null });
            }}
          >
            Read together
          </button>
        )}
      </div>
    </Sheet>
  );
}
