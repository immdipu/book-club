import { Headphones, Square, Volume2, VolumeX } from 'lucide-react';
import { set, useApp } from '../state.ts';
import { canSpeak } from '../words/speech.ts';
import { mayStartVoice, needsTap, startVoice, stopVoice } from './listening.ts';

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
      <button className="icon" aria-label="Listen together" title="Listen together" onClick={() => void startVoice()}>
        <Headphones size={19} aria-hidden="true" />
      </button>
    );
  }
  if (!isOn) return null;
  const isSilent = isMuted || isWaiting;
  const name = isSilent ? 'Turn the voice on' : 'Turn the voice off';
  return (
    <button className="icon" aria-label={name} title={name} onClick={() => set({ isMuted: !isSilent })}>
      {isSilent ? <VolumeX size={19} aria-hidden="true" /> : <Volume2 size={19} aria-hidden="true" />}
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
