import type { Finger, Mark, Mood } from '../room/messages.ts';

/** What people can say about a line without interrupting whoever is reading. */
export const moods: { mood: Mood; emoji: string; name: string }[] = [
  { mood: 'love', emoji: '❤️', name: 'I love this' },
  { mood: 'funny', emoji: '😂', name: 'This is funny' },
  { mood: 'lost', emoji: '❓', name: 'I don’t understand' },
];

/** What to show beside a line. The margin has room for two feelings, or for one and how many people share it. */
export function moodLabel(marks: Mark[]): string {
  const countOf = (mood: Mood) => marks.filter((mark) => mark.mood === mood).length;
  const shown = moods.filter(({ mood }) => countOf(mood) > 0).sort((one, two) => countOf(two.mood) - countOf(one.mood));
  if (shown.length === 1 && marks.length > 1) return `${shown[0].emoji}${marks.length}`;
  return shown.slice(0, 2).map(({ emoji }) => emoji).join('');
}

/** What this person feels about the words they point at. */
export const moodOf = (marks: Mark[], id: string, { from, to }: Finger) =>
  moodLabel(marks.filter((mark) => mark.mood && mark.by === id && mark.from === from && mark.to === to));

export const emojiOf = (mood: Mood) => moods.find((one) => one.mood === mood)!.emoji;
