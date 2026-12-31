import { useSyncExternalStore } from 'react';

/** Free4Talk usually shows an app in a low strip above the row of people. */
export const lowFrame = '(max-height: 559px)';

/** Low, but wide enough for all tools in one row. */
export const oneRowFrame = `${lowFrame} and (min-width: 760px)`;

/** As wide as a phone. */
export const narrowFrame = '(max-width: 639px)';

export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const media = matchMedia(query);
      media.addEventListener('change', onChange);
      return () => media.removeEventListener('change', onChange);
    },
    () => matchMedia(query).matches,
  );
}
