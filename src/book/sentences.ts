// Cuts a page into pieces that a voice can read aloud one after another.
import { textBetween, type PageText } from './pageText.ts';

export type Sentence = { from: number; to: number };

const lastMark = /[.!?…。！？؟।]["'”’»)\]]*$/u;
/** "Mr." and the first letter of a name do not end a sentence. */
const shortName = /^["'“‘(]*(Mr|Mrs|Ms|Dr|St|Prof|Sr|Jr|\p{Lu})\.$/u;
/** “Why?” asked the boy. That is one sentence. */
const goesOn = /^\p{Ll}/u;
const pause = /[,;:—、，；]["'”’»)\]]*$/u;

// Some voices give up after 15 seconds, so nothing longer is ever said in one go.
const longEnough = 150;
const longest = 240;

export function sentencesOf({ words, paragraphs }: PageText): Sentence[] {
  const sentences: Sentence[] = [];
  for (const { from: first, to: last, kind } of paragraphs) {
    if (kind === 'page number') continue;
    let from = first;
    let length = 0;
    for (let index = first; index <= last; index += 1) {
      const { text, glued } = words[index];
      // One letter of Chinese or Japanese takes about as long to say as three of ours.
      length += glued ? text.length * 3 : text.length + 1;
      const isEnd =
        lastMark.test(text) && !shortName.test(text) && !goesOn.test(words[index + 1]?.text ?? '');
      const isBreath = length > longest || (length > longEnough && pause.test(text));
      if (!isEnd && !isBreath && index < last) continue;
      // Stars and lines between two chapters have no sound.
      if (/[\p{L}\p{N}]/u.test(textBetween(words, from, index)))
        sentences.push({ from, to: index });
      from = index + 1;
      length = 0;
    }
  }
  return sentences;
}
