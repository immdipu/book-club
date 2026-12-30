import { useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { stopOpening } from '../room/together.ts';
import { set, useApp } from '../state.ts';

type ModalProps = { className: string; onClose: () => void; onClick?: (event: MouseEvent) => void; children: ReactNode };

/** Stands in front of everything else. The browser keeps the keyboard inside, and Escape closes it. */
function Modal({ className, onClose, onClick, children }: ModalProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    dialog.current?.showModal();
    return () => before?.focus?.({ preventScroll: true });
  }, []);
  return (
    <dialog
      ref={dialog}
      className={className}
      onClose={onClose}
      onClick={onClick}
      // The page behind must not turn while someone answers.
      onKeyDown={(event) => event.stopPropagation()}
    >
      {children}
    </dialog>
  );
}

function Card({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  return (
    <Modal className="question-back" onClose={onClose} onClick={(event) => event.target === event.currentTarget && onClose()}>
      <div className="question">{children}</div>
    </Modal>
  );
}

export function OpeningCover() {
  const opening = useApp((state) => state.opening);
  if (!opening) return null;
  return (
    <Modal className="opening" onClose={stopOpening}>
      <span className="opening-line" />
      <p>Opening {opening}</p>
      <button className="quiet" onClick={stopOpening}>
        Cancel
      </button>
    </Modal>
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
      <p>
        The room is reading {question.current} now.
        {!question.canReadAlone && ' That PDF is on your device, so the others can’t read on without you.'}
      </p>
      <div className="question-choices">
        {question.canReadAlone && (
          <button className="primary" onClick={() => question.answer('alone')}>
            Only for me
          </button>
        )}
        {question.canShare && (
          <button className={question.canReadAlone ? 'quiet' : 'primary'} onClick={() => question.answer('share')}>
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
