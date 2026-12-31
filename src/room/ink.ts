export const inkCount = 8;

/** Gives everyone a colour of their own. When two people clash, the later name moves to a free one. */
export function pickInk(
  myId: string,
  myInk: number,
  others: Record<string, { ink: number }>,
): number {
  const hasClash = Object.entries(others).some(([id, other]) => other.ink === myInk && id < myId);
  if (!hasClash) return myInk;
  const taken = new Set(Object.values(others).map((other) => other.ink));
  for (let ink = 0; ink < inkCount; ink += 1) {
    if (!taken.has(ink)) return ink;
  }
  return myInk;
}

export function initialInk(id: string): number {
  let hash = 0;
  for (const letter of id) hash = (hash * 31 + letter.charCodeAt(0)) % 9973;
  return hash % inkCount;
}
