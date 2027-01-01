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

/** A range of words on one page. */
export type Place = { page: number; from: number; to: number };

export type Sheet = 'contents' | 'look' | 'voices' | 'people' | null;

export type State = {
  // The room
  me: Person | null;
  /** Id of this visit to the room. It stays the same when Free4Talk reloads the app. */
  visit: string;
  /** Everyone in the room, including `me`. */
  people: Person[];
  minimized: boolean;
  others: Record<string, Presence>;
  table: Table | null;
  /** This person has asked the owner for control. */
  wantsControl: boolean;

  // The open book
  book: OpenBook | null;
  opening: string | null;
  /** How many bytes of this book have been downloaded, or null when nothing is downloading. */
  download: { done: number; total: number } | null;
  /** The page saved before joining the others. Kept while they read an earlier page. */
  ownPlace: number;
  page: number;
  following: boolean;
  ink: number;
  marks: Mark[];
  bookmarks: number[];
  words: SavedWord[];
  fingers: Record<string, Finger>;

  // Listening together
  /** The sentence being read aloud. */
  voice: Voice | null;
  /** Who started the voice, or null if it was this person. */
  voiceBy: string | null;
  /** True on the device that moves everyone to the next sentence. */
  isLeadingVoice: boolean;
  isMuted: boolean;
  /** Browsers block sound until the first tap. */
  hasTapped: boolean;
  /** iPhones and iPads let the voice of the device speak only after it has spoken in a tap. */
  isDeviceVoiceLocked: boolean;
  /** The human-sounding voice is downloaded once and then kept. 'slow' means this device cannot make it in time. */
  humanVoice: 'no' | 'kept' | 'loading' | 'ready' | 'slow';
  /** Download progress, 0 to 100. */
  humanVoiceProgress: number;
  /**
   * The big voice, for strong computers only. 'unfit' means this device cannot run it, and 'stopped' means it was too
   * slow or failed.
   */
  chatterbox: 'unfit' | 'no' | 'kept' | 'loading' | 'ready' | 'stopped';
  /** Download progress, 0 to 100. */
  chatterboxProgress: number;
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
  /** What this person has typed to find a book. It is still there when they come back from one. */
  bookQuery: string;
  /** The letter of the kind of books below the empty search, '' for all, or null while the search is closed. */
  topic: string | null;
  areBarsShown: boolean;
  /** This person has closed the bar where they can ask for control. The list of people has the button too. */
  isControlBarClosed: boolean;
  sheet: Sheet;
  /** The words selected with the highlighter. `done` is false while the finger is still down. */
  held: (Place & { done: boolean }) | null;
  /** Words opened from a list, outlined for a moment. */
  found: Place | null;
  /** The word whose meaning is open. */
  openWord: { page: number; word: number } | null;
  notice: Notice | null;
  passwordQuestion: PasswordQuestion | null;
  library: SavedBook[];
  /** Null until the shelf has been read. */
  canKeepBooks: boolean | null;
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
  table: null,
  wantsControl: false,
  book: null,
  opening: null,
  download: null,
  ownPlace: 0,
  page: 0,
  following: true,
  ink: 0,
  marks: [],
  bookmarks: [],
  words: [],
  fingers: {},
  voice: null,
  voiceBy: null,
  isLeadingVoice: false,
  isMuted: false,
  hasTapped: false,
  isDeviceVoiceLocked: false,
  humanVoice: 'no',
  humanVoiceProgress: 0,
  chatterbox: 'unfit',
  chatterboxProgress: 0,
  isAskingForHumanVoice: false,
  quiz: null,
  isLeadingQuiz: false,
  answered: {},
  missed: [],
  closedQuizId: null,
  look: readLook(),
  bookQuery: '',
  topic: null,
  areBarsShown: true,
  isControlBarClosed: false,
  sheet: null,
  held: null,
  found: null,
  openWord: null,
  notice: null,
  passwordQuestion: null,
  library: [],
  canKeepBooks: null,
}));

export const get = useApp.getState;
export const set = useApp.setState;

export function changeLook(change: Partial<Look>) {
  const look = { ...get().look, ...change };
  set({ look });
  saveSetting('look', JSON.stringify(look));
}

/** Most notices are gone after 3 seconds. Long ones stay longer, and so do names, which load in their own frame. */
const noticeTime = (text: string, person?: string) =>
  Math.max(person ? 4500 : 3000, text.length * 65);
export const undoTime = 10_000;

let noticeKey = 0;
let noticeTimer: ReturnType<typeof setTimeout>;

export function showNotice(text: string, person?: string, undo?: () => void) {
  noticeKey += 1;
  set({ notice: { text, person, undo, key: noticeKey } });
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => set({ notice: null }), undo ? undoTime : noticeTime(text, person));
}
