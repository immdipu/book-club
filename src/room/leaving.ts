import { closeBook } from '../book/currentBook.ts';
import { get, set, showNotice } from '../state.ts';
import { joinTable, joinWith, leaveTable, putOnTable } from './opening.ts';
import {
  canChangeBook,
  canJoin,
  companions,
  isMyTurn,
  isSelfBlocked,
  othersNeedMyPages,
} from './permissions.ts';
import { sendPresence, setTable } from './table.ts';
import { takeTurn } from './turns.ts';

function askBeforeStopping(stop: () => void) {
  if (othersNeedMyPages(get())) set({ stopQuestion: stop, sheet: null });
  else stop();
}

/** Goes back to the start screen. */
export function leaveBook() {
  askBeforeStopping(() => {
    leaveTable();
    closeBook();
    sendPresence();
  });
}

/** Keeps the book open, but only on this device. */
export function readAlone() {
  askBeforeStopping(() => {
    const hadTurn = isMyTurn(get());
    leaveTable();
    sendPresence();
    const turn = get().table?.turn;
    showNotice('You read alone now.', undefined, () => {
      readTogether();
      // Take the turn back, unless the table has changed since.
      if (hadTurn && get().together && get().table?.turn === turn) takeTurn();
    });
  });
}

/** The owner of the room ends a book that somebody else opened. */
export function closeForEveryone() {
  const { together } = get();
  // The holder stays the same, so their app knows that its own book was closed.
  setTable({ book: null });
  if (together) closeBook();
  sendPresence();
}

/** Ends reading alone: joins the room's book, or shares this one when nobody else is reading. */
export function readTogether() {
  const state = get();
  const { book, table } = state;
  if (book?.pages.kind !== 'here') return;
  set({ notice: null });
  if (companions(state).length === 0 || !canJoin(state)) {
    if (canChangeBook(state)) putOnTable(book);
    else if (!isSelfBlocked(state)) set({ offer: book.key });
  } else if (table?.book?.key === book.key) {
    joinWith(book);
  } else {
    void joinTable();
  }
  sendPresence();
}
