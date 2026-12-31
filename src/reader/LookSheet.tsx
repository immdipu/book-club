import { ChevronRight } from 'lucide-react';
import { changeLook, set, type Theme, useApp } from '../state.ts';
import { Sheet } from '../ui/Sheet.tsx';
import { canUseHumanVoice, loadHumanVoice, voiceMegabytes } from '../voice/humanVoice.ts';
import { canReadAloud } from '../voice/speech.ts';
import { humanVoices } from '../voice/voices.ts';
import { SizeControl } from './SizeControl.tsx';

const themes: { id: Theme; name: string }[] = [
  { id: 'white', name: 'White' },
  { id: 'sepia', name: 'Sepia' },
  { id: 'night', name: 'Night' },
];

const speeds = [
  { speed: 0.6, name: 'Slow voice' },
  { speed: 1, name: 'Usual' },
  { speed: 1.3, name: 'Fast' },
];

const voices = [
  { voice: 'woman', name: 'Woman' },
  { voice: 'man', name: 'Man' },
  { voice: 'story', name: 'Storyteller' },
  { voice: 'simple', name: 'Simple' },
] as const;

export function LookSheet() {
  const look = useApp((state) => state.look);
  const humanVoice = useApp((state) => state.humanVoice);
  const progress = useApp((state) => state.humanVoiceProgress);
  const isText = look.view === 'text';
  // Without the human voice on this device, the simple one is used.
  const canLoad = humanVoice === 'no' || humanVoice === 'slow';
  const voiceInUse = canLoad ? 'simple' : look.voice;
  const isInRow = voiceInUse === 'simple' || voices.some(({ voice }) => voice === voiceInUse);
  const otherVoice = isInRow ? null : humanVoices[voiceInUse].name;

  return (
    <Sheet title="Text size and colours">
      <div className="look">
        <div className="choice" role="group" aria-label="How to show the book">
          <button aria-pressed={!isText} onClick={() => changeLook({ view: 'page' })}>
            Page
          </button>
          <button aria-pressed={isText} onClick={() => changeLook({ view: 'text' })}>
            Large text
          </button>
        </div>

        <SizeControl className="size" name={isText ? 'Text size' : 'Page size'} />

        <div className="themes" role="group" aria-label="Paper colour">
          {themes.map((theme) => (
            <button
              key={theme.id}
              data-theme={theme.id}
              aria-pressed={look.theme === theme.id}
              onClick={() => changeLook({ theme: theme.id })}
            >
              <span aria-hidden="true">Aa</span>
              {theme.name}
            </button>
          ))}
        </div>

        {isText && (
          <div className="choice" role="group" aria-label="Letters">
            <button
              className="letters-book"
              aria-pressed={look.letters === 'book'}
              onClick={() => changeLook({ letters: 'book' })}
            >
              Book letters
            </button>
            <button
              aria-pressed={look.letters === 'clear'}
              onClick={() => changeLook({ letters: 'clear' })}
            >
              Simple letters
            </button>
          </div>
        )}

        {canReadAloud() && (
          <div className="choice" role="group" aria-label="Speed of the voice">
            {speeds.map(({ speed, name }) => (
              <button
                key={speed}
                aria-pressed={look.speed === speed}
                onClick={() => changeLook({ speed })}
              >
                {name}
              </button>
            ))}
          </div>
        )}
        {!canUseHumanVoice() && (
          <p className="look-note">
            This device cannot run the human voice, so its own voice reads.
          </p>
        )}
        {canUseHumanVoice() && (
          <>
            <div className="choice" role="group" aria-label="Voice">
              {voices.map(({ voice, name }) => (
                <button
                  key={voice}
                  aria-pressed={voiceInUse === voice}
                  onClick={() => {
                    changeLook({ voice });
                    if (voice !== 'simple' && canLoad) void loadHumanVoice();
                  }}
                >
                  {name}
                </button>
              ))}
            </div>
            <button className="more-voices" onClick={() => set({ sheet: 'voices' })}>
              More voices
              {otherVoice && <span>{otherVoice}</span>}
              <ChevronRight size={16} aria-hidden="true" />
            </button>
            {humanVoice === 'no' && (
              <p className="look-note">
                All but Simple sound human. They load once, {voiceMegabytes} MB.
              </p>
            )}
            {humanVoice === 'loading' && progress < 100 && (
              <p className="look-note">Getting the voice: {progress}%</p>
            )}
          </>
        )}
      </div>
    </Sheet>
  );
}
