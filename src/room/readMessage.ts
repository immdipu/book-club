// Checks every message, because anyone in the room can run a changed app.
import { unpackPageText } from '../pdf/packPageText.ts';
import type { Chapter } from '../pdf/pdf.ts';
import { inkCount } from './ink.ts';
import {
  type Finger,
  type Mark,
  maxPages,
  maxTitleLength,
  type Message,
  type Presence,
  type Question,
  type Quiz,
  type RoomPage,
  type SharedBook,
  speakers,
  type Spot,
  type Table,
  type Voice,
  type Want,
} from './messages.ts';

type Data = Record<string, unknown>;

type WordRange = { page: number; from: number; to: number };

const maxVersion = 1e15;
const maxPieceNumber = 1e9;
const maxPageTurns = 1e9;
const maxWord = 9999;
const maxQuestions = 20;

const isObject = (value: unknown): value is Data =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isText = (value: unknown, maxLength: number): value is string =>
  typeof value === 'string' && value.length <= maxLength;

const isId = (value: unknown): value is string => isText(value, 60);

const isPersonId = (value: unknown): value is string => isText(value, 200);

const isCount = (value: unknown, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= max;

const isPage = (value: unknown): value is number => isCount(value, maxPages);

const isSize = (value: unknown): value is number =>
  typeof value === 'number' && value > 0 && value < 100_000;

const isWordRange = (value: Data): value is Data & WordRange =>
  isPage(value.page) &&
  isCount(value.from, maxWord) &&
  isCount(value.to, maxWord) &&
  value.from <= value.to;

/** Reads a message from someone else's app. Anything unexpected becomes null and is ignored. */
export function readMessage(data: unknown): Message | null {
  if (!isObject(data)) return null;
  switch (data.type) {
    case 'hello':
      return { type: 'hello' };
    case 'here': {
      const here = readPresence(data.here);
      return here && { type: 'here', here };
    }
    case 'table': {
      const table = readTable(data.table);
      return table && { type: 'table', table };
    }
    case 'want': {
      const want = readWant(data);
      return want && { type: 'want', ...want };
    }
    case 'text': {
      const { book, number, page } = data;
      const text = unpackPageText(data.text);
      if (!text || !isId(book) || !isCount(number, maxPieceNumber) || !isPage(page)) return null;
      return { type: 'text', book, number, page, text };
    }
    case 'picture': {
      const { book, number, page, format, part, parts, data: bytes } = data;
      if (!isId(book) || !isCount(number, maxPieceNumber) || !isPage(page)) return null;
      if (!isCount(parts, 400) || !isCount(part, 400) || part >= parts) return null;
      if (format !== 'webp' && format !== 'jpeg') return null;
      if (!isText(bytes, 40_000)) return null;
      return { type: 'picture', book, number, page, format, part, parts, data: bytes };
    }
    case 'page': {
      const { book } = data;
      const place = readRoomPage(data.place);
      return isId(book) && place ? { type: 'page', book, place } : null;
    }
    case 'finger': {
      const { book } = data;
      if (!isId(book)) return null;
      if (data.finger === null) return { type: 'finger', book, finger: null };
      const finger = readFinger(data.finger);
      return finger && { type: 'finger', book, finger };
    }
    case 'voice': {
      const { book } = data;
      if (!isId(book)) return null;
      if (data.voice === null) return { type: 'voice', book, voice: null };
      const voice = readVoice(data.voice);
      return voice && { type: 'voice', book, voice };
    }
    case 'quiz': {
      const { book } = data;
      if (!isId(book)) return null;
      if (data.quiz === null) return { type: 'quiz', book, quiz: null };
      const quiz = readQuiz(data.quiz);
      return quiz && { type: 'quiz', book, quiz };
    }
    case 'choice': {
      const { book, quiz, number, choice } = data;
      if (!isId(book) || !isId(quiz) || !isCount(number, maxQuestions)) return null;
      if (choice !== null && !isCount(choice, 3)) return null;
      return { type: 'choice', book, quiz, number, choice };
    }
    case 'lookedUp': {
      const { book, words } = data;
      if (!isId(book)) return null;
      if (words === null) return { type: 'lookedUp', book, words: null };
      if (!Array.isArray(words)) return null;
      const spots = words.slice(0, 10).map(readSpot);
      return { type: 'lookedUp', book, words: spots.filter((spot) => spot !== null) };
    }
    case 'marks': {
      const { book, marks } = data;
      if (!isId(book) || !Array.isArray(marks)) return null;
      const read = marks.slice(0, 500).map(readMark);
      return { type: 'marks', book, marks: read.filter((mark) => mark !== null) };
    }
    case 'unmark': {
      const { book, id } = data;
      if (!isId(book) || !isId(id)) return null;
      return { type: 'unmark', book, id };
    }
    case 'declined':
      return { type: 'declined' };
    default:
      return null;
  }
}

function readPresence(value: unknown): Presence | null {
  if (!isObject(value)) return null;
  const { book, page, following, wantsControl, away, ink, version } = value;
  if (book !== null && !isId(book)) return null;
  if (!isPage(page) || !isCount(ink, inkCount - 1) || !isCount(version, maxVersion)) return null;
  return {
    book,
    page,
    following: following === true,
    wantsControl: wantsControl === true,
    away: away === true,
    ink,
    version,
  };
}

function readTable(value: unknown): Table | null {
  if (!isObject(value)) return null;
  const { version, control } = value;
  const place = readRoomPage(value.place);
  if (!isCount(version, maxVersion) || !Array.isArray(control) || !place) return null;
  const book = value.book === null ? null : readBook(value.book);
  if (value.book !== null && !book) return null;
  return { version, book, control: control.filter(isPersonId).slice(0, 200), place };
}

function readRoomPage(value: unknown): RoomPage | null {
  if (!isObject(value) || !isPage(value.page) || !isCount(value.number, maxPageTurns)) return null;
  return { page: value.page, number: value.number };
}

function readBook(value: unknown): SharedBook | null {
  if (!isObject(value)) return null;
  const { id, key, title, pageCount, width, height, free, chapters } = value;
  if (!isId(id) || !isText(key, 200) || !isText(title, maxTitleLength)) return null;
  if (!isCount(pageCount, maxPages) || pageCount === 0) return null;
  if (!isSize(width) || !isSize(height)) return null;
  if (free !== null && !isText(free, 40)) return null;
  return { id, key, title, pageCount, width, height, free, chapters: readChapters(chapters) };
}

function readChapters(value: unknown): Chapter[] {
  if (!Array.isArray(value)) return [];
  return value
    .slice(0, 400)
    .filter(
      (chapter) =>
        isObject(chapter) &&
        isText(chapter.title, 300) &&
        isPage(chapter.page) &&
        isCount(chapter.depth, 5),
    )
    .map(({ title, page, depth }) => ({ title, page, depth }));
}

function readWant(value: Data): Want | null {
  const { book, pages, arrived, isFlipping, again } = value;
  if (!isId(book) || !isCount(arrived, maxPieceNumber) || !Array.isArray(pages)) return null;
  return {
    book,
    pages: pages
      .slice(0, 2)
      .filter((wanted) => isObject(wanted) && isPage(wanted.page) && isCount(wanted.have, 500))
      .map(({ page, have }) => ({ page, have })),
    arrived,
    isFlipping: isFlipping === true,
    again: again === true,
  };
}

function readFinger(value: unknown): Finger | null {
  if (!isObject(value) || !isWordRange(value)) return null;
  const { page, from, to, done } = value;
  return { page, from, to, done: done === true };
}

function readVoice(value: unknown): Voice | null {
  if (!isObject(value) || !isWordRange(value)) return null;
  const { page, from, to, speed } = value;
  if (typeof speed !== 'number' || !(speed >= 0.5 && speed <= 1.5)) return null;
  const speaker = speakers.find((name) => name === value.speaker);
  const voice = { page, from, to, speed, speaker };
  return value.isPaused === true ? { ...voice, isPaused: true } : voice;
}

function readMark(value: unknown): Mark | null {
  if (!isObject(value) || !isWordRange(value)) return null;
  const { id, page, from, to, by, text, mood } = value;
  if (!isId(id) || (by !== null && !isPersonId(by)) || !isText(text, 2000)) return null;
  const mark = { id, page, from, to, by, text };
  return mood === 'love' || mood === 'funny' || mood === 'lost' ? { ...mark, mood } : mark;
}

function readSpot(value: unknown): Spot | null {
  if (!isObject(value) || !isPage(value.page) || !isCount(value.word, maxWord)) return null;
  return { page: value.page, word: value.word };
}

function readQuiz(value: unknown): Quiz | null {
  if (!isObject(value)) return null;
  const { id, number, count, isShown, answers, right, isOver } = value;
  if (!isId(id) || !isCount(count, maxQuestions) || !isCount(number, count - 1)) return null;
  const question = readQuestion(value.question);
  if (!question) return null;
  return {
    id,
    number,
    count,
    question,
    isShown: isShown === true,
    answers: readNumbers(answers, 3),
    right: readNumbers(right, count),
    isOver: isOver === true,
  };
}

function readQuestion(value: unknown): Question | null {
  if (!isObject(value)) return null;
  const { page, from, to, gap, choices } = value;
  if (!isPage(page) || !isCount(from, maxWord) || !isCount(to, from + 40)) return null;
  if (!isCount(gap, to) || gap < from) return null;
  if (!Array.isArray(choices) || choices.length !== 4) return null;
  if (!choices.every((word) => isCount(word, maxWord))) return null;
  if (!choices.includes(gap) || new Set(choices).size !== 4) return null;
  return { page, from, to, gap, choices };
}

function readNumbers(value: unknown, max: number): Record<string, number> {
  if (!isObject(value)) return {};
  const entries = Object.entries(value).filter(
    (entry): entry is [string, number] => isPersonId(entry[0]) && isCount(entry[1], max),
  );
  return Object.fromEntries(entries.slice(0, 200));
}
