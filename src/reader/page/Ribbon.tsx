import { toggleBookmark } from '../../book/currentBook.ts';
import { useApp } from '../../state.ts';

/** The bookmark button in the corner of a page. */
export function Ribbon({ page }: { page: number }) {
  const isMarked = useApp((state) => state.bookmarks.includes(page));
  const hasPdf = useApp((state) => state.book?.pages.kind === 'here');
  if (!hasPdf) return null;
  return (
    <button
      className={isMarked ? 'ribbon on' : 'ribbon'}
      aria-label={isMarked ? 'Remove the bookmark' : 'Bookmark this page'}
      aria-pressed={isMarked}
      onClick={() => toggleBookmark(page)}
    >
      <svg viewBox="0 0 24 40" width="24" height="40" aria-hidden="true">
        <path d="M3 0H21V36L12 28L3 36Z" />
      </svg>
    </button>
  );
}
