import { Minus, Plus } from 'lucide-react';
import { changeLook, useApp, type Theme } from '../state.ts';
import { Sheet } from '../ui/Sheet.tsx';
import { changeTextSize, changeZoom } from './Pages.tsx';

const themes: { id: Theme; name: string }[] = [
  { id: 'white', name: 'White' },
  { id: 'sepia', name: 'Sepia' },
  { id: 'night', name: 'Night' },
];

export function LookSheet() {
  const look = useApp((state) => state.look);
  const isText = look.view === 'text';
  const bigger = () => (isText ? changeTextSize(look.textSize + 2) : changeZoom(look.zoom + 0.25));
  const smaller = () => (isText ? changeTextSize(look.textSize - 2) : changeZoom(look.zoom - 0.25));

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

        <div className="size">
          <button aria-label="Smaller" onClick={smaller} disabled={isText ? look.textSize <= 15 : look.zoom <= 1}>
            <Minus size={17} aria-hidden="true" />
          </button>
          <span>{isText ? 'Text size' : `Page size ${Math.round(look.zoom * 100)}%`}</span>
          <button aria-label="Bigger" onClick={bigger} disabled={isText ? look.textSize >= 40 : look.zoom >= 4}>
            <Plus size={17} aria-hidden="true" />
          </button>
        </div>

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
      </div>
    </Sheet>
  );
}
