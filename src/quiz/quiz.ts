// The word quiz: everyone gets the same sentence with a gap at the same moment. Whoever has the turn asks the questions
// and counts. Only positions in the book are sent, so nobody can put other text on the screens of the others.
import { pageText } from '../book/currentBook.ts';
import type { SavedWord } from '../book/storage.ts';
import type { PageText } from '../pdf/pageText.ts';
import type { Question, Quiz, QuizNews, Spot } from '../room/messages.ts';
import {
  isBlocked,
  isHost,
  isMyTurn,
  isSelfBlocked,
  otherReaders,
  readerOf,
} from '../room/permissions.ts';
import { setQuizReceiver } from '../room/receive.ts';
import { sendQuiz } from '../room/table.ts';
import { takeTurn } from '../room/turns.ts';
import { get, type OpenBook, set, showNotice, type State, useApp } from '../state.ts';
import { stopVoice } from '../voice/listening.ts';
import { coreOf, findWord, makeQuestion, questionsOn, shuffled } from './questions.ts';

const questionCount = 5;
/** Enough to read the sentence twice in a language that one is still learning. */
export const questionTime = 30_000;

const isAlone = (state: State) => !state.together || otherReaders(state).length === 0;

/** The host can take the turn at any time, so they can also start a quiz at any time. */
export const canStartQuiz = (state: State) =>
  state.book !== null && (isAlone(state) || isMyTurn(state) || isHost(state));

/** Outside a room there is no id, so any fixed name will do. */
export const playerId = ({ me }: Pick<State, 'me'>) => me?.id ?? 'me';

/** Everyone who can answer right now. */
export function playersOf(state: State): string[] {
  const others = otherReaders(state).filter(
    (id) => !isBlocked(state, id) && !state.others[id].away,
  );
  return [playerId(state), ...(state.together ? others : [])];
}

export const isQuizOpen = (state: State) =>
  state.quiz !== null && state.quiz.id !== state.closedQuizId && !isSelfBlocked(state);

const wait = (time: number) => new Promise((resolve) => setTimeout(resolve, time));

/** The text of a page, or null when this device would have to wait for it. */
async function textAt(book: OpenBook, page: number): Promise<PageText | null> {
  if (page < 0 || page >= book.pageCount) return null;
  if (book.pages.kind === 'sent' && !book.pages.remote.hasText(page)) return null;
  return pageText(book, page).catch(() => null);
}

/** Where the last words stand that this person looked up. */
async function lookedUpSpots(book: OpenBook, words: SavedWord[]): Promise<Spot[]> {
  const spots = words.slice(0, 10).map(async ({ page, at, word }) => {
    if (at !== undefined) return { page, word: at };
    const text = await textAt(book, page);
    return { page, word: text ? findWord(text, word) : -1 };
  });
  return (await Promise.all(spots)).filter((spot) => spot.word >= 0);
}

/** The words that the others looked up, or null when nobody asked for them. */
let receivedSpots: Spot[] | null = null;
let spotsSentAt = -Infinity;

async function findQuestions(book: OpenBook): Promise<Question[]> {
  const { page, words } = get();
  const ownSpots = await lookedUpSpots(book, words);
  receivedSpots = [];
  if (!isAlone(get())) {
    sendQuiz({ type: 'lookedUp', words: null });
    await wait(700);
  }
  const spots = shuffled([...ownSpots, ...receivedSpots]);
  receivedSpots = null;

  const found: Question[] = [];
  const answers = new Set<string>();
  const add = (question: Question | null, text: PageText) => {
    if (!question || found.length === questionCount) return;
    const answer = coreOf(text.words, question.gap).toLowerCase();
    const isSameSentence = found.some(
      (other) =>
        other.page === question.page && question.gap >= other.from && question.gap <= other.to,
    );
    if (isSameSentence || answers.has(answer)) return;
    answers.add(answer);
    found.push(question);
  };
  for (const spot of spots) {
    const text = await textAt(book, spot.page);
    if (text) add(makeQuestion(text, spot.page, spot.word), text);
  }
  // Fill up with words from the pages just read. At the start of a book there are none, so the next pages count too.
  for (const nearbyPage of [page, page - 1, page - 2, page - 3, page + 1, page + 2]) {
    if (found.length === questionCount) break;
    const text = await textAt(book, nearbyPage);
    if (!text) continue;
    for (const question of questionsOn(text, nearbyPage)) add(question, text);
  }
  return shuffled(found);
}

