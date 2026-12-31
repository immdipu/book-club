import { ArrowLeft, List } from 'lucide-react';
import type { ReactNode } from 'react';
import { leaveBook } from '../room/opening.ts';
import { isOwner } from '../room/permissions.ts';
import { set, type Sheet, useApp } from '../state.ts';
import { Avatar } from '../ui/Profile.tsx';
import { narrowFrame, useMedia } from '../ui/useMedia.ts';
import { VoiceButton } from '../voice/VoiceControls.tsx';

const toggleSheet = (sheet: Sheet) =>
  set((state) => ({ sheet: state.sheet === sheet ? null : sheet, openWord: null, held: null }));

export function TopBar({ children }: { children: ReactNode }) {
  const title = useApp((state) => state.book?.title);
  const people = useApp((state) => state.people);
  const canClose = useApp(isOwner);
  const openSheet = useApp((state) => state.sheet);
  const maxFaces = useMedia(narrowFrame) ? 5 : 7;
  // The number of the others takes the place of the last face.
  const faces = people.length > maxFaces ? people.slice(0, maxFaces - 1) : people;

  return (
    <header className="top-bar">
      {canClose && (
        <button className="icon" aria-label="Back to the books" onClick={leaveBook}>
          <ArrowLeft size={19} aria-hidden="true" />
        </button>
      )}
      <h1 dir="auto">{title}</h1>
      {children}
      <VoiceButton />
      <button
        className="icon"
        aria-label="Contents and search"
        aria-expanded={openSheet === 'contents'}
        onClick={() => toggleSheet('contents')}
      >
        <List size={19} aria-hidden="true" />
      </button>
      <button
        className="icon"
        aria-label="Text size and colours"
        aria-expanded={openSheet === 'look' || openSheet === 'voices'}
        onClick={() => toggleSheet('look')}
      >
        <span className="aa" aria-hidden="true">
          Aa
        </span>
      </button>
      {people.length > 1 && (
        <button
          className="faces faces-button"
          aria-label="People reading"
          aria-expanded={openSheet === 'people'}
          onClick={() => toggleSheet('people')}
        >
          {faces.map((person) => (
            <Avatar key={person.id} id={person.id} size={24} />
          ))}
          {people.length > faces.length && (
            <span className="faces-more">+{people.length - faces.length}</span>
          )}
        </button>
      )}
    </header>
  );
}
