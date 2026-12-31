import { create } from 'zustand';
import type { SavedBook, SavedWord } from './book/storage.ts';
import type { Chapter, Pdf } from './pdf/pdf.ts';
import type { Person } from './room/free4talk.ts';
import type {
  Finger,
  Mark,
  Presence,
  Question,
  Quiz,
  Speaker,
  Table,
  Voice,
} from './room/messages.ts';
import type { RemotePages } from './room/pageSharing.ts';
import { readSetting, saveSetting } from './settings.ts';

export type OpenBook = {
  key: string;
  title: string;
  pageCount: number;
  /** Size of a typical page, in points. */
  width: number;
  height: number;
  chapters: Chapter[];
  free: string | null;
  /** The PDF if it is on this device, otherwise the pages another person sends. */
  pages: { kind: 'here'; pdf: Pdf } | { kind: 'sent'; remote: RemotePages };
};

export type Theme = 'white' | 'sepia' | 'night';

export type Look = {
  view: 'page' | 'text';
  theme: Theme;
  letters: 'book' | 'clear';
  textSize: number;
  zoom: number;
  /** Speed of the reading voice. 1 is normal. */
  speed: number;
  /** 'simple' is the voice built into the browser. */
  voice: Speaker | 'simple';
};

export type Notice = { text: string; person?: string; undo?: () => void; key: number };

export type PasswordQuestion = {
  title: string;
  wrong: boolean;
  answer: (password: string | null) => void;
};

export type SwapQuestion = {
  title: string;
  current: string;
  canShare: boolean;
  canAsk: boolean;
  canReadAlone: boolean;
  answer: (choice: 'share' | 'ask' | 'alone' | null) => void;
};

/** A range of words on one page. */
export type Place = { page: number; from: number; to: number };

export type Sheet = 'contents' | 'look' | 'people' | null;

export type State = {
  // The room
  me: Person | null;
  /** Id of this visit to the room. It stays the same when Free4Talk reloads the app. */
  visit: string;
  /** Everyone in the room, including `me`. */
  people: Person[];
  minimized: boolean;
  others: Record<string, Presence>;
  /** People who asked to read, in the order they asked. */
  hands: string[];
  table: Table | null;
  /** The room's book that this person left, so the app does not open it again by itself. */
  leftBook: string | null;

  // The open book
  book: OpenBook | null;
  opening: string | null;
  together: boolean;
  /** The page saved before joining the others. Kept while they read an earlier page. */
  ownPlace: number;
  page: number;
  following: boolean;
  /** Id of the room's book in which this person asked to read. */
  handUp: string | null;
  /** Key of the book this person asked to open for everyone. */
  offer: string | null;
  ink: number;
  marks: Mark[];
  bookmarks: number[];
  words: SavedWord[];
  fingers: Record<string, Finger>;

  // Listening together
  /** The sentence being read aloud. */
  voice: Voice | null;
  /** True on the device that moves everyone to the next sentence. */
  isLeadingVoice: boolean;
  isMuted: boolean;
  /** Browsers block sound until the first tap. */
  hasTapped: boolean;
  /** The human-sounding voice is downloaded once and then kept on this device. */
  humanVoice: 'no' | 'kept' | 'loading' | 'ready';
  /** Download progress, 0 to 100. */
  humanVoiceProgress: number;
  /** True while the question about downloading the voice is open. */
  isAskingForHumanVoice: boolean;

  // The word quiz
  quiz: Quiz | null;
  /** True on the device that asks the questions and keeps the score. */
  isLeadingQuiz: boolean;
  /** Each person's choice in the current question. Null means they are not playing. */
  answered: Record<string, number | null>;
  /** Questions of this quiz that this person did not get right. */
  missed: Question[];
  /** Id of the quiz this person closed. */
  closedQuizId: string | null;

  // The screen
  look: Look;
  areBarsShown: boolean;
  sheet: Sheet;
  /** The words selected with the highlighter. `done` is false while the finger is still down. */
  held: (Place & { done: boolean }) | null;
  /** Words opened from a list, outlined for a moment. */
  found: Place | null;
  /** The word whose meaning is open. */
  openWord: { page: number; word: number } | null;
  notice: Notice | null;
  passwordQuestion: PasswordQuestion | null;
  swapQuestion: SwapQuestion | null;
  /** Runs if the person agrees to close the book for everyone. */
  stopQuestion: (() => void) | null;
  library: SavedBook[];
  canKeepBooks: boolean;
};

const defaultLook: Look = {
  view: 'page',
  theme: 'white',
  letters: 'book',
  textSize: 21,
  zoom: 1,
  speed: 1,
  voice: 'woman',
};

export function readLook(): Look {
  try {
    // The zoom is saved with each book.
    return { ...defaultLook, ...JSON.parse(readSetting('look') ?? '{}'), zoom: 1 };
  } catch {
    return defaultLook;
  }
}

export const useApp = create<State>()(() => ({
  me: null,
  visit: '',
  people: [],
  minimized: false,
  others: {},
  hands: [],
  table: null,
  leftBook: null,
  book: null,
  opening: null,
  together: false,
  ownPlace: 0,
  page: 0,
  following: true,
  handUp: null,
  offer: null,
  ink: 0,
  marks: [],
  bookmarks: [],
  words: [],
  fingers: {},
  voice: null,
  isLeadingVoice: false,
  isMuted: false,
  hasTapped: false,
  humanVoice: 'no',
  humanVoiceProgress: 0,
  isAskingForHumanVoice: false,
  quiz: null,
  isLeadingQuiz: false,
  answered: {},
  missed: [],
  closedQuizId: null,
  look: readLook(),
  areBarsShown: true,
  sheet: null,
  held: null,
  found: null,
  openWord: null,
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

const noticeTime = 4500;
export const undoTime = 10_000;

let noticeKey = 0;
let noticeTimer: ReturnType<typeof setTimeout>;

export function showNotice(text: string, person?: string, undo?: () => void) {
  noticeKey += 1;
  set({ notice: { text, person, undo, key: noticeKey } });
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => set({ notice: null }), undo ? undoTime : noticeTime);
}
