// The list of free books, and the search in it. The list comes with the app, so what people type never leaves their
// device. scripts/find/make-list.mjs makes the files.
import { topics } from './topics.ts';

export type FoundBook = {
  /** "gutenberg/84" for a text, and a longer name for a book that is ready as a PDF. */
  id: string;
  title: string;
  /** The writer, or the library that made the book. */
  author: string;
  /** Two letters, or nothing for English. */
  language: string;
  isEasy: boolean;
  /** The writer or a translator died less than 70 years ago, so the book is not free everywhere. */
  isFreeInUsaOnly: boolean;
  /** Only a book that is ready as a PDF has these. */
  pdf?: { url: string; cover: string; megabytes: number };
};

type Row = {
  text: string;
  /** For searching: small letters without accents, and a space at both ends. */
  title: string;
  author: string;
  marks: string;
  /** Goes from 0 for the most popular book to about 16. */
  rareness: number;
};

const otherLetters: Record<string, string> = { ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', ł: 'l', đ: 'd' };

/** "L’Été, 1" becomes "lete 1". Keeps tabs and line breaks. */
export const fold = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\p{M}'’]/gu, '')
    .replace(/[ßæœøłđ]/g, (letter) => otherLetters[letter])
    .replace(/[^\p{L}\p{N}\n\t]+/gu, ' ');

/** The columns are described in make-list.mjs. */
function readRow(text: string): FoundBook {
  const [id, title, author, language, marks, megabytes, url, cover] = text.split('\t');
  return {
    id: url ? id : `gutenberg/${id}`,
    title,
    author,
    language,
    isEasy: marks.includes('+'),
    isFreeInUsaOnly: marks.includes('!'),
    pdf: url ? { url, cover, megabytes: Number(megabytes) } : undefined,
  };
}

/** People type these, but they say nothing about the book. */
const smallWords = new Set(
  'a an and the of in on to by or book books novel novels pdf free read download'.split(' '),
);

const maxResults = 40;
const penalties = { title: 0, author: 1, titleStart: 2, titlePart: 4, both: 5, words: 6, topic: 8 };
const penaltyForHalfWord = 8;
const penaltyForTypo = 3;
/** The app is for people who practise English, but the others can still be found. */
const penaltyForOtherLanguage = 3;
/** A word that so many books have is not a typo. */
const commonWord = 20;
/** With fewer results than this, similar words are tried too. */
const fewResults = 5;

/** How many letters must change to turn one word into the other. Gives up above `max`. */
export function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const change = a[i - 1] === b[j - 1] ? 0 : 1;
      row.push(Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + change));
    }
    if (Math.min(...row) > max) return max + 1;
    previous = row;
  }
  return previous[b.length];
}

type Penalty = (row: Row) => number | null;

export class BookList {
  private rows: Row[] = [];
  /** Every word of the list, and how often it is there. Made when somebody makes a typo. */
  private vocabulary: Map<string, number> | null = null;

  /** `rank` is the place of the first book among all books, when the most popular one is 0. */
  add(text: string, rank: number) {
    const folded = fold(text).split('\n');
    text.split('\n').forEach((row, index) => {
      const [, title, author] = folded[index].split('\t');
      const [, , , language, marks] = row.split('\t', 5);
      const rareness = Math.log2(rank + index + 1);
      this.rows.push({
        text: row,
        title: ` ${title.trim()} `,
        author: ` ${author.trim()} `,
        marks,
        rareness: rareness + (language ? penaltyForOtherLanguage : 0),
      });
    });
    this.vocabulary = null;
  }

  search(query: string): FoundBook[] {
    const phrase = fold(query).trim();
    if (!phrase) return [];
    const allWords = phrase.split(' ');
    const mainWords = allWords.filter((word) => !smallWords.has(word));
    const words = mainWords.length > 0 ? mainWords : allWords;
    const rows = this.best(penaltyFor(phrase, words));
    if (rows.length < fewResults) {
      for (const row of this.best(this.penaltyWithTypos(words))) {
        if (!rows.includes(row)) rows.push(row);
      }
    }
    return rows.map(({ text }) => readRow(text));
  }

  private best(penalty: Penalty): Row[] {
    const found: { row: Row; score: number }[] = [];
    for (const row of this.rows) {
      const value = penalty(row);
      if (value !== null) found.push({ row, score: value + row.rareness });
    }
    return found
      .sort((a, b) => a.score - b.score)
      .slice(0, maxResults)
      .map(({ row }) => row);
  }

