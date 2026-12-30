import { create } from 'zustand';
import { readSetting, saveSetting, type SavedBook, type SavedWord } from './book/library.ts';
import type { Chapter, Pdf } from './book/pdf.ts';
import type { Person } from './room/free4talk.ts';
import type { Finger, Here, Mark, Table } from './room/messages.ts';
import type { RemotePages } from './room/pageSharing.ts';

export type OpenBook = {
  key: string;
  title: string;
  pageCount: number;
  /** Size of a usual page, in points. */
  width: number;
  height: number;
  chapters: Chapter[];
  free: string | null;
  /** The PDF itself when this device has it, otherwise the pages someone else sends. */
  pages: { kind: 'here'; pdf: Pdf } | { kind: 'sent'; remote: RemotePages };
};

export type Theme = 'white' | 'sepia' | 'night';

export type Look = {
  view: 'page' | 'text';
  theme: Theme;
  letters: 'book' | 'clear';
  textSize: number;
  zoom: number;
};

export type Notice = { text: string; person?: string; undo?: () => void; key: number };

export type PasswordQuestion = { title: string; wrong: boolean; answer: (password: string | null) => void };

export type SwapQuestion = {
  title: string;
  current: string;
  canShare: boolean;
  canReadAlone: boolean;
  answer: (choice: 'share' | 'alone' | null) => void;
};

/** Words on one page. */
export type Place = { page: number; from: number; to: number };

export type Sheet = 'contents' | 'look' | 'people' | null;

export type State = {
  // The room
  me: Person | null;
  people: Person[];
  minimized: boolean;
  roomReady: boolean;
  others: Record<string, Here>;
  table: Table | null;
  /** The book on the table that I chose to walk away from, so I am not pulled back in. */
  leftBook: string | null;

  // My reading
  book: OpenBook | null;
  opening: string | null;
  together: boolean;
  /** I joined a book others were reading. My own saved place stays when it is further on. */
  isGuest: boolean;
  page: number;
  following: boolean;
  handUp: boolean;
  ink: number;
  marks: Mark[];
  bookmarks: number[];
  words: SavedWord[];
  fingers: Record<string, Finger>;

  // The screen
  look: Look;
  barsShown: boolean;
  sheet: Sheet;
  /** The words I am holding with my highlighter right now. */
  held: (Place & { done: boolean }) | null;
  /** Words I jumped to from a list, ringed for a moment. */
  found: Place | null;
  /** The word whose meaning is open. */
  asked: { page: number; word: number } | null;
  notice: Notice | null;
  passwordQuestion: PasswordQuestion | null;
  swapQuestion: SwapQuestion | null;
  /** What to do if the person agrees to close the book for everyone. */
  stopQuestion: (() => void) | null;
  library: SavedBook[];
  canKeepBooks: boolean;
};

const usualLook: Look = { view: 'page', theme: 'white', letters: 'book', textSize: 21, zoom: 1 };

export function readLook(): Look {
  try {
    return { ...usualLook, ...JSON.parse(readSetting('look') ?? '{}'), zoom: 1 };
  } catch {
    return usualLook;
  }
}

export const useApp = create<State>()(() => ({
  me: null,
  people: [],
  minimized: false,
  roomReady: false,
  others: {},
  table: null,
  leftBook: null,
  book: null,
  opening: null,
  together: false,
  isGuest: false,
  page: 0,
  following: true,
  handUp: false,
  ink: 0,
  marks: [],
  bookmarks: [],
  words: [],
  fingers: {},
  look: readLook(),
  barsShown: true,
  sheet: null,
  held: null,
  found: null,
  asked: null,
  notice: null,
  passwordQuestion: null,
  swapQuestion: null,
  stopQuestion: null,
  library: [],
  canKeepBooks: true,
}));

export const get = useApp.getState;
export const set = useApp.setState;

export function changeLook(change: Partial<Look>) {
  const look = { ...get().look, ...change };
  set({ look });
  saveSetting('look', JSON.stringify(look));
}

let noticeNumber = 0;
let noticeTimer: ReturnType<typeof setTimeout>;

export const noticeTime = 4500;

/** A short message. It can be about a person in the room, and it can offer to undo what just happened. */
export function showNotice(text: string, person?: string, undo?: () => void) {
  noticeNumber += 1;
  set({ notice: { text, person, undo, key: noticeNumber } });
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => set({ notice: null }), noticeTime);
}
