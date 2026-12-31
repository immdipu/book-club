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
export const table = (turn: number, holder: string, reader = holder): Table => ({
  turn,
  holder,
  reader,
  page: 4,
  book: { ...book, id: `by-${holder}` },
  blocked: {},
});
