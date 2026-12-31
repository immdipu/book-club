/** Signs that Chatterbox does not know, and what it reads instead. */
const signs: [RegExp, string][] = [
  [/[“”«»„]/g, '"'],
  [/[‘’]/g, "'"],
  [/…/g, ', '],
  [/:/g, ','],
  [/[—–]/g, '-'],
  [/\s+/g, ' '],
  [/ ,/g, ','],
];

/** Chatterbox laughs where it finds this. */
const laugh = '[laugh]';
/** “Ha! ha!” and “Hahaha!” */
const writtenLaugh = /\b(?:(?:ha){2,}\b|ha\b[,.!\s-]+ha\b)(?:[,.!\s-]+ha\b)*[,.!]*\s*/i;
/** “How queer!” he laughed. */
const saidWithLaugh = /("\s+(?:[\w'-]+\s+){0,4}(?:laughed|laughing|giggled|chuckled)\b)/;

/** Prepares a sentence for Chatterbox, and tells it where the people in the book laugh. */
export function textForChatterbox(sentence: string): string {
  let text = sentence.trim();
  for (const [sign, replacement] of signs) text = text.replace(sign, replacement);
  // One laugh in a sentence is enough. With two of them it goes on for 20 seconds.
  if (saidWithLaugh.test(text)) text = text.replace(saidWithLaugh, ` ${laugh}$1`);
  else text = text.replace(writtenLaugh, `${laugh} `).replace('] "', ']"');
  text = text.trim();
  text = text.charAt(0).toUpperCase() + text.slice(1);
  // It was trained with one of these signs at the end of every text.
  return /[.!?,-]$/.test(text) ? text : `${text}.`;
}
