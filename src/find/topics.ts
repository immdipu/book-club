// People do not always know a title. They also type a wish, such as "easy love stories" or "french books".
import { keyWords } from './words.ts';

/**
 * Kinds of books that people can type instead of a title. `letter` stands for them in the list. `pattern` finds them in
 * the catalogue of Project Gutenberg. The others are set by make-list.mjs.
 */
export const topics = [
  // More than 80 points in the reading test of the catalogue.
  { letter: '+', words: 'easy simple beginner beginners level', pattern: null },
  {
    letter: 'A',
    words:
      'picture pictures children childrens child kids kid story stories small young illustrated',
    pattern: null,
  },
  { letter: 'B', words: 'textbook textbooks school study student students', pattern: null },
  { letter: 'a', words: 'adventure adventures story stories', pattern: /category: adventure/ },
  {
    letter: 'b',
    words: 'biography biographies autobiography life people',
    pattern: /category: biogra/,
  },
  {
    letter: 'c',
    words: 'children childrens child kids kid small young story stories',
    pattern: /category: children/,
  },
  { letter: 'd', words: 'drama dramas play plays theatre theater', pattern: /category: plays/ },
  {
    letter: 'e',
    words: 'detective crime mystery mysteries thriller murder police story stories',
    pattern: /category: crime/,
  },
  { letter: 'f', words: 'fairy tale tales folk story stories', pattern: /fairy tale|folklore/ },
  {
    letter: 'g',
    words: 'grammar language learn learning',
    pattern: /english language -- (grammar|text)/,
  },
  { letter: 'h', words: 'history historical', pattern: /category: histor/ },
  { letter: 'i', words: 'business money economics', pattern: /category: (business|economics)/ },
  {
    letter: 'I',
    words: 'india indian hindu hinduism',
    pattern: /\bindia\b|hindu|sanskrit|vedanta|upanishads|yoga/,
  },
  { letter: 'j', words: 'art music painting', pattern: /category: (art|music|architecture)\b/ },
  { letter: 'k', words: 'cooking cook food recipes', pattern: /category: cooking/ },
  {
    letter: 'l',
    words: 'love story stories romance romances romantic',
    pattern: /category: romance|love stories/,
  },
  { letter: 'm', words: 'math maths mathematics', pattern: /category: mathematics/ },
  { letter: 'n', words: 'nature animals gardening', pattern: /category: nature/ },
  { letter: 'o', words: 'poetry poems poem', pattern: /category: poetry/ },
  { letter: 'p', words: 'psychology mind self help improvement', pattern: /category: psychiatry/ },
  {
    letter: 'q',
    words: 'philosophy philosopher philosophers ethics',
    pattern: /category: philosophy/,
  },
  {
    letter: 'r',
    words: 'religion religious spirituality spiritual',
    pattern: /category: religion/,
  },
  { letter: 's', words: 'science physics chemistry biology', pattern: /category: science - / },
  { letter: 't', words: 'travel', pattern: /category: travel/ },
  {
    letter: 'u',
    words: 'funny humour humor comedy comedies jokes story stories',
    pattern: /category: humour/,
  },
  { letter: 'v', words: 'myths mythology legends', pattern: /category: mythology/ },
  {
    letter: 'w',
    words: 'horror ghost ghosts scary vampire vampires story stories',
    pattern: /horror|ghost stor|vampire|gothic/,
  },
  {
    letter: 'x',
    words: 'scifi sci fi science fiction fantasy story stories',
    pattern: /category: science-fiction/,
  },
  { letter: 'y', words: 'short stories story', pattern: /category: short stories/ },
  { letter: 'z', words: 'war wars story stories', pattern: /warfare|war stories/ },
];

/** The languages of the books in the list. */
const languages = 'en fr de fi es it nl pt hu sv el eo la da tl ca pl no cs ru cy is'.split(' ');
/** Every name of a language in English and in the language itself: "german" and "deutsch" are both "de". */
const languageNames = new Map(
  languages.flatMap((code) =>
    ['en', code].map((reader) => [
      keyWords(new Intl.DisplayNames([reader], { type: 'language' }).of(code) ?? code)[0],
      code,
    ]),
  ),
);

export type Wish = {
  language: string | null;
  /** For every word the letters of its topics. A book needs one of them for each word. */
  topics: string[];
};

/** Returns null if a word is not about a kind of book, because then it belongs to a title or a name. */
export function wishOf(query: string): Wish | null {
  const wish: Wish = { language: null, topics: [] };
  for (const word of keyWords(query)) {
    const isHalfOf = (name: string) => word.length > 3 && name.startsWith(word);
    const letters = topics
      .filter((topic) => topic.words.split(' ').some((name) => name === word || isHalfOf(name)))
      .map((topic) => topic.letter);
    const language = languageNames.get(word);
    if (letters.length > 0) wish.topics.push(letters.join(''));
    else if (language) wish.language = language === 'en' ? '' : language;
    else return null;
  }
  return wish;
}

export const fitsWish = (book: { language: string; marks: string }, wish: Wish) =>
  (wish.language === null || wish.language === book.language) &&
  wish.topics.every((letters) => [...letters].some((letter) => book.marks.includes(letter)));
