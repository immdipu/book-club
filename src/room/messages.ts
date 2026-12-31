// The messages that the apps in a room send each other. readMessage.ts checks what arrives.
import type { PageText } from '../pdf/pageText.ts';
import type { Chapter } from '../pdf/pdf.ts';

export const maxPages = 20_000;

export const maxTitleLength = 300;

export type SharedBook = {
  /** New every time a book is put on the table. */
  id: string;
  key: string;
  title: string;
  pageCount: number;
  /** Size of a usual page, in points. */
  width: number;
  height: number;
  /** Which free book this is, or null for somebody's own PDF. */
  free: string | null;
  chapters: Chapter[];
};

/** Who is blocked, and by whom. Null means the owner of the room, an id means a stand-in host. */
export type Blocked = Record<string, string | null>;

/** What the room is reading. Every change raises the turn number, and the highest number wins. */
export type Table = {
  turn: number;
  book: SharedBook | null;
  /** Who opened the book. Their device has the pages. */
  holder: string;
  /** Whose turn it is to read aloud. Everyone follows this person. */
  reader: string;
  /** The page the room is on. It stays when the turn moves on, so the next reader continues here. */
  page: number;
  blocked: Blocked;
};

/** Where one person is. */
export type Presence = {
  book: string | null;
  page: number;
  following: boolean;
  handUp: boolean;
  /** The title of a book they would like to open for everyone. */
  offer: string | null;
  /** Their app is minimized, so they may not notice what happens in the book. */
  away: boolean;
  ink: number;
  /** The turn and the reader of the table they know, so that an old or wrong table can be corrected. */
  turn: number;
  reader: string | null;
};

export type Mood = 'love' | 'funny' | 'lost';

/** Highlighted words, or a reaction to them when there is a mood. */
export type Mark = {
  id: string;
  page: number;
  from: number;
  to: number;
  /** Null for a private mark. */
  by: string | null;
  text: string;
  mood?: Mood;
};

/** Includes the person, because anyone can send a mark with a copied id. */
export const markKey = ({ by, id }: Pick<Mark, 'by' | 'id'>) => `${by} ${id}`;

/** The words that someone is holding. */
export type Finger = { page: number; from: number; to: number; done: boolean };

export const speakers = ['woman', 'man', 'story'] as const;

export type Speaker = (typeof speakers)[number];

/** The sentence that is read aloud on every device. */
export type Voice = { page: number; from: number; to: number; speed: number; speaker?: Speaker };

export type Spot = { page: number; word: number };

/** A sentence with a gap, and four words of the same page to choose from. All of them are word numbers. */
export type Question = { page: number; from: number; to: number; gap: number; choices: number[] };

/** The quiz as the person who asks the questions sees it. Everybody shows the same. */
export type Quiz = {
  id: string;
  number: number;
  count: number;
  question: Question;
  /** The right word is on the screen. */
  isShown: boolean;
  /** Who chose what in this question. It is sent together with the right word. */
  answers: Record<string, number>;
  /** How many each person had right so far. */
  right: Record<string, number>;
  isOver: boolean;
};

export type QuizNews =
  | { type: 'quiz'; quiz: Quiz | null }
  /** Null means that they closed this quiz. */
  | { type: 'choice'; quiz: string; number: number; choice: number | null }
  /** Null asks the others for the words they have looked up. */
  | { type: 'lookedUp'; words: Spot[] | null };

/** What someone needs who reads a PDF from another device. Sent after every page turn and every piece. */
export type Want = {
  book: string;
  /** The page on the screen, then the one to prepare, each with the number of pieces they have. */
  pages: { page: number; have: number }[];
  /** The number of the last piece that arrived. */
  arrived: number;
  isFlipping: boolean;
  /** Start over: pieces that are still on the way do not count. */
  again: boolean;
};

export type Message =
  | { type: 'hello' }
  | { type: 'here'; here: Presence }
  | { type: 'table'; table: Table }
  | ({ type: 'want' } & Want)
  | { type: 'text'; book: string; number: number; page: number; text: PageText }
  | {
      type: 'picture';
      book: string;
      number: number;
      page: number;
      format: 'webp' | 'jpeg';
      part: number;
      parts: number;
      data: string;
    }
  | { type: 'finger'; book: string; finger: Finger | null }
  | { type: 'voice'; book: string; voice: Voice | null }
  | (QuizNews & { book: string })
  | { type: 'marks'; book: string; marks: Mark[] }
  | { type: 'unmark'; book: string; id: string }
  /** The reply to an offer. */
  | { type: 'answer'; yes: boolean };

const maxChapters = 200;

/** Leaves out the lower levels of a long list, because it is sent often. A textbook has hundreds. */
export function mainChapters(chapters: Chapter[]): Chapter[] {
  for (const depth of [2, 1]) {
    const main = chapters.filter((chapter) => chapter.depth <= depth);
    if (main.length <= maxChapters) return main;
  }
  return chapters.filter((chapter) => chapter.depth === 0).slice(0, maxChapters);
}

/** Every device must pick the same table, also when two people made a change at the same moment. */
export function newerTable(current: Table | null, arrived: Table, owner?: string): Table {
  if (!current || arrived.turn > current.turn) return arrived;
  if (arrived.turn < current.turn) return current;
  const isCurrentByOwner = current.holder === owner;
  const isArrivedByOwner = arrived.holder === owner;
  if (isCurrentByOwner !== isArrivedByOwner) return isCurrentByOwner ? current : arrived;
  // Any order will do, as long as it is the same everywhere.
  return sortKey(arrived) < sortKey(current) ? arrived : current;
}

const sortKey = ({ holder, reader, book, blocked }: Table) =>
  `${holder} ${reader} ${book?.id ?? ''} ${JSON.stringify(blocked)}`;
