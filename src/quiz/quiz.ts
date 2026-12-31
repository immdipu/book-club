// The word quiz: everyone gets the same sentence with a gap at the same moment. Whoever has the turn asks the questions
// and counts. Only places in the book are sent, so nobody can put anything else on the others' screens.
import { pageText } from '../book/currentBook.ts';
import type { SavedWord } from '../book/storage.ts';
import type { PageText } from '../pdf/pageText.ts';
import { coreOf, findWord, makeQuestion, questionsOn, shuffled } from './questions.ts';
import type { Question, Quiz, QuizNews, Spot } from '../room/messages.ts';
import {
  isSelfBlocked,
  companions,
  isBlocked,
  isHost,
  isMyTurn,
  readerOf,
} from '../room/permissions.ts';
import { setQuizReceiver } from '../room/receive.ts';
import { sendQuiz } from '../room/table.ts';
import { takeTurn } from '../room/turns.ts';
import { get, type OpenBook, set, showNotice, type State, useApp } from '../state.ts';
import { stopVoice } from '../voice/listening.ts';

const questionCount = 5;
/** Enough to read the sentence twice in a language that one is still learning. */
export const questionTime = 30_000;

const isAlone = (state: State) => !state.together || companions(state).length === 0;
/** Whoever has the turn. The host may take the turn at any time, and so also start a quiz. */
export const canStartQuiz = (state: State) =>
  state.book !== null && (isAlone(state) || isMyTurn(state) || isHost(state));

/** Without a room nobody has told me my name. */
export const myName = ({ me }: Pick<State, 'me'>) => me?.id ?? 'me';

/** Everybody who can answer right now. */
export function playersOf(state: State): string[] {
  const others = companions(state).filter((id) => !isBlocked(state, id) && !state.others[id].away);
  return [myName(state), ...(state.together ? others : [])];
}

export const isQuizOpen = (state: State) =>
  state.quiz !== null && state.quiz.id !== state.closedQuiz && !isSelfBlocked(state);

const wait = (time: number) => new Promise((resolve) => setTimeout(resolve, time));

// ---- Finding questions ----

/** The words of a page, if this device can have them at once. */
async function textAt(book: OpenBook, page: number): Promise<PageText | null> {
  if (page < 0 || page >= book.pageCount) return null;
  if (book.pages.kind === 'sent' && !book.pages.remote.knows(page)) return null;
  return pageText(book, page).catch(() => null);
}

/** Where the words stand that I looked up last. */
async function mySpots(book: OpenBook, words: SavedWord[]): Promise<Spot[]> {
  const spots = words.slice(0, 10).map(async ({ page, at, word }) => {
    if (at !== undefined) return { page, word: at };
    const text = await textAt(book, page);
    return { page, word: text ? findWord(text, word) : -1 };
  });
  return (await Promise.all(spots)).filter((spot) => spot.word >= 0);
}

/** What the others looked up, while I collect it. */
let heard: Spot[] | null = null;
let toldWordsAt = -Infinity;

async function findQuestions(book: OpenBook): Promise<Question[]> {
  const { page, words } = get();
  const mine = await mySpots(book, words);
  heard = [];
  if (!isAlone(get())) {
    sendQuiz({ type: 'lookedUp', words: null });
    await wait(700);
  }
  const spots = shuffled([...mine, ...heard]);
  heard = null;

  const found: Question[] = [];
  const answers = new Set<string>();
  const add = (question: Question | null, text: PageText) => {
    if (!question || found.length === questionCount) return;
    const answer = coreOf(text.words, question.gap).toLowerCase();
    const isKnown = found.some(
      (one) => one.page === question.page && question.gap >= one.from && question.gap <= one.to,
    );
    if (isKnown || answers.has(answer)) return;
    answers.add(answer);
    found.push(question);
  };
  for (const spot of spots) {
    const text = await textAt(book, spot.page);
    if (text) add(makeQuestion(text, spot.page, spot.word), text);
  }
  // Nobody has to look up words first. The pages just read have good ones too, and at the start of a book the next ones.
  for (const near of [page, page - 1, page - 2, page - 3, page + 1, page + 2]) {
    if (found.length === questionCount) break;
    const text = await textAt(book, near);
    if (text) for (const question of questionsOn(text, near)) add(question, text);
  }
  return shuffled(found);
}

// ---- Asking ----

let questions: Question[] = [];
let clock: ReturnType<typeof setTimeout> | undefined;
/** Everybody has answered, and the answer comes in a moment. */
let isRevealing = false;
let isPreparing = false;

export async function startQuiz() {
  const { book } = get();
  if (!book || !canStartQuiz(get()) || isPreparing) return;
  if (!isAlone(get()) && !isMyTurn(get())) takeTurn();
  stopVoice();
  set({ sheet: null, held: null, asked: null });
  isPreparing = true;
  const found = await findQuestions(book).finally(() => (isPreparing = false));
  if (get().book !== book || !canStartQuiz(get())) return;
  if (found.length < 2) {
    showNotice('There are not enough words here for a quiz.');
    return;
  }
  questions = found;
  set({ leadsQuiz: true });
  const id = Math.random().toString(36).slice(2, 12);
  ask({
    id,
    count: found.length,
    right: {},
    isOver: false,
    number: 0,
    question: found[0],
    isShown: false,
    answers: {},
  });
}

function lead(quiz: Quiz) {
  takeQuiz(quiz);
  sendQuiz({ type: 'quiz', quiz });
}

function ask(quiz: Quiz) {
  clearTimeout(clock);
  clock = undefined;
  isRevealing = false;
  lead(quiz);
  startClock();
}

