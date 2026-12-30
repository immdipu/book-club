import { set, useApp } from '../state.ts';
import { Avatar, Name } from './Profile.tsx';

export function Notice() {
  const notice = useApp((state) => state.notice);
  // The outer part is always there, because screen readers only say what changes inside it.
  return (
    <div role="status">
      {notice && (
        <div className="notice" key={notice.key}>
          {notice.person && <Avatar id={notice.person} size={24} />}
          <span>
            {notice.person && <Name id={notice.person} width={130} />}
            {notice.text}
          </span>
          {notice.undo && (
            <button
              onClick={() => {
                notice.undo?.();
                set({ notice: null });
              }}
            >
              Undo
            </button>
          )}
        </div>
      )}
    </div>
  );
}
