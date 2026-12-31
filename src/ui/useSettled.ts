import { useEffect, useState } from 'react';

/**
 * The value once it has not changed for 0.7 seconds. Other people can change a button just before it is pressed,
 * and that press was not meant for the new one.
 */
export function useSettled<T>(value: T, initial?: T): T | undefined {
  const [settled, setSettled] = useState(initial);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), 700);
    return () => clearTimeout(timer);
  }, [value]);
  return settled;
}