let questions: Question[] = [];
let revealTimer: ReturnType<typeof setTimeout> | undefined;
/** Everyone has answered, and the right word is about to be shown. */
let isRevealing = false;
let isPreparing = false;

export async function startQuiz() {
  const { book } = get();
  if (!book || !canStartQuiz(get()) || isPreparing) return;
  if (!isAlone(get()) && !isMyTurn(get())) takeTurn();
  stopVoice();
  set({ sheet: null, held: null, openWord: null });
  isPreparing = true;
  const found = await findQuestions(book).finally(() => (isPreparing = false));
  if (get().book !== book || !canStartQuiz(get())) return;
  if (found.length < 2) {
    showNotice('There are not enough words here for a quiz.');
    return;
  }
  questions = found;
  set({ isLeadingQuiz: true });
  ask({
    id: Math.random().toString(36).slice(2, 12),
    count: found.length,
    right: {},
    isOver: false,
    number: 0,
    question: found[0],
    isShown: false,
    answers: {},
  });
}

/** Shows the quiz here and sends it to everyone. */
function publish(quiz: Quiz) {
  takeQuiz(quiz);
  sendQuiz({ type: 'quiz', quiz });
}

function ask(quiz: Quiz) {
  clearTimeout(revealTimer);
  revealTimer = undefined;
  isRevealing = false;
  publish(quiz);
  startRevealTimer();
}

/** The time is limited only when people wait for each other. */
function startRevealTimer() {
  if (revealTimer === undefined && playersOf(get()).length > 1) {
    revealTimer = setTimeout(reveal, questionTime);
  }
}

const isAsking = ({ isLeadingQuiz, quiz }: State) =>
  isLeadingQuiz && quiz !== null && !quiz.isShown && !quiz.isOver;

function revealWhenAllAnswered() {
  const state = get();
  if (!isAsking(state) || isRevealing) return;
  if (!playersOf(state).every((id) => id in state.answered)) return;
  isRevealing = true;
  clearTimeout(revealTimer);
  // Long enough for the last person to see their own choice first.
  revealTimer = setTimeout(reveal, 450);
}

function reveal() {
  const { quiz, answered } = get();
  if (!quiz || !isAsking(get())) return;
  const { choices, gap } = quiz.question;
  const answers: Quiz['answers'] = {};
  const right = { ...quiz.right };
  for (const [id, choice] of Object.entries(answered)) {
    if (choice === null) continue;
    answers[id] = choice;
    right[id] = (right[id] ?? 0) + (choices[choice] === gap ? 1 : 0);
  }
  publish({ ...quiz, isShown: true, answers, right });
}

export function nextQuestion() {
  const { quiz, isLeadingQuiz } = get();
  if (!quiz?.isShown || !isLeadingQuiz) return;
  const number = quiz.number + 1;
  if (number === quiz.count) publish({ ...quiz, isOver: true });
  else ask({ ...quiz, number, question: questions[number], isShown: false, answers: {} });
}

/** Whoever asks the questions ends the quiz for everyone, but the others can still look at a result. */
export function closeQuiz() {
  const { quiz, isLeadingQuiz } = get();
  if (!quiz) return;
  if (isLeadingQuiz) {
    clearTimeout(revealTimer);
    set({ isLeadingQuiz: false });
    takeQuiz(null);
    if (!quiz.isOver) sendQuiz({ type: 'quiz', quiz: null });
    return;
  }
  if (quiz.isOver) {
    takeQuiz(null);
    return;
  }
  set({ closedQuizId: quiz.id });
  sendQuiz({ type: 'choice', quiz: quiz.id, number: quiz.number, choice: null });
}

