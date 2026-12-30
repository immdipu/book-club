// Public-domain books that come with the app. Sources: scripts/free-books/SOURCES.md
export type FreeBook = { id: string; title: string; author: string; level: string };

export const freeBooks: FreeBook[] = [
  { id: 'aesop', title: 'Aesop’s Fables', author: 'Aesop', level: 'Very short stories' },
  { id: 'magi', title: 'The Gift of the Magi', author: 'O. Henry', level: 'One short story' },
  { id: 'prince', title: 'The Happy Prince', author: 'Oscar Wilde', level: 'Five fairy tales' },
  { id: 'alice', title: 'Alice’s Adventures in Wonderland', author: 'Lewis Carroll', level: 'A short novel' },
  { id: 'oz', title: 'The Wonderful Wizard of Oz', author: 'L. Frank Baum', level: 'A novel' },
  { id: 'sherlock', title: 'The Adventures of Sherlock Holmes', author: 'Arthur Conan Doyle', level: 'Twelve mysteries' },
];

export const freeBookFile = (id: string) => new URL(`./books/${id}.pdf`, document.baseURI).href;
export const freeBookCover = (id: string) => new URL(`./books/${id}.jpg`, document.baseURI).href;
