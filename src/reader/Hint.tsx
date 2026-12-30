import { useEffect, useState } from 'react';
import { useApp } from '../state.ts';

const seenKey = 'hints-seen';

function readSeen(): number {
  try {
    return Number(localStorage.getItem(seenKey) ?? 0);
  } catch {
    return 0;
  }
}

/** Two short tips, one after the other, only the first time. */
export function Hint() {
  const [step, setStep] = useState(readSeen);
  const asked = useApp((state) => state.asked !== null);
  const held = useApp((state) => state.held !== null);
  const isBusy = useApp((state) => state.sheet !== null || state.notice !== null);
  const together = useApp((state) => state.together && state.people.length > 1);

  const done = (next: number) => {
    setStep(next);
    try {
      localStorage.setItem(seenKey, String(next));
    } catch {
      // The tip simply shows again next time.
    }
  };
  useEffect(() => {
    if (step === 0 && asked) done(1);
    if (step <= 1 && held) done(2);
  }, [asked, held, step]);

  if (step >= 2 || asked || held || isBusy) return null;
  const isTouch = matchMedia('(pointer: coarse)').matches;
  const markTip = isTouch ? 'Hold a word and slide to highlight' : 'Drag over words to highlight';
  return (
    <button className="hint" key={step} onClick={() => done(step + 1)}>
      {step === 0 ? 'Tap any word to see what it means' : `${markTip}${together ? '. Everyone sees it' : ''}`}
      <span>OK</span>
    </button>
  );
}
