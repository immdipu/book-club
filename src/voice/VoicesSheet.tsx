import { Check, Play, Square } from 'lucide-react';
import { useEffect, useState } from 'react';
import { type Speaker, speakers } from '../room/messages.ts';
import { changeLook, useApp } from '../state.ts';
import { Sheet } from '../ui/Sheet.tsx';
import { loadHumanVoice, voiceMegabytes } from './humanVoice.ts';
import { playSample, stopSpeaking } from './speech.ts';
import { humanVoices } from './voices.ts';

export function VoicesSheet() {
  const [playing, setPlaying] = useState<Speaker | null>(null);
  const canLoad = useApp(({ humanVoice }) => humanVoice === 'no' || humanVoice === 'slow');
  const voiceInUse = useApp(({ look }) => (canLoad ? 'simple' : look.voice));
  // A sample would cut off the sentence that everyone hears.
  const isVoiceOn = useApp((state) => state.voice !== null || state.isLeadingVoice);

  useEffect(() => stopSpeaking, []);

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

  const choose = (voice: Speaker) => {
    changeLook({ voice });
    if (canLoad) void loadHumanVoice();
  };

  return (
    <Sheet title="Voices" isTall>
      <h2 className="sheet-title">Voices</h2>
      {canLoad && (
        <p className="people-note">
          Tap a name to use that voice. One download of {voiceMegabytes} MB brings all of them.
        </p>
      )}
      <ul className="voices">
        {speakers.map((speaker) => {
          const { name, about } = humanVoices[speaker];
          const isPlaying = playing === speaker;
          return (
            <li key={speaker}>
              <button
                className="icon"
                aria-label={isPlaying ? `Stop ${name}` : `Hear ${name}`}
                disabled={isVoiceOn}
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
                onClick={() => choose(speaker)}
              >
                {name}
                <span>{about}</span>
              </button>
              {voiceInUse === speaker && <Check size={17} aria-hidden="true" />}
            </li>
          );
        })}
      </ul>
    </Sheet>
  );
}
