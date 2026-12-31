import { useEffect, useState } from 'react';
import { pageText } from '../../book/currentBook.ts';
import type { PageText } from '../../pdf/pageText.ts';
import type { OpenBook } from '../../state.ts';

export function usePageText(book: OpenBook, page: number): PageText | null {
  const [text, setText] = useState<PageText | null>(null);
  useEffect(() => {
    let isCurrent = true;
    setText(null);
    pageText(book, page).then(
      (loaded) => isCurrent && setText(loaded),
      () =>
        isCurrent && setText({ width: book.width, height: book.height, words: [], paragraphs: [] }),
    );
    return () => {
      isCurrent = false;
    };
  }, [book, page]);
  return text;
}