/** Nobody waits forever for someone who is not looking. Whoever plays alone has all the time they want. */
function startClock() {
  if (clock === undefined && playersOf(get()).length > 1) clock = setTimeout(reveal, questionTime);
}

const isAsking = ({ leadsQuiz, quiz }: State) =>
  leadsQuiz && quiz !== null && !quiz.isShown && !quiz.isOver;

function revealWhenAllAnswered() {
  const state = get();
  if (!isAsking(state) || isRevealing || !playersOf(state).every((id) => id in state.answered))
    return;
  isRevealing = true;
  clearTimeout(clock);
  // Long enough to see one's own choice first.
  clock = setTimeout(reveal, 450);
}

function reveal() {
  const { quiz, answered } = get();
  if (!quiz || !isAsking(get())) return;
  const answers: Quiz['answers'] = {};
  const right = { ...quiz.right };
  for (const [id, choice] of Object.entries(answered)) {
    if (choice === null) continue;
    answers[id] = choice;
    right[id] = (right[id] ?? 0) + (quiz.question.choices[choice] === quiz.question.gap ? 1 : 0);
  }
  lead({ ...quiz, isShown: true, answers, right });
}

export function nextQuestion() {
  const { quiz, leadsQuiz } = get();
  if (!quiz?.isShown || !leadsQuiz) return;
  const number = quiz.number + 1;
  if (number === quiz.count) lead({ ...quiz, isOver: true });
  else ask({ ...quiz, number, question: questions[number], isShown: false, answers: {} });
}

/** I put it away. When I ask the questions, it ends for everyone, but the others can still look at the result. */
export function closeQuiz() {
  const { quiz, leadsQuiz } = get();
  if (!quiz) return;
  if (leadsQuiz) {
    clearTimeout(clock);
    set({ leadsQuiz: false });
    takeQuiz(null);
    if (!quiz.isOver) sendQuiz({ type: 'quiz', quiz: null });
    return;
  }
  if (quiz.isOver) takeQuiz(null);
  else {
    set({ closedQuiz: quiz.id });
    sendQuiz({ type: 'choice', quiz: quiz.id, number: quiz.number, choice: null });
  }
}

// ---- Playing along ----

let forget: ReturnType<typeof setTimeout>;

function takeQuiz(quiz: Quiz | null) {
  const { quiz: before, answered, missed, me, closedQuiz } = get();
  const isNewQuiz = quiz?.id !== before?.id;
  const isNewQuestion = isNewQuiz || quiz?.number !== before?.number;
  const change: Partial<State> = {
    quiz,
    answered: isNewQuestion ? {} : answered,
    missed: isNewQuiz ? [] : missed,
  };
  const isRevealed = quiz?.isShown && !quiz.isOver && !(before?.isShown && !isNewQuestion);
  if (
    quiz &&
    isRevealed &&
    quiz.question.choices[quiz.answers[myName({ me })]] !== quiz.question.gap
  ) {
    change.missed = [...change.missed!, quiz.question];
  }
  set(change);
  clearTimeout(forget);
  if (!quiz || get().leadsQuiz) return;
  // Their app may have started again in the middle of a question.
  if (!quiz.isShown) forget = setTimeout(() => takeQuiz(null), questionTime + 15_000);
  // Nobody waits for the answer of someone who has put the quiz away.
  if (isNewQuestion && quiz.id === closedQuiz)
    sendQuiz({ type: 'choice', quiz: quiz.id, number: quiz.number, choice: null });
}

export function answer(choice: number) {
  const state = get();
  const { quiz, answered } = state;
  const name = myName(state);
  if (!quiz || quiz.isShown || name in answered) return;
  set({ answered: { ...answered, [name]: choice } });
  sendQuiz({ type: 'choice', quiz: quiz.id, number: quiz.number, choice });
  revealWhenAllAnswered();
}

async function receive(from: string, news: QuizNews) {
  const state = get();
  const { quiz, answered, book, words } = state;
  const isReader = from === readerOf(state);
  switch (news.type) {
    case 'quiz':
      if (isReader && !(news.quiz === null && quiz?.isOver)) takeQuiz(news.quiz);
      break;
    case 'choice':
      if (!companions(state).includes(from) || from in answered) return;
      if (news.quiz !== quiz?.id || news.number !== quiz.number || quiz.isShown) return;
      set({ answered: { ...answered, [from]: news.choice } });
      revealWhenAllAnswered();
      break;
    case 'lookedUp':
      if (news.words !== null) {
        if (companions(state).includes(from)) heard?.push(...news.words);
        return;
      }
      if (!isReader || !book || performance.now() - toldWordsAt < 3000) return;
      toldWordsAt = performance.now();
      sendQuiz({ type: 'lookedUp', words: await mySpots(book, words) }, [from]);
  }
}

/** Someone has just sat down in the book, or their app has started again. */
function welcome(id: string) {
  const { quiz, leadsQuiz } = get();
  if (!leadsQuiz) return;
  sendQuiz({ type: 'quiz', quiz }, [id]);
  if (isAsking(get())) startClock();
}

export function startQuizzing() {
  setQuizReceiver(receive, welcome);
  useApp.subscribe((state, before) => {
    if (!state.quiz) return;
    const hasChangedBook = state.book !== before.book;
    if (state.leadsQuiz) {
      if (hasChangedBook || !(isAlone(state) || isMyTurn(state))) closeQuiz();
      // The last one we waited for may have left.
      else if (state.others !== before.others || state.people !== before.people)
        revealWhenAllAnswered();
      return;
    }
    const hasLostReader =
      !state.together || (readerOf(state) !== readerOf(before) && !state.quiz.isOver);
    // The one who asks the questions has just put their own away.
    if (!before.leadsQuiz && (hasChangedBook || hasLostReader)) takeQuiz(null);
  });
}
