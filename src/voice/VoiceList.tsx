import { Check, ChevronLeft, Play, Square } from 'lucide-react';
import { useEffect, useState } from 'react';
import { type Speaker, speakers } from '../room/messages.ts';
import { changeLook, set, useApp } from '../state.ts';
import { chatterboxMegabytes, loadChatterbox } from './chatterbox.ts';
import { loadHumanVoice, voiceMegabytes } from './humanVoice.ts';
import { isPaused, isVoiceOn } from './listening.ts';
import { playSample, stopSpeaking } from './speech.ts';
import { humanVoices } from './voices.ts';

/** Shows what Chatterbox needs, or how far it is. */
function useChatterboxNews(): string | null {
  const chatterbox = useApp((state) => state.chatterbox);
  const progress = useApp((state) => state.chatterboxProgress);
  if (chatterbox === 'no') return `Can laugh. For strong computers, ${chatterboxMegabytes} MB`;
  if (chatterbox === 'stopped') return 'Did not work well here. Tap to try again';
  if (chatterbox !== 'loading') return null;
  return progress < 100 ? `Getting it: ${progress}% of ${chatterboxMegabytes} MB` : 'Starting';
}

export function VoiceList() {
  const [playing, setPlaying] = useState<Speaker | null>(null);
  const canLoad = useApp(({ humanVoice }) => humanVoice === 'no' || humanVoice === 'slow');
  const voiceInUse = useApp(({ look }) => (canLoad ? 'simple' : look.voice));
  const canUseChatterbox = useApp((state) => state.chatterbox !== 'unfit');
  const chatterboxNews = useChatterboxNews();
  const list = speakers.filter((speaker) => speaker !== 'chatterbox' || canUseChatterbox);
  // A sample would cut off the sentence that everyone hears.
  const isReading = useApp((state) => isVoiceOn(state) && !isPaused(state));

  const isShown = useApp((state) => state.sheet === 'voices');
  useEffect(() => (isShown ? stopSpeaking : undefined), [isShown]);

  const play = (speaker: Speaker) => {
    if (playing === speaker) {
      stopSpeaking();
      return;
    }
    playSample(speaker, (isPlaying) =>
      setPlaying((current) => {
        if (isPlaying) return speaker;
        return current === speaker ? null : current;
      }),
    );
  };

  const choose = async (voice: Speaker) => {
    changeLook({ voice });
    // Chatterbox needs this one too, because it reads until Chatterbox is ready.
    if (canLoad) await loadHumanVoice();
    if (voice === 'chatterbox') await loadChatterbox();
  };

  return (
    <>
      <h2>
        <button
          className="menu-back"
          aria-label="Voices, back to the settings"
          onClick={() => set({ sheet: 'look' })}
        >
          <ChevronLeft size={17} aria-hidden="true" />
          Voices
        </button>
      </h2>
      {canLoad && (
        <p className="people-note">
          Tap a name to use that voice. One download of {voiceMegabytes} MB brings{' '}
          {canUseChatterbox ? 'all but Chatterbox' : 'all of them'}.
        </p>
      )}
      <ul className="voices">
        {list.map((speaker) => {
          const { name, about } = humanVoices[speaker];
          const isPlaying = playing === speaker;
          const news = speaker === 'chatterbox' ? chatterboxNews : null;
          return (
            <li key={speaker}>
              <button
                className="icon"
                aria-label={isPlaying ? `Stop ${name}` : `Hear ${name}`}
                disabled={isReading}
                onClick={() => play(speaker)}
              >
                {isPlaying ? (
                  <Square size={13} fill="currentColor" aria-hidden="true" />
                ) : (
                  <Play size={16} aria-hidden="true" />
                )}
              </button>
              <button
                className="voice-name"
                aria-pressed={voiceInUse === speaker}
                onClick={() => void choose(speaker)}
              >
                {name}
                <span>{news ?? about}</span>
              </button>
              {voiceInUse === speaker && <Check size={17} aria-hidden="true" />}
            </li>
          );
        })}
      </ul>
    </>
  );
}
