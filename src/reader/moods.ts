import type { Finger, Mark, Mood } from '../room/messages.ts';

/** Reactions to a line, which do not interrupt whoever is reading. */
export const moods: { mood: Mood; emoji: string; name: string }[] = [
  { mood: 'love', emoji: '❤️', name: 'I love this' },
  { mood: 'funny', emoji: '😂', name: 'This is funny' },
  { mood: 'lost', emoji: '❓', name: 'I don’t understand' },
];

/** The label beside a line. The margin has room for two emojis, or for one with a count. */
export function moodLabel(marks: Mark[]): string {
  const countOf = (mood: Mood) =>
    new Set(marks.filter((mark) => mark.mood === mood).map((mark) => mark.by)).size;
  const shown = moods
    .map(({ mood, emoji }) => ({ mood, emoji, count: countOf(mood) }))
    .filter(({ count }) => count > 0)
    // With equal counts "lost" comes first, because that person needs an answer.
    .sort((a, b) => b.count - a.count || Number(b.mood === 'lost') - Number(a.mood === 'lost'));
  if (shown.length === 1 && shown[0].count > 1) return `${shown[0].emoji}${shown[0].count}`;
  return shown
    .slice(0, 2)
    .map(({ emoji }) => emoji)
    .join('');
}

/** The reactions of one person to the words they point at. */
export const moodOf = (marks: Mark[], id: string, { from, to }: Finger) =>
  moodLabel(
    marks.filter((mark) => mark.mood && mark.by === id && mark.from === from && mark.to === to),
  );

export const emojiOf = (mood: Mood) => moods.find((item) => item.mood === mood)!.emoji;
