import { changeLook, useApp, type Theme } from '../state.ts';
import { canSpeak } from '../words/speech.ts';
import { Sheet } from '../ui/Sheet.tsx';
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

export function LookSheet() {
  const look = useApp((state) => state.look);
  const isText = look.view === 'text';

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
            <button className="letters-book" aria-pressed={look.letters === 'book'} onClick={() => changeLook({ letters: 'book' })}>
              Book letters
            </button>
            <button aria-pressed={look.letters === 'clear'} onClick={() => changeLook({ letters: 'clear' })}>
              Simple letters
            </button>
          </div>
        )}

        {canSpeak() && (
          <div className="choice" role="group" aria-label="Speed of the voice">
            {speeds.map(({ speed, name }) => (
              <button key={speed} aria-pressed={look.speed === speed} onClick={() => changeLook({ speed })}>
                {name}
              </button>
            ))}
          </div>
        )}
      </div>
    </Sheet>
  );
}
