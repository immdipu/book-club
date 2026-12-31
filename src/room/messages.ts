// What people's apps say to each other, and the checks on everything that arrives.
import type { PageText } from '../pdf/pageText.ts';
import type { Chapter } from '../pdf/pdf.ts';

export type SharedBook = {
  /** New for every time a book is put on the table. */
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

/** Whom the host has stopped. The value is null when the owner of the room did it, or else the name of who stood in. */
export type Blocked = Record<string, string | null>;

/** The one book the room is reading. The highest turn number wins, so everyone ends up with the same table. */
export type Table = {
  turn: number;
  book: SharedBook | null;
  /** Who opened the book. Their device has the pages. */
  holder: string;
  /** Whose turn it is to read aloud. Everyone follows this person. */
  reader: string;
  /** The page the room is on. It stays when the turn moves on, so whoever gets the turn continues from here. */
  page: number;
  /** They can read along, but nothing they do reaches the others. */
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
  /** The turn number and the reader of the table they know, so an old or a wrong one can be corrected. */
  turn: number;
  reader: string | null;
};

/** What someone feels about a line. */
export type Mood = 'love' | 'funny' | 'lost';

/** Words that someone highlighted, or that they reacted to when there is a mood. */
export type Mark = {
  id: string;
  page: number;
  from: number;
  to: number;
  by: string | null;
  text: string;
  mood?: Mood;
};

/** Anyone can copy the number of a mark, but not the name of the person who sends it. */
export const markKey = ({ by, id }: Pick<Mark, 'by' | 'id'>) => `${by} ${id}`;

export type Finger = { page: number; from: number; to: number; done: boolean };

/** The voices that sound human. */
export const speakers = ['woman', 'man', 'story'] as const;

export type Speaker = (typeof speakers)[number];

/** The sentence that the app reads aloud on every device, how fast and in whose voice. */
export type Voice = { page: number; from: number; to: number; speed: number; speaker?: Speaker };

/** One word of the book. */
export type Spot = { page: number; word: number };

/** A sentence with a gap, and four words of the same page to choose from. All of them are word numbers. */
export type Question = { page: number; from: number; to: number; gap: number; choices: number[] };

/** The quiz as whoever asks the questions sees it. Everybody shows the same. */
export type Quiz = {
  id: string;
  number: number;
  count: number;
  question: Question;
  /** The right word is on the screen. */
  isShown: boolean;
  /** Who chose what in this question. It comes with the right word. */
  answers: Record<string, number>;
  /** How many each person had right so far. */
  right: Record<string, number>;
  isOver: boolean;
};

export type QuizNews =
  | { type: 'quiz'; quiz: Quiz | null }
  /** Null means that they have put this quiz away. */
  | { type: 'choice'; quiz: string; number: number; choice: number | null }
  /** Null asks for the words that the others have looked up. */
  | { type: 'lookedUp'; words: Spot[] | null };

/** What someone reading along needs. Their app says it after every page turn and every piece that arrives. */
export type Want = {
  book: string;
  /** The page on their screen, then the one to prepare, each with the number of pieces they have of it. */
  pages: { page: number; have: number }[];
  /** The number of the last piece that came. */
  arrived: number;
  isFlipping: boolean;
  /** Start over: what is still on the way does not count. */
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
  /** What the person in charge says to somebody's offer. */
  | { type: 'answer'; yes: boolean };

export const maxPages = 20_000;

export const maxTitleLength = 300;

// ---- Small shared rules ----

/** The chapters worth sending. A textbook has hundreds, and that would slow the line down for everyone. */
export function mainChapters(chapters: Chapter[], most = 200): Chapter[] {
  for (const depth of [2, 1]) {
    const main = chapters.filter((one) => one.depth <= depth);
    if (main.length <= most) return main;
  }
  return chapters.filter((one) => one.depth === 0).slice(0, most);
}

/** Decides which of two tables counts. Two people opening a book in the same moment must agree. */
export function newerTable(current: Table | null, arrived: Table, owner?: string): Table {
  if (!current || arrived.turn > current.turn) return arrived;
  if (arrived.turn < current.turn) return current;
  const isCurrentTheOwners = current.holder === owner;
  if (isCurrentTheOwners !== (arrived.holder === owner))
    return isCurrentTheOwners ? current : arrived;
  const nameOf = ({ holder, reader, book, blocked }: Table) =>
    `${holder} ${reader} ${book?.id ?? ''} ${JSON.stringify(blocked)}`;
  const currentName = nameOf(current);
  const arrivedName = nameOf(arrived);
  return arrivedName < currentName ? arrived : current;
}
