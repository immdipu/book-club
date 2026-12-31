import { Headphones, Square, Volume2, VolumeX, X } from 'lucide-react';
import { usePageText } from '../reader/page/usePageText.ts';
import { changeLook, get, set, useApp } from '../state.ts';
import { Dialog } from '../ui/Dialogs.tsx';
import { isEnglish } from '../words/languages.ts';
import { loadHumanVoice, voiceMegabytes } from './humanVoice.ts';
import {
  canHear,
  canStartVoice,
  needsHumanVoice,
  needsTap,
  startVoice,
  stopVoice,
} from './listening.ts';
import { canSpeak } from './speech.ts';

/** Starts and stops the voice for everyone. People who only listen can turn it off for themselves. */
export function VoiceButton() {
  const isLeading = useApp((state) => state.isLeadingVoice);
  const canStart = useApp(canStartVoice);
  const isOn = useApp((state) => state.voice !== null);
  const isMuted = useApp((state) => state.isMuted);
  const isWaiting = useApp(needsTap);
  if (!canSpeak()) return null;

  if (isLeading) {
    return (
      <button className="icon" aria-label="Stop listening" title="Stop" onClick={stopVoice}>
        <span className="voice-stop">
          <Square size={12} fill="currentColor" aria-hidden="true" />
        </span>
      </button>
    );
  }
  if (canStart) {
    return (
      <button
        className="icon"
        aria-label="Listen together"
        title="Listen together"
        onClick={() => void startVoice()}
      >
        <Headphones size={19} aria-hidden="true" />
      </button>
    );
  }
  if (!isOn) return null;

  const isSilent = isMuted || isWaiting;
  const label = isSilent ? 'Turn the voice on' : 'Turn the voice off';
  return (
    <button
      className="icon"
      aria-label={label}
      title={label}
      onClick={() => set({ isMuted: !isSilent })}
    >
      {isSilent ? (
        <VolumeX size={19} aria-hidden="true" />
      ) : (
        <Volume2 size={19} aria-hidden="true" />
      )}
    </button>
  );
}

/** The button has no handler, because any tap in the app turns the sound on. */
export function TapToHear() {
  const isShown = useApp(needsTap);
  if (!isShown || !canSpeak()) return null;
  return (
    <div className="held-bar">
      <button>
        <Volume2 size={16} aria-hidden="true" />
        Tap to hear the book
      </button>
    </div>
  );
}

/** Comes up before the first listening. */
export function VoiceQuestion() {
  const isShown = useApp((state) => state.isAskingForHumanVoice);
  const isLoading = useApp((state) => state.humanVoice === 'loading');
  const progress = useApp((state) => state.humanVoiceProgress);
  if (!isShown) return null;

  const close = () => set({ isAskingForHumanVoice: false });
  const load = async () => {
    await loadHumanVoice();
    if (!get().isAskingForHumanVoice) return;
    close();
    if (get().humanVoice === 'ready') void startVoice();
  };
  const startSimple = () => {
    close();
    // If the human voice is still loading, it takes over when it is ready.
    if (!isLoading) changeLook({ voice: 'simple' });
    void startVoice(true);
  };

  return (
    <Dialog
      title={isLoading ? 'Getting the voice' : 'Hear a voice that sounds human'}
      onClose={close}
    >
      {isLoading ? (
        <>
          <progress
            className="load-line"
            value={progress}
            max={100}
            aria-label="Getting the voice"
          />
          <p>
            {Math.round((progress * voiceMegabytes) / 100)} of {voiceMegabytes} MB. Next time it
            starts right away.
          </p>
        </>
      ) : (
        <p>It loads once, {voiceMegabytes} MB. The book stays on your device.</p>
      )}
      <div className="question-choices">
        {!isLoading && (
          <button className="primary" onClick={() => void load()}>
            Get the human voice
          </button>
        )}
        <button className="quiet" onClick={startSimple}>
          {isLoading ? 'Start with the simple voice' : 'Use the simple voice'}
        </button>
      </div>
    </Dialog>
  );
}

/** Offers the human voice to people who hear the simple one, and shows how much of it is loaded. */
export function VoiceOffer() {
  const book = useApp((state) => state.book)!;
  const page = useApp((state) => state.page);
  const isMissing = useApp((state) => needsHumanVoice(state) && canHear(state));
  const isBusy = useApp(
    (state) =>
      state.sheet !== null ||
      state.notice !== null ||
      state.openWord !== null ||
      state.held !== null,
  );
  const isLoading = useApp((state) => state.humanVoice === 'loading');
  const progress = useApp((state) => state.humanVoiceProgress);
  const text = usePageText(book, page);
  if (!isMissing || isBusy || !text || !isEnglish(text.words.map((word) => word.text))) return null;

  if (isLoading) {
    if (progress <= 0 || progress >= 100) return null;
    return <div className="hint voice-loading">Getting the human voice: {progress}%</div>;
  }
  return (
    <div className="hint">
      Want a voice that sounds human?
      <button onClick={() => void loadHumanVoice()}>Get it, {voiceMegabytes} MB</button>
      <button
        className="hint-close"
        aria-label="No, keep the simple voice"
        onClick={() => changeLook({ voice: 'simple' })}
      >
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
