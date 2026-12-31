import { setControl } from '../room/control.ts';
import { hasControl, isOwner, otherReaders, ownerOf } from '../room/permissions.ts';
import { turnTo } from '../room/roomPage.ts';
import { set, useApp } from '../state.ts';
import { Avatar, Name } from '../ui/Profile.tsx';
import { Sheet } from '../ui/Sheet.tsx';
import { useSettled } from '../ui/useSettled.ts';
import { AskButton } from './ControlBar.tsx';

export function PeopleSheet() {
  const people = useApp((state) => state.people);
  const amOwner = useApp(isOwner);
  const controlCount = useApp(
    (state) => state.people.filter(({ id }) => hasControl(state, id)).length,
  );
  // On a phone the list grows upwards, so every row moves when someone joins. Taps are off until it rests.
  const isMoving = useSettled(people.length, people.length) !== people.length;

  return (
    <Sheet title="People reading">
      <h2 className="sheet-title">
        {people.length === 1 ? '1 person' : `${people.length} people`} here, {controlCount} with
        control
      </h2>
      {amOwner && (
        <p className="people-note">
          People with control turn the pages, highlight and play the voice for everyone.
        </p>
      )}
      <ul className={isMoving ? 'people moving' : 'people'}>
        {people.map(({ id }) => (
          <PersonRow key={id} id={id} canChoose={amOwner} />
        ))}
      </ul>
    </Sheet>
  );
}

function PersonRow({ id, canChoose }: { id: string; canChoose: boolean }) {
  const isMe = useApp((state) => state.me?.id === id);
  const theirPage = useApp((state) => state.others[id]?.page);
  const isInBook = useApp((state) => otherReaders(state).includes(id));
  const isInControl = useApp((state) => hasControl(state, id));
  const isTheOwner = useApp((state) => ownerOf(state) === id);
  // Someone with control would take everyone along.
  const canGoThere = useApp((state) => !hasControl(state) && state.page !== theirPage) && isInBook;

  let status = isInBook ? `On page ${theirPage + 1}` : 'Not in the book yet';
  if (isInControl && !canChoose) status = isTheOwner ? 'Shares this book' : 'Has control';
  if (isMe) status = isInControl ? 'You have control' : 'You can view';

  return (
    <li>
      <Avatar id={id} size={30} />
      <span className="person">
        <Name id={id} width={130} />
        <span>{status}</span>
      </span>
      {canChoose && !isMe && (
        <div className="choice" role="group" aria-label="What this person can do">
          <button aria-pressed={!isInControl} onClick={() => setControl(id, false)}>
            View
          </button>
          <button aria-pressed={isInControl} onClick={() => setControl(id, true)}>
            Control
          </button>
        </div>
      )}
      {isMe && !isInControl && <AskButton />}
      {canGoThere && (
        <button
          className="quiet"
          onClick={() => {
            turnTo(theirPage);
            set({ sheet: null });
          }}
        >
          Go there
        </button>
      )}
    </li>
  );
}
