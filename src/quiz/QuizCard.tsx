import { Check, X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { isCutByLineEnd, type PageText } from '../pdf/pageText.ts';
import { coreOf, isSameWord, partsOf } from './questions.ts';
import {
  answer,
  closeQuiz,
  nextQuestion,
  canStartQuiz,
  myName,
  playersOf,
  questionTime,
  isQuizOpen,
  startQuiz,
} from './quiz.ts';
import { usePageText } from '../reader/page/usePageText.ts';
import type { Question, Quiz } from '../room/messages.ts';
import { set, useApp } from '../state.ts';
import { Avatar, inkOf, Name, useInk } from '../ui/Profile.tsx';

/** A word is missing in a sentence of the book, and everyone chooses at the same time. */
export function QuizCard() {
  const quiz = useApp((state) => state.quiz);
  const isShown = useApp(isQuizOpen);
  if (!quiz || !isShown) return null;
  return (
    <div className="quiz-back">
      <Card>{quiz.isOver ? <Result quiz={quiz} /> : <Asking quiz={quiz} />}</Card>
    </div>
  );
}

function Card({ children }: { children: ReactNode }) {
  const card = useRef<HTMLElement>(null);
  const isForAll = useApp(
    (state) => state.leadsQuiz && playersOf(state).length > 1 && !state.quiz?.isOver,
  );
  useEffect(() => card.current?.focus({ preventScroll: true }), []);
  return (
    <section className="quiz" role="dialog" aria-label="Word quiz" tabIndex={-1} ref={card}>
      <button
        className="icon quiz-close"
        aria-label={isForAll ? 'End the quiz' : 'Close the quiz'}
        onClick={closeQuiz}
      >
        <X size={18} aria-hidden="true" />
      </button>
      {children}
    </section>
  );
}

function Asking({ quiz }: { quiz: Quiz }) {
  const book = useApp((state) => state.book)!;
  const isLeading = useApp((state) => state.leadsQuiz);
  const mine = useApp((state) => state.answered[myName(state)]);
  const me = useApp(myName);
  const players = useApp(useShallow(playersOf));
  const answered = useApp((state) => state.answered);
  const { question, isShown, answers } = quiz;
  const text = usePageText(book, question.page);
  const isRight = question.choices[answers[me]] === question.gap;
  const hasCompany = players.length > 1;
  let news = '';
  if (isShown) news = isRight ? 'Right!' : 'Not this time';
  if (isShown && !(me in answers)) news = 'Time is up';
  // Someone who has put the quiz away does not play, so nobody waits for them.
  const playing = players.filter((id) => answered[id] !== null);

  return (
    <>
      <h2>
        Which word is missing?
        <small>
          {quiz.number + 1} of {quiz.count}
        </small>
      </h2>
      {hasCompany && !isShown && (
        <span
          className="quiz-time"
          key={quiz.number}
          style={{ animationDuration: `${questionTime}ms` }}
        />
      )}
      <p className="quiz-sentence" dir="auto">
        {text && <Sentence text={text} question={question} isShown={isShown} />}
      </p>
      <div className="quiz-choices" role="group" aria-label="Words">
        {question.choices.map((word, choice) => {
          const isAnswer = isShown && word === question.gap;
          const choosers =
            isShown && hasCompany ? players.filter((id) => answers[id] === choice) : [];
          return (
            <button
              key={`${quiz.number} ${choice}`}
              className={`${isAnswer ? 'right' : ''} ${isShown && !isAnswer ? 'wrong' : ''}`}
              aria-pressed={mine === choice}
              disabled={!text || isShown || mine !== undefined}
              onClick={() => answer(choice)}
            >
              {isAnswer && <Check size={16} aria-label="The right word" />}
              <span dir="auto">{text && coreOf(text.words, word)}</span>
              <Faces ids={choosers} size={20} most={3} />
            </button>
          );
        })}
      </div>
      <footer>
        <span className="quiz-news" role="status">
          {news}
        </span>
        {!isShown && hasCompany && (
          <span className="quiz-players">
            {playing.map((id) => (
              <span key={id} className={id in answered ? 'has-answered' : undefined}>
                <Avatar id={id} size={24} />
              </span>
            ))}
            {`${playing.filter((id) => id in answered).length} of ${playing.length} answered`}
          </span>
        )}
        {isShown && isLeading && (
          <button className="primary" onClick={nextQuestion}>
            {quiz.number + 1 === quiz.count ? 'See the result' : 'Next word'}
          </button>
        )}
      </footer>
    </>
  );
}

function Faces({ ids, size, most }: { ids: string[]; size: number; most: number }) {
  if (ids.length === 0) return null;
  return (
    <span className="faces">
      {ids.slice(0, most).map((id) => (
        <Avatar key={id} id={id} size={size} />
      ))}
      {ids.length > most && <span className="faces-more">+{ids.length - most}</span>}
    </span>
  );
}

/** The words around the gap, as they stand in the book. */
function Sentence({
  text,
  question,
  isShown,
}: {
  text: PageText;
  question: Question;
  isShown: boolean;
}) {
  const { words, paragraphs } = text;
  const { from, to, gap } = question;
  const missing = coreOf(words, gap);
  const paragraph = paragraphs.find((one) => gap >= one.from && gap <= one.to);
  const pieces: ReactNode[] = [];
  for (let index = from; index <= Math.min(to, words.length - 1); index += 1) {
    const { before, core, after } = partsOf(words[index].text);
    // The same word a second time would give the answer away.
    if (isSameWord(core, missing)) {
      pieces.push(
        before,
        <span key={index} className={isShown ? 'quiz-gap filled' : 'quiz-gap'}>
          {isShown ? core : <span className="for-screen-readers">missing word</span>}
        </span>,
        after,
      );
    } else
      pieces.push(
        isCutByLineEnd(words, index) ? words[index].text.slice(0, -1) : words[index].text,
      );
    if (!words[index].glued && !isCutByLineEnd(words, index)) pieces.push(' ');
  }
  const isCutBefore =
    from > (paragraph?.from ?? from) && !/[.!?…。！？”"]$/u.test(words[from - 1]?.text ?? '');
  const isCutAfter = to < (paragraph?.to ?? to) && !/[.!?…。！？”"]$/u.test(words[to]?.text ?? '');
  return (
    <>
      {isCutBefore && '… '}
      {pieces}
      {isCutAfter && '…'}
    </>
  );
}

function Result({ quiz }: { quiz: Quiz }) {
  const me = useApp(myName);
  const isLeading = useApp((state) => state.leadsQuiz);
  const missed = useApp((state) => state.missed);
  const people = useApp((state) => state.people);
  const isHere = (id: string) => id === me || people.some((person) => person.id === id);
  const players = Object.keys(quiz.right)
    .filter(isHere)
    .sort((one, two) => quiz.right[two] - quiz.right[one]);
  const isAlone = players.length < 2;
  const mine = quiz.right[me] ?? 0;
  return (
    <>
      <h2>{isAlone ? `${mine} of ${quiz.count} right` : 'Well played!'}</h2>
      {!isAlone && (
        <ul className="quiz-result">
          {players.map((id) => (
            <Score key={id} id={id} right={quiz.right[id]} count={quiz.count} />
          ))}
        </ul>
      )}
      <p className="quiz-missed">
        {missed.length > 0 && 'Look at these again: '}
        {missed.map((question, place) => (
          <MissedWord
            key={`${question.page} ${question.gap}`}
            question={question}
            isLast={place === missed.length - 1}
          />
        ))}
        {missed.length === 0 && 'You know all of these words.'}
      </p>
      {isLeading && (
        <footer>
          <button className="primary" onClick={() => void startQuiz()}>
            Play again
          </button>
        </footer>
      )}
    </>
  );
}

/** A bar in the person's own colour, as long as they were right. */
function Score({ id, right, count }: { id: string; right: number; count: number }) {
  const ink = useInk(id);
  return (
    <li>
      <Avatar id={id} size={28} />
      <span className="quiz-score">
        <span style={{ width: `${(right / count) * 100}%`, background: inkOf(ink) }} />
      </span>
      <Name id={id} width={110} />
      <small>{right}</small>
    </li>
  );
}

function MissedWord({ question, isLast }: { question: Question; isLast: boolean }) {
  const book = useApp((state) => state.book)!;
  const text = usePageText(book, question.page);
  return (
    <>
      <b>{text && coreOf(text.words, question.gap)}</b>
      {!isLast && ', '}
    </>
  );
}

/** Stands above the list of the words that were looked up. */
export function QuizButton() {
  const mayStart = useApp(canStartQuiz);
  const hasCompany = useApp((state) => playersOf(state).length > 1);
  if (!mayStart) return null;
  return (
    <button className="quiet quiz-button" onClick={() => void startQuiz()}>
      {hasCompany ? 'Play a word quiz together' : 'Play a word quiz'}
    </button>
  );
}

/** Someone has looked up a few words. This is the moment to play with them. */
export function QuizTip({ count, onClose }: { count: number; onClose: () => void }) {
  return (
    <div className="hint">
      You looked up {count} words
      <button
        onClick={() => {
          onClose();
          set({ asked: null });
          void startQuiz();
        }}
      >
        Play a quiz
      </button>
      <button className="hint-close" aria-label="Close" onClick={onClose}>
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
