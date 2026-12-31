import { Check, X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { isCutByLineEnd, type PageText } from '../pdf/pageText.ts';
import { usePageText } from '../reader/page/usePageText.ts';
import type { Question, Quiz } from '../room/messages.ts';
import { set, useApp } from '../state.ts';
import { Avatar, inkOf, Name, useInk } from '../ui/Profile.tsx';
import { coreOf, isSameWord, partsOf } from './questions.ts';
import {
  answer,
  canStartQuiz,
  closeQuiz,
  isQuizOpen,
  myName,
  nextQuestion,
  playersOf,
  questionTime,
  startQuiz,
} from './quiz.ts';

export function QuizCard() {
  const quiz = useApp((state) => state.quiz);
  const isShown = useApp(isQuizOpen);
  if (!quiz || !isShown) return null;
  return (
    <div className="quiz-back">
      <QuizFrame>
        {quiz.isOver ? <QuizResult quiz={quiz} /> : <QuizQuestion quiz={quiz} />}
      </QuizFrame>
    </div>
  );
}

function QuizFrame({ children }: { children: ReactNode }) {
  const frame = useRef<HTMLElement>(null);
  const endsForAll = useApp(
    (state) => state.leadsQuiz && playersOf(state).length > 1 && !state.quiz?.isOver,
  );
  useEffect(() => frame.current?.focus({ preventScroll: true }), []);
  return (
    <section className="quiz" role="dialog" aria-label="Word quiz" tabIndex={-1} ref={frame}>
      <button
        className="icon quiz-close"
        aria-label={endsForAll ? 'End the quiz' : 'Close the quiz'}
        onClick={closeQuiz}
      >
        <X size={18} aria-hidden="true" />
      </button>
      {children}
    </section>
  );
}

function verdictOf({ question, isShown, answers }: Quiz, player: string): string {
  if (!isShown) return '';
  if (!(player in answers)) return 'Time is up';
  return question.choices[answers[player]] === question.gap ? 'Right!' : 'Not this time';
}

function QuizQuestion({ quiz }: { quiz: Quiz }) {
  const book = useApp((state) => state.book)!;
  const isLeading = useApp((state) => state.leadsQuiz);
  const me = useApp(myName);
  const ownChoice = useApp((state) => state.answered[myName(state)]);
  const players = useApp(useShallow(playersOf));
  const { question, isShown, answers } = quiz;
  const text = usePageText(book, question.page);
  const hasCompany = players.length > 1;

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
          const showsPlayers = isShown && hasCompany;
          const chosenBy = showsPlayers ? players.filter((id) => answers[id] === choice) : [];
          return (
            <button
              key={`${quiz.number} ${choice}`}
              className={`${isAnswer ? 'right' : ''} ${isShown && !isAnswer ? 'wrong' : ''}`}
              aria-pressed={ownChoice === choice}
              disabled={!text || isShown || ownChoice !== undefined}
              onClick={() => answer(choice)}
            >
              {isAnswer && <Check size={16} aria-label="The right word" />}
              <span dir="auto">{text && coreOf(text.words, word)}</span>
              <Faces ids={chosenBy} />
            </button>
          );
        })}
      </div>
      <footer>
        <span className="quiz-news" role="status">
          {verdictOf(quiz, me)}
        </span>
        {!isShown && hasCompany && <AnswerCount players={players} />}
        {isShown && isLeading && (
          <button className="primary" onClick={nextQuestion}>
            {quiz.number + 1 === quiz.count ? 'See the result' : 'Next word'}
          </button>
        )}
      </footer>
    </>
  );
}

function AnswerCount({ players }: { players: string[] }) {
  const answered = useApp((state) => state.answered);
  // Null means that this person closed the quiz, so nobody waits for them.
  const playing = players.filter((id) => answered[id] !== null);
  return (
    <span className="quiz-players">
      {playing.map((id) => (
        <span key={id} className={id in answered ? 'has-answered' : undefined}>
          <Avatar id={id} size={24} />
        </span>
      ))}
      {`${playing.filter((id) => id in answered).length} of ${playing.length} answered`}
    </span>
  );
}

const maxFaces = 3;

function Faces({ ids }: { ids: string[] }) {
  if (ids.length === 0) return null;
  return (
    <span className="faces">
      {ids.slice(0, maxFaces).map((id) => (
        <Avatar key={id} id={id} size={20} />
      ))}
      {ids.length > maxFaces && <span className="faces-more">+{ids.length - maxFaces}</span>}
    </span>
  );
}

const sentenceEnd = /[.!?…。！？”"]$/u;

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
  const pieces: ReactNode[] = [];
  for (let index = from; index <= Math.min(to, words.length - 1); index += 1) {
    const word = words[index];
    const isCut = isCutByLineEnd(words, index);
    const { before, core, after } = partsOf(word.text);
    // The gap, and also the same word at another place, because that would give the answer away.
    if (isSameWord(core, missing)) {
      pieces.push(
        before,
        <span key={index} className={isShown ? 'quiz-gap filled' : 'quiz-gap'}>
          {isShown ? core : <span className="for-screen-readers">missing word</span>}
        </span>,
        after,
      );
    } else {
      pieces.push(isCut ? word.text.slice(0, -1) : word.text);
    }
    if (!word.glued && !isCut) pieces.push(' ');
  }

  const paragraph = paragraphs.find((item) => gap >= item.from && gap <= item.to);
  const isCutBefore =
    from > (paragraph?.from ?? from) && !sentenceEnd.test(words[from - 1]?.text ?? '');
  const isCutAfter = to < (paragraph?.to ?? to) && !sentenceEnd.test(words[to]?.text ?? '');
  return (
    <>
      {isCutBefore && '… '}
      {pieces}
      {isCutAfter && '…'}
    </>
  );
}

function QuizResult({ quiz }: { quiz: Quiz }) {
  const me = useApp(myName);
  const isLeading = useApp((state) => state.leadsQuiz);
  const missed = useApp((state) => state.missed);
  const people = useApp((state) => state.people);
  const isHere = (id: string) => id === me || people.some((person) => person.id === id);
  const players = Object.keys(quiz.right)
    .filter(isHere)
    .sort((a, b) => quiz.right[b] - quiz.right[a]);
  const isAlone = players.length < 2;
  return (
    <>
      <h2>{isAlone ? `${quiz.right[me] ?? 0} of ${quiz.count} right` : 'Well played!'}</h2>
      {!isAlone && (
        <ul className="quiz-result">
          {players.map((id) => (
            <Score key={id} id={id} right={quiz.right[id]} count={quiz.count} />
          ))}
        </ul>
      )}
      <p className="quiz-missed">
        {missed.length > 0 && 'Look at these again: '}
        {missed.map((question, index) => (
          <MissedWord
            key={`${question.page} ${question.gap}`}
            question={question}
            isLast={index === missed.length - 1}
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

export function QuizButton() {
  const canStart = useApp(canStartQuiz);
  const hasCompany = useApp((state) => playersOf(state).length > 1);
  if (!canStart) return null;
  return (
    <button className="quiet quiz-button" onClick={() => void startQuiz()}>
      {hasCompany ? 'Play a word quiz together' : 'Play a word quiz'}
    </button>
  );
}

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
