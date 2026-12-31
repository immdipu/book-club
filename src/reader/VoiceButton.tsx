import { Headphones, Square, Volume2, VolumeX, X } from 'lucide-react';
import { changeLook, get, set, useApp } from '../state.ts';
import { Card } from '../ui/Questions.tsx';
import { isEnglish } from '../words/languages.ts';
import { downloadSize, loadNatural } from '../words/natural.ts';
import { canSpeak } from '../words/speech.ts';
import {
  hears,
  isMissingNatural,
  mayStartVoice,
  needsTap,
  startVoice,
  stopVoice,
} from './listening.ts';
import { usePageText } from './usePageText.ts';

/** Starts the voice for everyone, or turns it off for me while someone else has started it. */
export function VoiceButton() {
  const isLeading = useApp((state) => state.leadsVoice);
  const mayStart = useApp(mayStartVoice);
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
  if (mayStart) {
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
  const name = isSilent ? 'Turn the voice on' : 'Turn the voice off';
  return (
    <button
      className="icon"
      aria-label={name}
      title={name}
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

/** Any tap in the app is enough. This one says why. */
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

/** Before the first listening: the voice of the device, or one that sounds human and has to be loaded once. */
export function VoiceQuestion() {
  const isShown = useApp((state) => state.asksForNatural);
  const isLoading = useApp((state) => state.natural === 'loading');
  const share = useApp((state) => state.naturalShare);
  if (!isShown) return null;
  const close = () => set({ asksForNatural: false });
  const load = async () => {
    await loadNatural();
    if (!get().asksForNatural) return;
    close();
    if (get().natural === 'ready') void startVoice();
  };
  const useSimple = () => {
    close();
    // While it still loads, the human voice takes over as soon as it is here.
    if (!isLoading) changeLook({ voice: 'simple' });
    void startVoice(true);
  };
  return (
    <Card
      title={isLoading ? 'Getting the voice' : 'Hear a voice that sounds human'}
      onClose={close}
    >
      {isLoading ? (
        <>
          <progress className="load-line" value={share} max={100} aria-label="Getting the voice" />
          <p>
            {Math.round((share * downloadSize) / 100)} of {downloadSize} MB. Next time it starts
            right away.
          </p>
        </>
      ) : (
        <p>It loads once, {downloadSize} MB. The book stays on your device.</p>
      )}
      <div className="question-choices">
        {!isLoading && (
          <button className="primary" onClick={() => void load()}>
            Get the human voice
          </button>
        )}
        <button className="quiet" onClick={useSimple}>
          {isLoading ? 'Start with the simple voice' : 'Use the simple voice'}
        </button>
      </div>
    </Card>
  );
}

/** For those who hear the simple voice while someone else reads, and while the better one loads. */
export function VoiceOffer() {
  const book = useApp((state) => state.book)!;
  const page = useApp((state) => state.page);
  const isMissing = useApp((state) => isMissingNatural(state) && hears(state));
  const isBusy = useApp(
    (state) =>
      state.sheet !== null || state.notice !== null || state.asked !== null || state.held !== null,
  );
  const isLoading = useApp((state) => state.natural === 'loading');
  const share = useApp((state) => state.naturalShare);
  const text = usePageText(book, page);
  if (!isMissing || isBusy || !text || !isEnglish(text.words.map((word) => word.text))) return null;
  if (isLoading)
    return (
      share > 0 &&
      share < 100 && <div className="hint voice-loading">Getting the human voice: {share}%</div>
    );
  return (
    <div className="hint">
      Want a voice that sounds human?
      <button onClick={() => void loadNatural()}>Get it, {downloadSize} MB</button>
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
