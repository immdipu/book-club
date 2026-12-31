import { memo } from 'react';
import { profileUrl } from '../room/free4talk.ts';
import { useApp } from '../state.ts';

export const inkOf = (ink: number) => `var(--ink-${ink})`;

export function useInk(id: string): number {
  return useApp((state) => (state.me?.id === id ? state.ink : (state.others[id]?.ink ?? 0)));
}

/** Someone's picture, drawn by Free4Talk, with a ring in that person's own colour. */
export const Avatar = memo(function Avatar({ id, size }: { id: string; size: number }) {
  const ink = useInk(id);
  return (
    <span
      className="avatar"
      style={{ width: size, height: size, background: inkOf(ink), color: inkOf(ink) }}
    >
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

const nameColors = { white: '#262b2f', sepia: '#43372a', night: '#dde4e8' };

/** Someone's name, drawn by Free4Talk. */
export const Name = memo(function Name({ id, width }: { id: string; width: number }) {
  const theme = useApp((state) => state.look.theme);
  return (
    <iframe
      className="name"
      src={profileUrl('name', id, {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '14px',
        fontWeight: '500',
        lineHeight: '19px',
        color: nameColors[theme],
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        width: '100vw',
      })}
      style={{ width, maxWidth: '100%', height: 19 }}
      sandbox="allow-scripts allow-same-origin"
      title="Name"
      tabIndex={-1}
      scrolling="no"
    />
  );
});
