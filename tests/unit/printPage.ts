import { buildPageText, type TextPiece } from '../../src/pdf/buildPageText.ts';

/** A piece of text the way pdf.js gives it. Every letter is 5 wide. */
export const piece = (
  str: string,
  x: number,
  baseline: number,
  { size = 10, ...more }: Partial<TextPiece> & { size?: number } = {},
): TextPiece => ({
  str,
  matrix: [size, 0, 0, size, x, baseline],
  width: str.length * 5,
  font: 'serif',
  endsLine: true,
  ...more,
});

/** The text of a page of 400 x 600 with these pieces on it. */
export const page = (...pieces: TextPiece[]) =>
  buildPageText(pieces, 400, 600, (text) => text.length);
