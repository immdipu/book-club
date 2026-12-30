import { useSyncExternalStore } from 'react';

/** Free4Talk's usual place for an app is low: a strip above the row of people. */
export const lowFrame = '(max-height: 559px)';
/** Low, but wide enough for all tools in one row. */
export const oneRowFrame = `${lowFrame} and (min-width: 760px)`;

export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (changed) => {
      const media = matchMedia(query);
      media.addEventListener('change', changed);
      return () => media.removeEventListener('change', changed);
    },
    () => matchMedia(query).matches,
  );
}
