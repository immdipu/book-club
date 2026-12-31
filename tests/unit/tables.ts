import type { SharedBook, Table } from '../../src/room/messages.ts';

export const book: SharedBook = {
  id: 'b1',
  key: 'k',
  title: 'T',
  pageCount: 90,
  width: 300,
  height: 500,
  free: null,
  chapters: [],
};

export const table: Table = { version: 1, book, control: ['minh'], place: { page: 4, number: 2 } };
