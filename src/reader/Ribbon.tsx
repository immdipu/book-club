import { toggleBookmark } from '../reading.ts';
import { useApp } from '../state.ts';

/** The bookmark: a ribbon that hangs from the top corner of the page. */
export function Ribbon({ page }: { page: number }) {
  const isMarked = useApp((state) => state.bookmarks.includes(page));
  const canKeep = useApp((state) => state.book?.pages.kind === 'here');
  if (!canKeep) return null;
  return (
    <button
      className={isMarked ? 'ribbon on' : 'ribbon'}
      aria-label={isMarked ? 'Remove the bookmark' : 'Bookmark this page'}
      aria-pressed={isMarked}
      onPointerDown={(event) => event.stopPropagation()}
      onPointerUp={(event) => event.stopPropagation()}
      onClick={() => toggleBookmark(page)}
    >
      <svg viewBox="0 0 24 40" width="24" height="40" aria-hidden="true">
        <path d="M3 0H21V36L12 28L3 36Z" />
      </svg>
    </button>
  );
}
