// The list of free books, and the search in it. The list comes with the app, so the search needs no other site. It is
// in many small files, so nobody downloads all of it. scripts/find/make-list.mjs makes the files.
import { philosophy } from './philosophy.ts';
import { fitsWish, type Wish, wishOf } from './topics.ts';
import { distance, isClearSound, isSmallWord, keyWords, soundOf, wordsOf } from './words.ts';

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
  /** The address of a small picture of the cover, or nothing. */
  cover: string;
  /** The cover in the file carries the name of Project Gutenberg, and a changed book may not have that. */
  hasNamedCover: boolean;
  /** Only large books have a size. */
  megabytes: number;
  /** The address of the file, if the book is ready as a PDF. */
  pdf: string;
};

type Row = {
  text: string;
  title: string[];
  /** The writer, and the other names of the book. */
  author: string[];
  /** The title and the writer without spaces, for people who type "mobydick". */
  joined: string;
  language: string;
  marks: string;
  /** Goes from 0 for the most popular book to about 16. */
  rareness: number;
};

/** The columns are described in make-list.mjs. */
function readRow(text: string): FoundBook {
  const [id, title, author, language, marks, megabytes = '', pdf = '', cover = ''] =
    text.split('\t');
  return {
    id: pdf ? id : `gutenberg/${id}`,
    title,
    author,
    language,
    isEasy: marks.includes('+'),
    isFreeInUsaOnly: marks.includes('!'),
    cover: marks.includes('#') ? `./find/covers/${id}.webp` : cover,
    hasNamedCover: marks.includes('-'),
    megabytes: Number(megabytes),
    pdf,
  };
}

// ---- Searching

const maxResults = 40;
const maxBrowsed = 60;
/** A book gets these points when it does not fit well. The one with the fewest points comes first. */
const penalties = {
  halfWord: 2,
  typo: 3,
  /** Only the sound is the same. */
  sound: 5,
  /** The word is right, but another book has a similar one. */
  otherWord: 4,
  missingWord: 12,
  /** For a title with many more words than somebody has typed. */
  longTitle: 6,
  topic: 7,
  /** The app is for people who practise English, but the others can still be found. */
  otherLanguage: 5,
};
/** A book with so many more points than the best one is not shown. */
const maxDifference = 8;
/** A word that costs more than this is another word: nobody types "potter" and means "mother". */
const maxPenalty = 9;
/** Old books have misspelled words too, such as "Guliver". So a word in only a few books may be a typing error. */
const maxMisspelled = 3;

/** How many typing errors a word may have. */
function maxTypos(word: string): number {
  if (word.length < 4 || /^\d/.test(word)) return 0;
  if (word.length < 6) return 1;
  return word.length < 10 ? 2 : 3;
}

/** What a typed word can stand for: words of the list, with the points that each of them costs. */
type Meanings = Map<string, number>;

type Query = {
  /** `weight` is higher for a rare word, because it says more about the book. */
  words: { text: string; meanings: Meanings; weight: number }[];
  /** All words without spaces, if there are more than one. */
  phrase: string | null;
  /** The kind of books, if that is what the words are about. */
  wish: Wish | null;
};

/** A book that could be the right one. `score` is the penalty and how rare the book is. The lowest one comes first. */
type Candidate = { row: Row; penalty: number; score: number; hasAll: boolean };

export type Found = {
  books: FoundBook[];
  /** No book has all the words, so these are only close to them. */
  isOnlyClose: boolean;
};

export class BookList {
  private rows: Row[] = [];
  /** A rare book is in the files of several words. */
  private known = new Set<string>();
  /** Every word of the list: its sound, and how many books have it. */
  private vocabulary = new Map<string, { sound: string; count: number }>();
  private meanings = new Map<string, Meanings>();

  /** `rank` is the place of the first book among all books, when the most popular one is 0. */
  add(text: string, rank: number) {
    text.split('\n').forEach((row, index) => {
      if (!row || this.known.has(row)) return;
      this.known.add(row);
      const [, title, author, language, marks, , , , otherNames = ''] = row.split('\t');
      const titleWords = wordsOf(title);
      const authorWords = wordsOf(`${author} ${otherNames}`);
      this.rows.push({
        text: row,
        title: titleWords,
        author: authorWords,
        joined: `${titleWords.join('')} ${authorWords.join('')}`,
        language,
        marks,
        rareness: Math.log2(rank + index + 1),
      });
      for (const word of new Set([...titleWords, ...authorWords])) {
        const entry = this.vocabulary.get(word);
        if (entry) entry.count += 1;
        else this.vocabulary.set(word, { sound: soundOf(word), count: 1 });
      }
    });
    this.meanings.clear();
  }

