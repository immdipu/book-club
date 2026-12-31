import { Minus, Plus } from 'lucide-react';
import { useState } from 'react';
import { useApp } from '../state.ts';
import {
  changeTextSize,
  changeZoom,
  scrollFromArrow,
  textSizeLimits,
  zoomLimits,
} from './page/Pages.tsx';

/** Changes the zoom of the page in percent, or the letter size of the large text. */
export function SizeControl({ className, name }: { className: string; name?: string }) {
  const isText = useApp((state) => state.look.view === 'text');
  const size = useApp(({ look }) =>
    look.view === 'text' ? look.textSize : Math.round(look.zoom * 100),
  );
  const [typed, setTyped] = useState<string | null>(null);
  const { least, most, step } = isText
    ? textSizeLimits
    : { least: zoomLimits.least * 100, most: zoomLimits.most * 100, step: 25 };
  const change = (newSize: number) => {
    if (isText) changeTextSize(newSize);
    else changeZoom(newSize / 100);
  };
  const shown = typed ?? String(size);

  return (
    <div
      className={className}
      role="group"
      aria-label="Size"
      // Without a name it lies on top of the page, and the wheel should still scroll the page.
      onWheel={name ? undefined : scrollFromArrow}
    >
      <button
        aria-label="Smaller"
        disabled={size <= least}
        onClick={() => change((Math.ceil(size / step) - 1) * step)}
      >
        <Minus size={16} aria-hidden="true" />
      </button>
      <label>
        {name}
        <input
          type="text"
          inputMode="numeric"
          enterKeyHint="done"
          autoComplete="off"
          aria-label={isText ? 'Text size' : 'Page size in percent'}
          style={{ width: `${Math.max(1, shown.length)}ch` }}
          value={shown}
          onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => {
            const digits = event.target.value.replace(/\D/g, '').slice(0, 3);
            setTyped(digits);
            // While someone types 150, the 1 alone is not a size yet.
            if (Number(digits) >= least) change(Number(digits));
          }}
          onBlur={() => {
            if (typed) change(Number(typed));
            setTyped(null);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur();
            if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
            event.preventDefault();
            setTyped(null);
            change(size + (event.key === 'ArrowUp' ? 1 : -1));
          }}
        />
        {!isText && <span>%</span>}
      </label>
      <button
        aria-label="Bigger"
        disabled={size >= most}
        onClick={() => change((Math.floor(size / step) + 1) * step)}
      >
        <Plus size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
