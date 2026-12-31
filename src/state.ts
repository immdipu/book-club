import { create } from 'zustand';
import type { SavedBook, SavedWord } from './book/storage.ts';
import type { Chapter, Pdf } from './pdf/pdf.ts';
import type { Person } from './room/free4talk.ts';
import type {
  Finger,
  Presence,
  Mark,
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
  /** Of the voice that reads aloud. 1 is the usual one. */
  speed: number;
  /** Simple is the voice that every device has. */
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

/** Words on one page. */
export type Place = { page: number; from: number; to: number };

export type Sheet = 'contents' | 'look' | 'people' | null;

export type State = {
  // The room
  me: Person | null;
  /** This visit to this room. It stays when Free4Talk starts the app again. */
  visit: string;
  /** Everyone in the room, me too. */
  people: Person[];
  minimized: boolean;
  others: Record<string, Presence>;
  /** Who asked to read, whoever asked first in front. */
  hands: string[];
  table: Table | null;
  /** The book on the table that I chose to walk away from, so I am not pulled back in. */
  leftBook: string | null;

  // My reading
  book: OpenBook | null;
  opening: string | null;
  together: boolean;
  /** My saved place when I joined a book others were reading. It stays while they are on an earlier page. */
  ownPlace: number;
  page: number;
  following: boolean;
  /** The room's book in which I asked to read. */
  handUp: string | null;
  /** The key of my book that I asked to open for everyone. */
  offer: string | null;
  ink: number;
  marks: Mark[];
  bookmarks: number[];
  words: SavedWord[];
  fingers: Record<string, Finger>;

  // Listening together
  /** The sentence that is read aloud right now. */
  voice: Voice | null;
  /** This device sets the pace. */
  leadsVoice: boolean;
  isMuted: boolean;
  /** Before the first tap the browser lets no app make a sound. */
  hasTapped: boolean;
  /** The voice that sounds human has to be loaded once. Afterwards it is kept on this device. */
  humanVoice: 'no' | 'kept' | 'loading' | 'ready';
  /** How much of it has arrived, from 0 to 100. */
  humanVoiceProgress: number;
  /** Whoever wants to listen is asked first whether to load it. */
  asksForHumanVoice: boolean;

  // The word quiz
  quiz: Quiz | null;
  /** This device asks the questions and counts. */
  leadsQuiz: boolean;
  /** What people chose in the question on the screen. Null means that they don't play. */
  answered: Record<string, number | null>;
  /** The questions of this quiz that I did not get right. */
  missed: Question[];
  /** The quiz I have put away. */
  closedQuiz: string | null;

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

const usualLook: Look = {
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
    return { ...usualLook, ...JSON.parse(readSetting('look') ?? '{}'), zoom: 1 };
  } catch {
    return usualLook;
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
  leadsVoice: false,
  isMuted: false,
  hasTapped: false,
  humanVoice: 'no',
  humanVoiceProgress: 0,
  asksForHumanVoice: false,
  quiz: null,
  leadsQuiz: false,
  answered: {},
  missed: [],
  closedQuiz: null,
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

const noticeTime = 4500;
export const undoTime = 10_000;

/** A short message. It can be about a person in the room, and it can offer to undo what just happened. */
export function showNotice(text: string, person?: string, undo?: () => void) {
  noticeNumber += 1;
  set({ notice: { text, person, undo, key: noticeNumber } });
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => set({ notice: null }), undo ? undoTime : noticeTime);
}
