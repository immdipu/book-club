import { useEffect, useRef, useState, type ReactNode } from 'react';
import { set, useApp } from '../state.ts';

function Card({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    card.current?.querySelector<HTMLElement>('input, button')?.focus({ preventScroll: true });
    return () => before?.focus?.({ preventScroll: true });
  }, []);
  return (
    <div
      className="question-back"
      onClick={(event) => event.target === event.currentTarget && onClose()}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Escape') onClose();
      }}
    >
      <div className="question" role="dialog" aria-modal="true" ref={card}>
        {children}
      </div>
    </div>
  );
}

export function PasswordCard() {
  const question = useApp((state) => state.passwordQuestion);
  const [password, setPassword] = useState('');
  if (!question) return null;
  const answer = () => {
    if (!password) return;
    setPassword('');
    question.answer(password);
  };
  const cancel = () => {
    setPassword('');
    question.answer(null);
  };
  return (
    <Card onClose={cancel}>
      <h2>This PDF is locked</h2>
      <p>
        {question.wrong
          ? 'That password didn’t work. Try again.'
          : 'Type the password of the PDF to open it. It stays on your device.'}
      </p>
      <input
        type="password"
        value={password}
        aria-label="Password of the PDF"
        autoComplete="off"
        enterKeyHint="go"
        onChange={(event) => setPassword(event.target.value)}
        onKeyDown={(event) => event.key === 'Enter' && answer()}
      />
      <div className="question-buttons">
        <button className="quiet" onClick={cancel}>
          Cancel
        </button>
        <button className="primary" onClick={answer} disabled={!password}>
          Open
        </button>
      </div>
    </Card>
  );
}

export function SwapCard() {
  const question = useApp((state) => state.swapQuestion);
  if (!question) return null;
  return (
    <Card onClose={() => question.answer(null)}>
      <h2>Open {question.title}?</h2>
      <p>The room is reading {question.current} now.</p>
      <div className="question-choices">
        <button className="primary" onClick={() => question.answer('me')}>
          Only for me
        </button>
        {question.canSwap && (
          <button className="quiet" onClick={() => question.answer('everyone')}>
            For everyone, instead of {question.current}
          </button>
        )}
        <button className="plain" onClick={() => question.answer(null)}>
          Cancel
        </button>
      </div>
    </Card>
  );
}

export function StopCard() {
  const stop = useApp((state) => state.stopQuestion);
  if (!stop) return null;
  const close = () => set({ stopQuestion: null });
  return (
    <Card onClose={close}>
      <h2>Stop the book for everyone?</h2>
      <p>This PDF is on your device, so the others can’t read on without you.</p>
      <div className="question-choices">
        <button className="primary" onClick={close}>
          Keep reading
        </button>
        <button
          className="quiet"
          onClick={() => {
            close();
            stop();
          }}
        >
          Stop for everyone
        </button>
      </div>
    </Card>
  );
}