let forgetTimer: ReturnType<typeof setTimeout>;

function takeQuiz(quiz: Quiz | null) {
  const { quiz: before, answered, missed, me, closedQuizId } = get();
  const isNewQuiz = quiz?.id !== before?.id;
  const isNewQuestion = isNewQuiz || quiz?.number !== before?.number;
  const wasShown = !isNewQuestion && before?.isShown;
  const missedBefore = isNewQuiz ? [] : missed;
  const hasJustMissed =
    quiz?.isShown &&
    !quiz.isOver &&
    !wasShown &&
    quiz.question.choices[quiz.answers[playerId({ me })]] !== quiz.question.gap;
  set({
    quiz,
    answered: isNewQuestion ? {} : answered,
    missed: hasJustMissed ? [...missedBefore, quiz.question] : missedBefore,
  });
  clearTimeout(forgetTimer);
  if (!quiz || get().isLeadingQuiz) return;
  // The app of whoever asks may have restarted in the middle of a question.
  if (!quiz.isShown) forgetTimer = setTimeout(() => takeQuiz(null), questionTime + 15_000);
  // Say again that this person closed the quiz, so nobody waits for their answer.
  if (isNewQuestion && quiz.id === closedQuizId) {
    sendQuiz({ type: 'choice', quiz: quiz.id, number: quiz.number, choice: null });
  }
}

export function answer(choice: number) {
  const state = get();
  const { quiz, answered } = state;
  const ownId = playerId(state);
  if (!quiz || quiz.isShown || ownId in answered) return;
  set({ answered: { ...answered, [ownId]: choice } });
  sendQuiz({ type: 'choice', quiz: quiz.id, number: quiz.number, choice });
  revealWhenAllAnswered();
}

async function receive(from: string, news: QuizNews) {
  const state = get();
  const { quiz, answered, book, words } = state;
  const isReader = from === readerOf(state);
  switch (news.type) {
    case 'quiz': {
      // The result stays on the screen after the quiz has ended.
      const isEndAfterResult = news.quiz === null && quiz?.isOver;
      if (isReader && !isEndAfterResult) takeQuiz(news.quiz);
      return;
    }
    case 'choice':
      if (!otherReaders(state).includes(from) || from in answered) return;
      if (news.quiz !== quiz?.id || news.number !== quiz.number || quiz.isShown) return;
      set({ answered: { ...answered, [from]: news.choice } });
      revealWhenAllAnswered();
      return;
    case 'lookedUp':
      if (news.words !== null) {
        if (otherReaders(state).includes(from)) receivedSpots?.push(...news.words);
        return;
      }
      if (!isReader || !book || performance.now() - spotsSentAt < 3000) return;
      spotsSentAt = performance.now();
      sendQuiz({ type: 'lookedUp', words: await lookedUpSpots(book, words) }, [from]);
  }
}

/** Sends the quiz to someone who has just joined, or whose app has restarted. */
function welcome(id: string) {
  const { quiz, isLeadingQuiz } = get();
  if (!isLeadingQuiz) return;
  sendQuiz({ type: 'quiz', quiz }, [id]);
  if (isAsking(get())) startRevealTimer();
}

export function startQuizzing() {
  setQuizReceiver(receive, welcome);
  useApp.subscribe((state, before) => {
    if (!state.quiz) return;
    const hasChangedBook = state.book !== before.book;
    if (state.isLeadingQuiz) {
      if (hasChangedBook || !(isAlone(state) || isMyTurn(state))) {
        closeQuiz();
      } else if (state.others !== before.others || state.people !== before.people) {
        // The last person without an answer may have left.
        revealWhenAllAnswered();
      }
      return;
    }
    const hasLostReader =
      !state.together || (readerOf(state) !== readerOf(before) && !state.quiz.isOver);
    // If before.isLeadingQuiz is set, closeQuiz() is running and removes the quiz itself.
    if (!before.isLeadingQuiz && (hasChangedBook || hasLostReader)) takeQuiz(null);
  });
}
