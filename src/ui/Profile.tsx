import { memo } from 'react';
import { profileUrl } from '../room/free4talk.ts';
import { useApp } from '../state.ts';

export const inkOf = (ink: number) => `var(--ink-${ink})`;

export function useInk(id: string): number {
  return useApp((state) => (state.me?.id === id ? state.ink : (state.others[id]?.ink ?? 0)));
}

/** Someone's picture, drawn by Free4Talk, with a ring in that person's highlighter colour. */
export const Avatar = memo(function Avatar({ id, size }: { id: string; size: number }) {
  const ink = useInk(id);
  return (
    <span className="avatar" style={{ width: size, height: size, background: inkOf(ink), color: inkOf(ink) }}>
      <iframe
        src={profileUrl('avatar', id, { width: `${size}px`, height: `${size}px` })}
        sandbox="allow-scripts allow-same-origin"
        title=""
        tabIndex={-1}
        scrolling="no"
        aria-hidden="true"
      />
    </span>
  );
});

const nameColors = { white: '#14202b', sepia: '#3b2f20', night: '#e3eaef' };

/** Someone's name, drawn by Free4Talk. `isOnInk` is for a name on a highlighter colour, which is always light. */
export const Name = memo(function Name({ id, width, isOnInk = false }: { id: string; width: number; isOnInk?: boolean }) {
  const theme = useApp((state) => (isOnInk ? 'white' : state.look.theme));
  return (
    <iframe
      className="name"
      src={profileUrl('name', id, {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '16px',
        fontWeight: '600',
        lineHeight: '22px',
        color: nameColors[theme],
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        width: '100vw',
      })}
      style={{ width, maxWidth: '100%', height: 22 }}
      sandbox="allow-scripts allow-same-origin"
      title="Name"
      tabIndex={-1}
      scrolling="no"
    />
  );
});