  search(text: string): Found {
    const query = this.understand(text);
    const candidates: Candidate[] = [];
    for (const row of this.rows) {
      const candidate = compare(row, query);
      if (candidate) candidates.push(candidate);
    }
    const isOnlyClose = !candidates.some(({ hasAll }) => hasAll);
    const lowest = candidates.reduce((low, { penalty }) => Math.min(low, penalty), Infinity);
    const books = candidates
      .filter(({ penalty }) => penalty <= lowest + maxDifference)
      .sort((a, b) => a.score - b.score)
      .slice(0, maxResults)
      .map(({ row }) => readRow(row.text));
    return { books, isOnlyClose };
  }

  private understand(text: string): Query {
    const words = [...new Set(keyWords(text))];
    const meanings = words.map((word) => this.meaningsOf(word));
    words.forEach((word, index) => {
      // "wonder land" is one word in the title.
      const next = words[index + 1];
      if (!next || !this.vocabulary.has(word + next)) return;
      meanings[index] = new Map(meanings[index]).set(word + next, 1);
      meanings[index + 1] = new Map(meanings[index + 1]).set(word + next, 0);
    });
    const allWords = wordsOf(text);
    return {
      words: words.map((word, index) => ({
        text: word,
        meanings: meanings[index],
        weight: this.weightOf(word, meanings[index]),
      })),
      phrase: allWords.length > 1 ? allWords.join('') : null,
      wish: words.length > 0 ? wishOf(text) : null,
    };
  }

  /** The most popular books of a kind, for people who just look around. */
  browse(topic: string): FoundBook[] {
    // '#' means that the cover is in the app. Picture books (A) have theirs at another address, and textbooks (B) none.
    const isReadyAsPdf = topic === 'A' || topic === 'B';
    return this.rows
      .filter(({ language, marks }) => language === '' && !marks.includes('!'))
      .filter(({ marks }) => marks.includes(topic) && (isReadyAsPdf || marks.includes('#')))
      .slice(0, maxBrowsed)
      .map((row) => readRow(row.text));
  }

  /** These books in this order, as far as they are loaded. */
  pick(ids: number[]): FoundBook[] {
    return ids.flatMap((id) => {
      const row = this.rows.find(({ text }) => text.startsWith(`${id}\t`));
      return row ? [readRow(row.text)] : [];
    });
  }

  private weightOf(word: string, meanings: Meanings): number {
    let count = this.vocabulary.get(word)?.count ?? 0;
    if (count === 0) {
      for (const meaning of meanings.keys()) count += this.vocabulary.get(meaning)?.count ?? 0;
    }
    return Math.log2(2 + this.rows.length / (1 + count));
  }

  private meaningsOf(word: string): Meanings {
    const ready = this.meanings.get(word);
    if (ready) return ready;
    const meanings: Meanings = new Map();
    const bookCount = this.vocabulary.get(word)?.count ?? 0;
    const extra = bookCount > maxMisspelled ? penalties.otherWord : 0;
    const max = maxTypos(word);
    const sound = soundOf(word);
    for (const [known, { sound: knownSound }] of this.vocabulary) {
      if (known === word) meanings.set(known, 0);
      else if (known.startsWith(word) && word.length > 1) {
        meanings.set(known, penalties.halfWord);
      } else if (word.length > 2 && !isSmallWord(known)) {
        const typos = distance(word, known, max);
        const isSameSound = sound === knownSound;
        let penalty = Infinity;
        if (typos <= max) penalty = (typos * penalties.typo) / (isSameSound ? 2 : 1);
        else if (isSameSound && isClearSound(sound)) penalty = penalties.sound;
        if (penalty + extra <= maxPenalty) meanings.set(known, penalty + extra);
      }
    }
    this.meanings.set(word, meanings);
    return meanings;
  }

  /** The files with the rare books for these words, also when a word has a typing error. */
  filesFor(query: string): string[] {
    const files = new Set<string>();
    for (const word of keyWords(query)) {
      files.add(rareFile(startOf(word)));
      const meanings = [...this.meaningsOf(word)].sort((a, b) => a[1] - b[1]);
      const isKnown = meanings.length > 0 && meanings[0][1] <= penalties.halfWord;
      if (!isKnown)
        for (const [meaning] of meanings.slice(0, 2)) files.add(rareFile(startOf(meaning)));
    }
    return [...files].slice(0, 10);
  }
}