  private countWords(): Map<string, number> {
    const counts = new Map<string, number>();
    for (const { title, author } of this.rows) {
      for (const word of `${title}${author}`.split(' ')) {
        counts.set(word, (counts.get(word) ?? 0) + 1);
      }
    }
    return counts;
  }

  private penaltyWithTypos(words: string[]): Penalty {
    this.vocabulary ??= this.countWords();
    const similarWords = words.map((word) => {
      const similar = new Map([[word, 0]]);
      if (word.length < 4 || this.vocabulary!.get(word)! >= commonWord) return similar;
      const max = word.length > 7 ? 2 : 1;
      for (const known of this.vocabulary!.keys()) {
        const typos = distance(word, known, max);
        if (typos <= max) similar.set(known, typos);
      }
      return similar;
    });
    return ({ title, author }) => {
      const rowWords = `${title}${author}`.split(' ');
      let penalty = 0;
      for (const similar of similarWords) {
        const typos = Math.min(...rowWords.map((word) => similar.get(word) ?? Infinity));
        if (typos === Infinity) return null;
        penalty += typos * penaltyForTypo;
      }
      return penalty;
    };
  }
}

/** The kinds of books that all of these words can stand for, as the letters in the list. */
function topicsFor(words: string[]): string[] {
  const isHalfOf = (half: string, word: string) => half.length > 3 && word.startsWith(half);
  return topics
    .filter((topic) => {
      const names = topic.words.split(' ');
      return words.every((word) => names.some((name) => name === word || isHalfOf(word, name)));
    })
    .map(({ letter }) => letter);
}

/** Tells how badly a book fits, or null if it does not fit at all. */
function penaltyFor(phrase: string, words: string[]): Penalty {
  const topicLetters = topicsFor(words);
  const starts = words.map((word) => ` ${word}`);
  const wholeWords = words.map((word) => ` ${word} `);
  const has = (text: string, parts: string[]) => {
    for (const part of parts) if (!text.includes(part)) return false;
    return true;
  };
  const withHalfWords = (penalty: number, text: string) =>
    has(text, wholeWords) ? penalty : penalty + penaltyForHalfWord;

  return ({ title, author, marks }) => {
    let best = Infinity;
    if (topicLetters.some((letter) => marks.includes(letter))) best = penalties.topic;
    if (has(title, starts)) {
      let penalty = penalties.words;
      if (title.includes(` ${phrase}`)) penalty = penalties.titlePart;
      if (title.startsWith(` ${phrase}`)) penalty = penalties.titleStart;
      if (title === ` ${phrase} `) penalty = penalties.title;
      best = Math.min(best, withHalfWords(penalty, title));
    }
    if (has(author, starts)) best = Math.min(best, withHalfWords(penalties.author, author));
    if (best < Infinity) return best;
    // A word of the title and a name.
    const isInBoth = starts.every((start) => title.includes(start) || author.includes(start));
    return isInBoth ? withHalfWords(penalties.both, title + author) : null;
  };
}

// ---- Loading

/** Where books that are ready as a PDF stand among the others. */
const rankOfReadyBooks = 1000;

const list = new BookList();
let loading: Promise<void> | null = null;

export const findFile = (path: string) => new URL(`./find/${path}`, document.baseURI).href;

async function readFile(name: string): Promise<string> {
  const response = await fetch(findFile(name));
  if (!response.ok) throw new Error(`${name} answered ${response.status}`);
  return response.text();
}

/** Loads the list. `onMore` is called when the popular books are there, and again when all are. */
export function loadBookList(onMore: () => void): Promise<void> {
  loading ??= (async () => {
    const rest = readFile('rest.txt');
    rest.catch(() => {});
    const popular = await readFile('popular.txt');
    const ready = await readFile('ready.txt');
    list.add(popular, 0);
    list.add(ready, rankOfReadyBooks);
    onMore();
    // In small parts, because a slow phone needs a second for all of it.
    const rows = (await rest).split('\n');
    const popularCount = popular.split('\n').length;
    for (let start = 0; start < rows.length; start += 5000) {
      await new Promise((resolve) => setTimeout(resolve));
      list.add(rows.slice(start, start + 5000).join('\n'), popularCount + start);
    }
    onMore();
  })();
  // After a failure the next call tries again.
  loading.catch(() => {
    loading = null;
  });
  return loading;
}

export const searchBooks = (query: string) => list.search(query);
