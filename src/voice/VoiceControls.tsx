import { Headphones, Pause, Play, Square, Volume2, VolumeX, X } from 'lucide-react';
import { useEffect } from 'react';
import { changeLook, get, set, useApp } from '../state.ts';
import { Dialog } from '../ui/Dialogs.tsx';
import { loadHumanVoice, voiceMegabytes } from './humanVoice.ts';
import {
  canStartVoice,
  continueVoice,
  isMissingVoice,
  isPaused,
  isVoiceOn,
  needsTap,
  pauseVoice,
  startVoice,
  stopVoice,
} from './listening.ts';
import { canReadAloud, canSpeak } from './speech.ts';

/** Starts, pauses and stops the voice for everyone. People without control only see it while the voice is on, to mute it. */
export function VoiceButton() {
  const canStart = useApp(canStartVoice);
  const isOn = useApp(isVoiceOn);
  if (!canReadAloud()) return null;
  if (!canStart) return isOn ? <MuteButton /> : null;
  if (isOn) {
    return (
      <>
        <PauseButton />
        <button className="icon" aria-label="Stop listening" title="Stop" onClick={stopVoice}>
          <Square size={16} aria-hidden="true" />
        </button>
      </>
    );
  }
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

function PauseButton() {
  const isInPause = useApp(isPaused);
  const hasStarted = useApp((state) => state.voice !== null);
  const label = isInPause ? 'Continue listening' : 'Pause listening';
  const Sign = isInPause ? Play : Pause;
  return (
    <button
      className="icon"
      aria-label={label}
      title={isInPause ? 'Continue' : 'Pause'}
      disabled={!hasStarted}
      onClick={isInPause ? continueVoice : pauseVoice}
    >
      <span className="voice-main">
        <Sign size={14} fill="currentColor" aria-hidden="true" />
      </span>
    </button>
  );
}

function MuteButton() {
  const isMissing = useApp(isMissingVoice);
  const isSilent = useApp((state) => state.isMuted || needsTap(state)) || isMissing;
  const label = isSilent ? 'Turn the voice on' : 'Turn the voice off';
  const change = () => {
    if (isMissing) void loadHumanVoice();
    else set({ isMuted: !isSilent });
  };
  return (
    <button className="icon" aria-label={label} title={label} onClick={change}>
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
  if (!isShown) return null;
  return (
    <div className="held-bar">
      <button>
        <Volume2 size={16} aria-hidden="true" />
        Tap to hear the book
      </button>
    </div>
  );
}

const close = () => set({ isAskingForHumanVoice: false });

/** Loads the human voice and starts to read, unless the question was closed in the meantime. */
async function load() {
  await loadHumanVoice();
  if (!get().isAskingForHumanVoice) return;
  close();
  if (get().humanVoice === 'ready') void startVoice();
}

/** Comes up before the first listening. */
export function VoiceQuestion() {
  const isShown = useApp((state) => state.isAskingForHumanVoice);
  const isLoading = useApp((state) => state.humanVoice === 'loading');
  const progress = useApp((state) => state.humanVoiceProgress);
  useEffect(() => {
    // The voice was picked in the settings a moment ago and is still on its way.
    if (isShown && get().humanVoice === 'loading') void load();
  }, [isShown]);
  if (!isShown) return null;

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
        {canSpeak() && (
          <button className="quiet" onClick={startSimple}>
            {isLoading ? 'Start with the simple voice' : 'Use the simple voice'}
          </button>
        )}
      </div>
    </Dialog>
  );
}

/** The room hears the human voice, but this device does not have it yet. */
export function VoiceOffer() {
  const isMissing = useApp(isMissingVoice);
  const isLoading = useApp((state) => state.humanVoice === 'loading');
  const isLeading = useApp((state) => state.isLeadingVoice);
  const progress = useApp((state) => state.humanVoiceProgress);
  const isStarting = useApp(
    (state) =>
      state.chatterbox === 'loading' && state.chatterboxProgress === 100 && state.voice === null,
  );
  const isBusy = useApp(
    (state) =>
      state.sheet !== null ||
      state.notice !== null ||
      state.openWord !== null ||
      state.held !== null,
  );
  if (isBusy) return null;
  if (isLeading && isStarting) return <div className="hint voice-loading">Starting Chatterbox</div>;
  if (!isMissing && !(isLeading && isLoading)) return null;

  if (isLoading) return <div className="hint voice-loading">Getting the voice: {progress}%</div>;
  return (
    <div className="hint">
      The room is listening to the book
      <button onClick={() => void loadHumanVoice()}>Get the voice, {voiceMegabytes} MB</button>
      <button className="hint-close" aria-label="Not now" onClick={() => set({ isMuted: true })}>
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
