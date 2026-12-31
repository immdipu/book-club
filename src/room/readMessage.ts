import { unpackPageText } from '../pdf/packPageText.ts';
import type { Chapter } from '../pdf/pdf.ts';
import { inkCount } from './ink.ts';
import {
  type Blocked,
  maxTitleLength,
  type Mark,
  type Message,
  maxPages,
  type Quiz,
  type SharedBook,
  speakers,
  type Spot,
} from './messages.ts';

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
        isCount(one.page, maxPages) &&
        isCount(one.depth, 5),
    )
    .map((one) => ({ title: one.title, page: one.page, depth: one.depth }));
}

function readBook(value: unknown): SharedBook | null {
  if (!isObject(value)) return null;
  const { id, key, title, pageCount, width, height, free } = value;
  if (!isText(id, 60) || !isText(key, 200) || !isText(title, maxTitleLength)) return null;
  if (!isCount(pageCount, maxPages) || pageCount === 0 || !isSize(width) || !isSize(height))
    return null;
  if (free !== null && !isText(free, 40)) return null;
  return { id, key, title, pageCount, width, height, free, chapters: readChapters(value.chapters) };
}

function readMark(value: unknown): Mark | null {
  if (!isObject(value)) return null;
  const { id, page, from, to, by, text, mood } = value;
  if (
    !isText(id, 60) ||
    !isCount(page, maxPages) ||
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
  if (!isObject(value) || !isCount(value.page, maxPages) || !isCount(value.word, 9999)) return null;
  return { page: value.page, word: value.word };
}

function readNumbers(value: unknown, most: number): Record<string, number> {
  if (!isObject(value)) return {};
  const numbers = Object.entries(value).filter(
    (one): one is [string, number] => isText(one[0], 200) && isCount(one[1], most),
  );
  return Object.fromEntries(numbers.slice(0, 200));
}

const maxQuestions = 20;

function readQuiz(value: unknown): Quiz | null {
  if (!isObject(value) || !isObject(value.question)) return null;
  const { id, number, count, isShown, isOver } = value;
  const { page, from, to, gap, choices } = value.question;
  if (!isText(id, 60) || !isCount(count, maxQuestions) || !isCount(number, count - 1)) return null;
  if (
    !isCount(page, maxPages) ||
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
      const offer = isText(data.here.offer, maxTitleLength) ? data.here.offer : null;
      const reader = isText(data.here.reader, 200) ? data.here.reader : null;
      if (book !== null && !isText(book, 60)) return null;
      if (!isCount(page, maxPages) || !isCount(ink, inkCount - 1) || !isCount(turn, highestTurn))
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
        !isCount(page, maxPages)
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
        .filter((one) => isObject(one) && isCount(one.page, maxPages) && isCount(one.have, 500))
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
      if (!text || !isText(book, 60) || !isCount(number, 1e9) || !isCount(page, maxPages))
        return null;
      return { type: 'text', book, number, page, text };
    }
    case 'picture': {
      const { book, number, page, format, part, parts, data: bytes } = data;
      if (
        !isText(book, 60) ||
        !isCount(number, 1e9) ||
        !isCount(page, maxPages) ||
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
      if (!isCount(page, maxPages) || !isCount(from, 9999) || !isCount(to, 9999) || to < from)
        return null;
      return { type: 'finger', book: data.book, finger: { page, from, to, done: done === true } };
    }
    case 'voice': {
      if (!isText(data.book, 60)) return null;
      if (data.voice === null) return { type: 'voice', book: data.book, voice: null };
      if (!isObject(data.voice)) return null;
      const { page, from, to, speed } = data.voice;
      if (!isCount(page, maxPages) || !isCount(from, 9999) || !isCount(to, 9999) || to < from)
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
      if (!isText(book, 60) || !isText(quiz, 60) || !isCount(number, maxQuestions)) return null;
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
