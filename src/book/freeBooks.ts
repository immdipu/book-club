/** `coverColor` is the colour of the cover, shown while its picture loads. */
export type FreeBook = {
  id: string;
  title: string;
  author: string;
  level: string;
  coverColor: string;
};

// Public-domain books that come with the app. Sources: scripts/free-books/SOURCES.md
export const freeBooks: FreeBook[] = [
  {
    id: 'aesop',
    title: 'Aesop’s Fables',
    author: 'Aesop',
    level: 'Very short stories',
    coverColor: '#5b2a86',
  },
  {
    id: 'magi',
    title: 'The Gift of the Magi',
    author: 'O. Henry',
    level: 'One short story',
    coverColor: '#0e5a54',
  },
  {
    id: 'prince',
    title: 'The Happy Prince',
    author: 'Oscar Wilde',
    level: 'Five fairy tales',
    coverColor: '#1c3f94',
  },
  {
    id: 'alice',
    title: 'Alice’s Adventures in Wonderland',
    author: 'Lewis Carroll',
    level: 'A short novel',
    coverColor: '#e8456b',
  },
  {
    id: 'oz',
    title: 'The Wonderful Wizard of Oz',
    author: 'L. Frank Baum',
    level: 'A novel',
    coverColor: '#13784b',
  },
  {
    id: 'sherlock',
    title: 'The Adventures of Sherlock Holmes',
    author: 'Arthur Conan Doyle',
    level: 'Twelve mysteries',
    coverColor: '#22272e',
  },
];

export const freeBookFile = (id: string) => new URL(`./books/${id}.pdf`, document.baseURI).href;
export const freeBookCover = (id: string) => new URL(`./books/${id}.jpg`, document.baseURI).href;
