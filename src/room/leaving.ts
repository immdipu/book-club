import { closeBook } from '../book/currentBook.ts';
import { joinTable, joinWith, leaveTable, putOnTable } from './opening.ts';
import {
  isSelfBlocked,
  canJoin,
  companions,
  isMyTurn,
  canChangeBook,
  othersNeedMyPages,
} from './permissions.ts';
import { setTable, sendPresence } from './table.ts';
import { takeTurn } from './turns.ts';
import { get, set, showNotice } from '../state.ts';

// ---- Leaving ----

function askBeforeStopping(stop: () => void) {
  if (othersNeedMyPages(get())) set({ stopQuestion: stop, sheet: null });
  else stop();
}

/** Back to the books. */
export function leaveBook() {
  askBeforeStopping(() => {
    leaveTable();
    closeBook();
    sendPresence();
  });
}

/** Keep reading this book, but only on my own screen. */
export function readAlone() {
  askBeforeStopping(() => {
    const hadTurn = isMyTurn(get());
    leaveTable();
    sendPresence();
    const turn = get().table?.turn;
    showNotice('You read alone now.', undefined, () => {
      readTogether();
      // Unless somebody has given the turn to another person since.
      if (hadTurn && get().together && get().table?.turn === turn) takeTurn();
    });
  });
}

/** The owner of the room ends a book that somebody else opened. */
export function closeForEveryone() {
  const { together } = get();
  // The table keeps the holder's name. From this their app knows that it means their book.
  setTable({ book: null });
  if (together) closeBook();
  sendPresence();
}

/** Back from reading alone: to the room's book, or with my book when nobody else is reading. */
export function readTogether() {
  const state = get();
  const { book, table } = state;
  if (book?.pages.kind !== 'here') return;
  set({ notice: null });
  if (companions(state).length === 0 || !canJoin(state)) {
    if (canChangeBook(state)) putOnTable(book);
    else if (!isSelfBlocked(state)) set({ offer: book.key });
  } else if (table?.book?.key === book.key) joinWith(book);
  else void joinTable();
  sendPresence();
}
