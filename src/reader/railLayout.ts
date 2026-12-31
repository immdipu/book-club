export type Pin = { id: string; at: number };

/** Moves sorted places so that neighbours are at least `space` apart, between `start` and `end`. */
function spread(places: number[], space: number, start: number, end: number): number[] {
  const result = [...places];
  for (let index = 0; index < result.length; index += 1) {
    const earliest = index === 0 ? start : result[index - 1] + space;
    result[index] = Math.max(result[index], earliest);
  }
  for (let index = result.length - 1; index >= 0; index -= 1) {
    const latest = index === result.length - 1 ? end : result[index + 1] - space;
    result[index] = Math.min(result[index], latest);
  }
  return result;
}

/**
 * Places the faces along the rail, so that they don't cover each other or the handle. Faces behind the handle stay
 * behind it, faces ahead stay ahead.
 * A group of faces reaches `reach` further to the right than its place. The page number is close to the end of the
 * rail, so a group there starts earlier.
 */
export function spreadPins(
  pins: Pin[],
  width: number,
  size: number,
  reach: number,
  handle: number,
): Record<string, number> {
  // On a full rail they are closer together, or the first ones would cover the button before the rail.
  const space = Math.min(size + reach, (width - reach) / pins.length);
  const firstAhead = handle + size;
  const lastAhead = width + 4 - reach;
  const sorted = [...pins].sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
  const behind = sorted.filter((pin) => pin.at * width < handle - 0.5);
  const ahead = sorted.filter((pin) => pin.at * width >= handle - 0.5);
  // With no room left on one side, faces move over to the other side.
  while (behind.length > 0 && behind.length * space > handle + space / 2) {
    ahead.unshift(behind.pop()!);
  }
  while (ahead.length > 0 && firstAhead + (ahead.length - 1) * space > lastAhead) {
    behind.push(ahead.shift()!);
  }

  const inPixels = (group: Pin[]) => group.map((pin) => pin.at * width);
  const behindPlaces = spread(inPixels(behind), space, -space / 2, handle - space);
  const aheadPlaces = spread(inPixels(ahead), space, firstAhead, lastAhead);
  return Object.fromEntries([
    ...behind.map((pin, index) => [pin.id, behindPlaces[index]]),
    ...ahead.map((pin, index) => [pin.id, aheadPlaces[index]]),
  ]);
}
