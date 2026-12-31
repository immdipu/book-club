// The connection to Free4Talk, as described in their Integration Guide: the app sends READY once, then
// Free4Talk sends ME, PARTICIPANT_LIST, DISPLAY_MODE and READY.

export type Person = { id: string; role: 'OWNER' | 'GUEST' };

type RoomEvents = {
  onMe: (me: Person) => void;
  onPeople: (people: Person[]) => void;
  onMinimized: (minimized: boolean) => void;
  onReady: () => void;
  onMessage: (from: string, data: unknown) => void;
};

const free4TalkOrigin = 'https://www.free4talk.com';

// The published app only talks to Free4Talk. A local copy (plain http) also accepts the test room.
const isPublished = location.protocol === 'https:';

let parentOrigin = isPublished ? free4TalkOrigin : '*';

export const isInsideRoom = window.parent !== window;

export function connectToRoom(events: RoomEvents) {
  if (!isInsideRoom) return;
  window.addEventListener('message', (event) => {
    if (event.source !== window.parent) return;
    if (isPublished && event.origin !== free4TalkOrigin) return;
    const message = event.data;
    if (!message || typeof message !== 'object') return;
    if (!isPublished) parentOrigin = event.origin;

    switch (message.cmd) {
      case 'ME':
        if (isPerson(message.data)) events.onMe(message.data);
        break;
      case 'PARTICIPANT_LIST':
        if (Array.isArray(message.data)) events.onPeople(message.data.filter(isPerson));
        break;
      case 'DISPLAY_MODE':
        events.onMinimized(message.data === 'MINIMIZED');
        break;
      case 'READY':
        events.onReady();
        break;
      case 'MESSAGE':
        if (typeof message.from === 'string') events.onMessage(message.from, message.data);
        break;
    }
  });
  window.parent.postMessage({ cmd: 'READY' }, parentOrigin);
}

function isPerson(value: unknown): value is Person {
  if (!value || typeof value !== 'object') return false;
  const { id, role } = value as Record<string, unknown>;
  return typeof id === 'string' && id.length > 0 && (role === 'OWNER' || role === 'GUEST');
}

export function sendToRoom(to: string[], data: unknown, protocol: 'TCP' | 'UDP' = 'TCP') {
  if (to.length === 0 || !isInsideRoom) return;
  window.parent.postMessage({ cmd: 'MESSAGE', protocol, to: to.join('|'), data }, parentOrigin);
}

/** Free4Talk shows names and pictures in a small frame of its own. The app never gets to see them. */
export function profileUrl(
  type: 'name' | 'avatar',
  id: string,
  style: Record<string, string>,
): string {
  const origin = parentOrigin === '*' ? free4TalkOrigin : parentOrigin;
  const query = new URLSearchParams({ type, id, ...style });
  return `${origin}/external-app-client.html?${query}`;
}
