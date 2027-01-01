import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cancelOpening } from '../book/openBook.ts';
import { get, useApp } from '../state.ts';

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

/** The digit after the point shows that something is happening, also on a slow line. */
const megabytes = (bytes: number) => (bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0);

/** The room can open a book at any time, so this never takes the focus away from the chat. */
export function OpeningCover() {
  const opening = useApp((state) => state.opening);
  const download = useApp((state) => state.download);
  useEffect(() => {
    if (!opening) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !get().passwordQuestion) cancelOpening();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [opening]);

  if (!opening) return null;
  return (
    <div className="opening" role="status">
      {download ? (
        <progress className="opening-progress" value={download.done} max={download.total} />
      ) : (
        <span className="opening-line" />
      )}
      <p>
        {download ? 'Downloading' : 'Opening'} {opening}
        {/* Always there, so the button below stays in its place. */}
        <span className="opening-note">
          {download && `${megabytes(download.done)} of ${megabytes(download.total)} MB`}
        </span>
      </p>
      <button className="quiet" onClick={cancelOpening}>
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
