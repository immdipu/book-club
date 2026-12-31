import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { stopOpening } from '../room/opening.ts';
import { get, set, useApp } from '../state.ts';

export function Dialog({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    dialog.current?.showModal();
    return () => previousFocus?.focus?.({ preventScroll: true });
  }, []);
  return (
    <dialog
      ref={dialog}
      className="question-back"
      aria-label={title}
      onClose={onClose}
      onClick={(event) => {
        // The dialog itself is only hit outside the card.
        if (event.target === event.currentTarget) onClose();
      }}
      // The arrow keys must not turn the page behind the dialog.
      onKeyDown={(event) => event.stopPropagation()}
    >
      <div className="question">
        <h2>{title}</h2>
        {children}
      </div>
    </dialog>
  );
}

/** The room can open a book at any time, so this never takes the focus away from the chat. */
export function OpeningCover() {
  const opening = useApp((state) => state.opening);
  useEffect(() => {
    if (!opening) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !get().passwordQuestion) stopOpening();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [opening]);

  if (!opening) return null;
  return (
    <div className="opening" role="status">
      <span className="opening-line" />
      <p>Opening {opening}</p>
      <button className="quiet" onClick={stopOpening}>
        Cancel
      </button>
    </div>
  );
}

export function PasswordCard() {
  const question = useApp((state) => state.passwordQuestion);
  const [password, setPassword] = useState('');
  if (!question) return null;

  const submit = () => {
    if (!password) return;
    setPassword('');
    question.answer(password);
  };
  const cancel = () => {
    setPassword('');
    question.answer(null);
  };

  return (
    <Dialog title="This PDF is locked" onClose={cancel}>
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
        onKeyDown={(event) => {
          if (event.key === 'Enter') submit();
        }}
      />
      <div className="question-buttons">
        <button className="quiet" onClick={cancel}>
          Cancel
        </button>
        <button className="primary" onClick={submit} disabled={!password}>
          Open
        </button>
      </div>
    </Dialog>
  );
}

/** With a long title the card would not fit into a low window. */
const shorten = (title: string) => (title.length > 40 ? `${title.slice(0, 38).trimEnd()}…` : title);

export function SwapCard() {
  const question = useApp((state) => state.swapQuestion);
  if (!question) return null;
  const current = shorten(question.current);
  return (
    <Dialog title={`Open ${shorten(question.title)}?`} onClose={() => question.answer(null)}>
      <p>
        The room is reading {current} now.
        {!question.canReadAlone &&
          ' That PDF is on your device, so the others can’t read on without you.'}
      </p>
      <div className="question-choices">
        {question.canReadAlone && (
          <button className="primary" onClick={() => question.answer('alone')}>
            Only for me
          </button>
        )}
        {question.canShare && (
          <button
            className={question.canReadAlone ? 'quiet' : 'primary'}
            onClick={() => question.answer('share')}
          >
            For everyone, instead of {current}
          </button>
        )}
        {question.canAsk && (
          <button
            className={question.canReadAlone ? 'quiet' : 'primary'}
            onClick={() => question.answer('ask')}
          >
            Ask to read it together
          </button>
        )}
        <button className="plain" onClick={() => question.answer(null)}>
          Cancel
        </button>
      </div>
    </Dialog>
  );
}

export function StopCard() {
  const stop = useApp((state) => state.stopQuestion);
  if (!stop) return null;
  const close = () => set({ stopQuestion: null });
  return (
    <Dialog title="Stop the book for everyone?" onClose={close}>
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
    </Dialog>
  );
}
