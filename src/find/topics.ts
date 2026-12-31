/**
 * Kinds of books that people can type instead of a title. `letter` stands for them in the list. `pattern` finds them in
 * the catalogue of Project Gutenberg. The others are set by make-list.mjs.
 */
export const topics = [
  // More than 80 points in the reading test of the catalogue.
  { letter: '+', words: 'easy simple beginner', pattern: null },
  { letter: 'A', words: 'picture children childrens kids story stories', pattern: null },
  { letter: 'B', words: 'textbook textbooks school study', pattern: null },
  { letter: 'a', words: 'adventure adventures', pattern: /category: adventure/ },
  { letter: 'b', words: 'biography biographies autobiography life', pattern: /category: biogra/ },
  { letter: 'c', words: 'children childrens kids', pattern: /category: children/ },
  { letter: 'd', words: 'drama plays theatre theater', pattern: /category: plays/ },
  { letter: 'e', words: 'detective crime mystery thriller murder', pattern: /category: crime/ },
  { letter: 'f', words: 'fairy tales folk', pattern: /fairy tale|folklore/ },
  { letter: 'g', words: 'grammar english language', pattern: /english language -- (grammar|text)/ },
  { letter: 'h', words: 'history historical', pattern: /category: histor/ },
  { letter: 'i', words: 'business money economics', pattern: /category: (business|economics)/ },
  { letter: 'j', words: 'art music painting', pattern: /category: (art|music|architecture)\b/ },
  { letter: 'k', words: 'cooking cook food recipes', pattern: /category: cooking/ },
  { letter: 'l', words: 'love story romance romantic', pattern: /category: romance|love stories/ },
  { letter: 'm', words: 'math maths mathematics', pattern: /category: mathematics/ },
  { letter: 'n', words: 'nature animals gardening', pattern: /category: nature/ },
  { letter: 'o', words: 'poetry poems poem', pattern: /category: poetry/ },
  { letter: 'p', words: 'psychology', pattern: /category: psychiatry/ },
  { letter: 'q', words: 'philosophy ethics', pattern: /category: philosophy/ },
  { letter: 'r', words: 'religion spirituality', pattern: /category: religion/ },
  { letter: 's', words: 'science physics chemistry biology', pattern: /category: science - / },
  { letter: 't', words: 'travel', pattern: /category: travel/ },
  { letter: 'u', words: 'funny humour humor comedy jokes', pattern: /category: humour/ },
  { letter: 'v', words: 'myths mythology legends', pattern: /category: mythology/ },
  { letter: 'w', words: 'horror ghost scary vampire', pattern: /horror|ghost stor|vampire|gothic/ },
  { letter: 'x', words: 'scifi science fiction fantasy', pattern: /category: science-fiction/ },
  { letter: 'y', words: 'short stories story', pattern: /category: short stories/ },
  { letter: 'z', words: 'war wars', pattern: /warfare|war stories/ },
];
