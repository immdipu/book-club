import { type PageText, textBetween } from './pageText.ts';

export type Sentence = { from: number; to: number };

const endMark = /[.!?…。！？؟।]["'”’»)\]]*$/u;
/** "Mr." and the first letter of a name do not end a sentence. */
const abbreviation = /^["'“‘(]*(Mr|Mrs|Ms|Dr|St|Prof|Sr|Jr|\p{Lu})\.$/u;
/** “Why?” asked the boy. That is one sentence. */
const lowercaseStart = /^\p{Ll}/u;
const pauseMark = /[,;:—、，；]["'”’»)\]]*$/u;

// Some voices stop after 15 seconds, so long sentences are cut, at a pause if there is one.
const pauseLength = 150;
const maxLength = 240;

/** Cuts a page into sentences for reading aloud. */
export function sentencesOf({ words, paragraphs }: PageText): Sentence[] {
  const sentences: Sentence[] = [];
  for (const paragraph of paragraphs) {
    if (paragraph.kind === 'page number') continue;
    let from = paragraph.from;
    let length = 0;
    for (let index = paragraph.from; index <= paragraph.to; index += 1) {
      const { text, glued } = words[index];
      // One Chinese or Japanese letter takes about as long to say as three Latin ones.
      length += glued ? text.length * 3 : text.length + 1;
      const isEnd =
        endMark.test(text) &&
        !abbreviation.test(text) &&
        !lowercaseStart.test(words[index + 1]?.text ?? '');
      const isTooLong = length > maxLength || (length > pauseLength && pauseMark.test(text));
      if (!isEnd && !isTooLong && index < paragraph.to) continue;
      // Stars and lines between two chapters have no sound.
      if (/[\p{L}\p{N}]/u.test(textBetween(words, from, index))) {
        sentences.push({ from, to: index });
      }
      from = index + 1;
      length = 0;
    }
  }
  return sentences;
}