/** Returns null for a book that has too few of the words. */
function compare(row: Row, { words, phrase, wish }: Query): Candidate | null {
  let penalty = 0;
  let count = 0;
  let countInTitle = 0;
  let weight = 0;
  let allWeight = 0;
  for (const word of words) {
    allWeight += word.weight;
    const inTitle = bestOf(word.meanings, row.title);
    let best = Math.min(inTitle, bestOf(word.meanings, row.author));
    const isJoined = best > 1 && word.text.length > 5 && row.joined.includes(word.text);
    if (isJoined) best = 1;
    if (best === Infinity) {
      penalty += penalties.missingWord;
      continue;
    }
    penalty += best;
    count += 1;
    weight += word.weight;
    if (isJoined || inTitle === best) countInTitle += 1;
  }
  let hasAll = count === words.length;
  // Two wrong words that fit the same book are no accident. For a single one, few letters may be wrong.
  const isUnsure = words.length === 1 && penalty > words[0].text.length * 0.65;
  if (isUnsure) hasAll = false;

  // So "The Jungle Book" comes before "The Jungle".
  if (phrase && row.joined.includes(phrase)) penalty -= 3;
  // Somebody who types a name wants the books of this writer, and not those with long titles about them.
  const titleShare = Math.min(1, countInTitle / row.title.length);
  penalty += countInTitle > 0 ? penalties.longTitle * (1 - titleShare) : 1;

  const isWished = wish !== null && fitsWish(row, wish);
  if (isWished) {
    // Somebody who types "french books" wants to read French, and not about France.
    penalty = Math.min(penalty, wish.language ? 0 : penalties.topic);
    hasAll = true;
  }
  if (!isWished && !(weight > allWeight / 2)) return null;
  const isForeign = row.language !== '' && wish?.language !== row.language;
  const score = penalty + row.rareness + (isForeign ? penalties.otherLanguage : 0);
  return { row, penalty, score, hasAll };
}

function bestOf(meanings: Meanings, words: string[]): number {
  let best = Infinity;
  for (const word of words) best = Math.min(best, meanings.get(word) ?? Infinity);
  return best;
}

// ---- Loading

/**
 * So many books are in popular.txt, and a few rare ones for the philosophy shelves. The others are in the files of the
 * words in their title and name.
 */
export const popularCount = 3300;
const rareFileCount = 1000;

/** The first letters of a word decide in which file its books are. So half a word is enough to find them. */
export const startOf = (word: string) => word.slice(0, 4);

/** The file with the rare books that have a word with this start. Many starts share one file. */
export function rareFile(start: string): string {
  let number = 0;
  for (const letter of start) {
    number = (number * 31 + letter.codePointAt(0)!) % rareFileCount;
  }
  return `rare/${number}.txt`;
}

const list = new BookList();
const loading = new Map<string, Promise<void>>();

export const findFile = (path: string) => new URL(`./find/${path}`, document.baseURI).href;

async function addFile(name: string, rank: number) {
  const response = await fetch(findFile(name));
  if (!response.ok) throw new Error(`${name} answered ${response.status}`);
  list.add(await response.text(), rank);
}

function loadOnce(name: string, rank: number): Promise<void> {
  let file = loading.get(name);
  if (!file) {
    file = addFile(name, rank);
    loading.set(name, file);
    // After a failure the next call tries again.
    file.catch(() => loading.delete(name));
  }
  return file;
}

/** Loads the popular books, and the rare ones that have these words. */
export async function loadBooksFor(query: string): Promise<void> {
  await loadOnce('popular.txt', 0);
  await Promise.all(list.filesFor(query).map((name) => loadOnce(name, popularCount)));
}

export const searchBooks = (query: string) => list.search(query);
export const browseBooks = (topic: string) => list.browse(topic);

export type Shelf = { name: string; books: FoundBook[] };

/** Philosophy has several shelves. The books of any other kind are on one shelf without a name. */
export function shelvesOf(topic: string): Shelf[] {
  const shelves =
    topic === 'q'
      ? philosophy.map(({ name, books }) => ({ name, books: list.pick(books) }))
      : [{ name: '', books: list.browse(topic) }];
  return shelves.filter(({ books }) => books.length > 0);
}
