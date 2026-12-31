import { ArrowLeft, List } from 'lucide-react';
import type { ReactNode } from 'react';
import { leaveBook } from '../room/opening.ts';
import { isOwner } from '../room/permissions.ts';
import { set, type Sheet, useApp } from '../state.ts';
import { Avatar } from '../ui/Profile.tsx';
import { phoneFrame, useMedia } from '../ui/useMedia.ts';
import { VoiceButton } from '../voice/VoiceControls.tsx';

const toggleSheet = (sheet: Sheet) =>
  set((state) => ({ sheet: state.sheet === sheet ? null : sheet, openWord: null, held: null }));

export function TopBar({ children }: { children: ReactNode }) {
  const title = useApp((state) => state.book?.title);
  const people = useApp((state) => state.people);
  const me = useApp((state) => state.me);
  const canClose = useApp(isOwner);
  const others = people.filter((person) => person.id !== me?.id);
  const maxFaces = useMedia(phoneFrame) ? 1 : 3;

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
        onClick={() => toggleSheet('contents')}
      >
        <List size={19} aria-hidden="true" />
      </button>
      <button
        className="icon"
        aria-label="Text size and colours"
        onClick={() => toggleSheet('look')}
      >
        <span className="aa" aria-hidden="true">
          Aa
        </span>
      </button>
      {others.length > 0 && (
        <button
          className="faces faces-button"
          aria-label="People reading"
          onClick={() => toggleSheet('people')}
        >
          {others.slice(0, maxFaces).map((person) => (
            <Avatar key={person.id} id={person.id} size={24} />
          ))}
          {others.length > maxFaces && (
            <span className="faces-more">+{others.length - maxFaces}</span>
          )}
        </button>
      )}
    </header>
  );
}
