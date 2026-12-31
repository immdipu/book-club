/** The covers of the books that the app makes itself: the colour of the cloth, and of the drawing on it. */
const covers = [
  { cloth: '#5b2a86', drawing: '#b7e36b' },
  { cloth: '#0e5a54', drawing: '#ffb86b' },
  { cloth: '#1c3f94', drawing: '#ffd84a' },
  { cloth: '#e8456b', drawing: '#ffffff' },
  { cloth: '#13784b', drawing: '#8ff0b4' },
  { cloth: '#22272e', drawing: '#ff8a5c' },
];

/** The same book always has the same cover, in the list and on its first page. */
export const coverOf = (gutenbergId: number) => covers[gutenbergId % covers.length];

/** An open book, seen from the front: the left page and the right page. Y goes down, on a page of 288 × 453.6. */
export const openBookDrawing = {
  left: 'M144 391.6C118 371.6 78 365.6 46 371.6L46 277.6C78 271.6 118 277.6 144 297.6Z',
  right: 'M144 391.6C170 371.6 210 365.6 242 371.6L242 277.6C210 271.6 170 277.6 144 297.6Z',
};
