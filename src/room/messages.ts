// What people's apps say to each other, and the checks on everything that arrives.
import { unpackPageText, type PageText } from '../book/pageText.ts';
import type { Chapter } from '../book/pdf.ts';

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
export type Here = {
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
export const nameOfMark = ({ by, id }: Pick<Mark, 'by' | 'id'>) => `${by} ${id}`;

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
  | { type: 'here'; here: Here }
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

export const inkCount = 8;
export const mostPages = 20_000;
export const longestTitle = 300;
const highestTurn = 1e15;

type Loose = Record<string, unknown>;

const isObject = (value: unknown): value is Loose =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown, longest: number): value is string =>
  typeof value === 'string' && value.length <= longest;
const isCount = (value: unknown, most: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= most;
const isSize = (value: unknown): value is number =>
  typeof value === 'number' && value > 0 && value < 100_000;

function readChapters(value: unknown): Chapter[] {
  if (!Array.isArray(value)) return [];
  return value
    .slice(0, 400)
    .filter(
      (one) =>
        isObject(one) &&
        isText(one.title, 300) &&
        isCount(one.page, mostPages) &&
        isCount(one.depth, 5),
    )
    .map((one) => ({ title: one.title, page: one.page, depth: one.depth }));
}

function readBook(value: unknown): SharedBook | null {
  if (!isObject(value)) return null;
  const { id, key, title, pageCount, width, height, free } = value;
  if (!isText(id, 60) || !isText(key, 200) || !isText(title, longestTitle)) return null;
  if (!isCount(pageCount, mostPages) || pageCount === 0 || !isSize(width) || !isSize(height))
    return null;
  if (free !== null && !isText(free, 40)) return null;
  return { id, key, title, pageCount, width, height, free, chapters: readChapters(value.chapters) };
}

function readMark(value: unknown): Mark | null {
  if (!isObject(value)) return null;
  const { id, page, from, to, by, text, mood } = value;
  if (
    !isText(id, 60) ||
    !isCount(page, mostPages) ||
    !isCount(from, 9999) ||
    !isCount(to, 9999) ||
    to < from
  )
    return null;
  if ((by !== null && !isText(by, 200)) || !isText(text, 2000)) return null;
  const mark = { id, page, from, to, by, text };
  return mood === 'love' || mood === 'funny' || mood === 'lost' ? { ...mark, mood } : mark;
}

function readBlocked(value: unknown): Blocked {
  if (!isObject(value)) return {};
  const names = Object.entries(value).filter(
    (one): one is [string, string | null] =>
      isText(one[0], 200) && (one[1] === null || isText(one[1], 200)),
  );
  // The newest stand at the end.
  return Object.fromEntries(names.slice(-200));
}

function readSpot(value: unknown): Spot | null {
  if (!isObject(value) || !isCount(value.page, mostPages) || !isCount(value.word, 9999))
    return null;
  return { page: value.page, word: value.word };
}

function readNumbers(value: unknown, most: number): Record<string, number> {
  if (!isObject(value)) return {};
  const numbers = Object.entries(value).filter(
    (one): one is [string, number] => isText(one[0], 200) && isCount(one[1], most),
  );
  return Object.fromEntries(numbers.slice(0, 200));
}

const mostQuestions = 20;

function readQuiz(value: unknown): Quiz | null {
  if (!isObject(value) || !isObject(value.question)) return null;
  const { id, number, count, isShown, isOver } = value;
  const { page, from, to, gap, choices } = value.question;
  if (!isText(id, 60) || !isCount(count, mostQuestions) || !isCount(number, count - 1)) return null;
  if (
    !isCount(page, mostPages) ||
    !isCount(from, 9999) ||
    !isCount(to, from + 40) ||
    !isCount(gap, to) ||
    gap < from
  )
    return null;
  if (
    !Array.isArray(choices) ||
    choices.length !== 4 ||
    !choices.every((one) => isCount(one, 9999))
  )
    return null;
  if (!choices.includes(gap) || new Set(choices).size !== 4) return null;
  const question = { page, from, to, gap, choices };
  const counts = { answers: readNumbers(value.answers, 3), right: readNumbers(value.right, count) };
  return {
    id,
    number,
    count,
    question,
    isShown: isShown === true,
    isOver: isOver === true,
    ...counts,
  };
}

/** Reads a message from someone else's app. Anything unexpected becomes null and is ignored. */
export function readMessage(data: unknown): Message | null {
  if (!isObject(data)) return null;
  switch (data.type) {
    case 'hello':
      return { type: 'hello' };
    case 'here': {
      if (!isObject(data.here)) return null;
      const { book, page, following, handUp, away, ink, turn } = data.here;
      const offer = isText(data.here.offer, longestTitle) ? data.here.offer : null;
      const reader = isText(data.here.reader, 200) ? data.here.reader : null;
      if (book !== null && !isText(book, 60)) return null;
      if (!isCount(page, mostPages) || !isCount(ink, inkCount - 1) || !isCount(turn, highestTurn))
        return null;
      const signs = { following: following === true, handUp: handUp === true, away: away === true };
      return { type: 'here', here: { book, page, ...signs, offer, ink, turn, reader } };
    }
    case 'table': {
      if (!isObject(data.table)) return null;
      const { turn, holder, reader, page } = data.table;
      const book = data.table.book === null ? null : readBook(data.table.book);
      if (data.table.book !== null && !book) return null;
      if (
        !isCount(turn, highestTurn) ||
        !isText(holder, 200) ||
        !isText(reader, 200) ||
        !isCount(page, mostPages)
      )
        return null;
      return {
        type: 'table',
        table: { turn, book, holder, reader, page, blocked: readBlocked(data.table.blocked) },
      };
    }
    case 'want': {
      const { book, arrived } = data;
      if (!isText(book, 60) || !isCount(arrived, 1e9) || !Array.isArray(data.pages)) return null;
      const pages = data.pages
        .slice(0, 2)
        .filter((one) => isObject(one) && isCount(one.page, mostPages) && isCount(one.have, 500))
        .map(({ page, have }) => ({ page, have }));
      return {
        type: 'want',
        book,
        pages,
        arrived,
        isFlipping: data.isFlipping === true,
        again: data.again === true,
      };
    }
    case 'text': {
      const { book, number, page } = data;
      const text = unpackPageText(data.text);
      if (!text || !isText(book, 60) || !isCount(number, 1e9) || !isCount(page, mostPages))
        return null;
      return { type: 'text', book, number, page, text };
    }
    case 'picture': {
      const { book, number, page, format, part, parts, data: bytes } = data;
      if (
        !isText(book, 60) ||
        !isCount(number, 1e9) ||
        !isCount(page, mostPages) ||
        !isText(bytes, 40_000)
      )
        return null;
      if (!isCount(parts, 400) || !isCount(part, 400) || part >= parts) return null;
      if (format !== 'webp' && format !== 'jpeg') return null;
      return { type: 'picture', book, number, page, format, part, parts, data: bytes };
    }
    case 'finger': {
      if (!isText(data.book, 60)) return null;
      if (data.finger === null) return { type: 'finger', book: data.book, finger: null };
      if (!isObject(data.finger)) return null;
      const { page, from, to, done } = data.finger;
      if (!isCount(page, mostPages) || !isCount(from, 9999) || !isCount(to, 9999) || to < from)
        return null;
      return { type: 'finger', book: data.book, finger: { page, from, to, done: done === true } };
    }
    case 'voice': {
      if (!isText(data.book, 60)) return null;
      if (data.voice === null) return { type: 'voice', book: data.book, voice: null };
      if (!isObject(data.voice)) return null;
      const { page, from, to, speed } = data.voice;
      if (!isCount(page, mostPages) || !isCount(from, 9999) || !isCount(to, 9999) || to < from)
        return null;
      if (typeof speed !== 'number' || !(speed >= 0.5 && speed <= 1.5)) return null;
      const speaker = speakers.find((one) => one === (data.voice as { speaker?: unknown }).speaker);
      return { type: 'voice', book: data.book, voice: { page, from, to, speed, speaker } };
    }
    case 'quiz': {
      const quiz = data.quiz === null ? null : readQuiz(data.quiz);
      if (!isText(data.book, 60) || (data.quiz !== null && !quiz)) return null;
      return { type: 'quiz', book: data.book, quiz };
    }
    case 'choice': {
      const { book, quiz, number, choice } = data;
      if (!isText(book, 60) || !isText(quiz, 60) || !isCount(number, mostQuestions)) return null;
      if (choice !== null && !isCount(choice, 3)) return null;
      return { type: 'choice', book, quiz, number, choice };
    }
    case 'lookedUp': {
      if (!isText(data.book, 60)) return null;
      if (data.words === null) return { type: 'lookedUp', book: data.book, words: null };
      if (!Array.isArray(data.words)) return null;
      const words = data.words.slice(0, 10).map(readSpot);
      return { type: 'lookedUp', book: data.book, words: words.filter((spot) => spot !== null) };
    }
    case 'marks': {
      if (!isText(data.book, 60) || !Array.isArray(data.marks)) return null;
      const marks = data.marks.slice(0, 500).map(readMark);
      return { type: 'marks', book: data.book, marks: marks.filter((mark) => mark !== null) };
    }
    case 'unmark':
      if (!isText(data.book, 60) || !isText(data.id, 60)) return null;
      return { type: 'unmark', book: data.book, id: data.id };
    case 'answer':
      return { type: 'answer', yes: data.yes === true };
    default:
      return null;
  }
}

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

/** Who has the turn, out of everyone reading the book. If the reader left, it goes to whoever opened the book. */
export function currentReader(table: Table | null, reading: string[]): string | null {
  if (!table?.book) return null;
  if (reading.includes(table.reader)) return table.reader;
  if (reading.includes(table.holder)) return table.holder;
  return null;
}

/** Everyone gets their own colour. If two people clash, the later name moves to a free one. */
export function pickInk(
  myId: string,
  myInk: number,
  others: Record<string, { ink: number }>,
): number {
  const clash = Object.entries(others).some(([id, other]) => other.ink === myInk && id < myId);
  if (!clash) return myInk;
  const taken = new Set(Object.values(others).map((other) => other.ink));
  for (let ink = 0; ink < inkCount; ink += 1) {
    if (!taken.has(ink)) return ink;
  }
  return myInk;
}

export function firstInk(id: string): number {
  let sum = 0;
  for (const letter of id) sum = (sum * 31 + letter.charCodeAt(0)) % 9973;
  return sum % inkCount;
}
