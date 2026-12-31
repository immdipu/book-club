import { useEffect, useState } from 'react';

/**
 * The value once it has stayed the same for a moment. People press what they saw, and a finger that is already on its
 * way must not press what somebody else has just put there.
 */
export function useSettled<Value>(value: Value, first?: Value): Value | undefined {
  const [settled, setSettled] = useState(first);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), 700);
    return () => clearTimeout(timer);
  }, [value]);
  return settled;
}
