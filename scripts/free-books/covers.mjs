// The covers as SVG, on a page of 384 x 605.
const dots = (points, radius, fill) =>
  points.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="${radius}" fill="${fill}"/>`).join('');

const grapes = dots(
  [
    [132, 300],
    [184, 300],
    [236, 300],
    [288, 300],
    [158, 345],
    [210, 345],
    [262, 345],
    [184, 390],
    [236, 390],
    [210, 435],
  ],
  30,
  '#F3D9FF',
);

// The rows get higher and wider towards the bottom, and every other row is shifted by half a brick.
const brickRoad = Array.from({ length: 11 }, (_, row) => {
  const top = 330 + row * row * 2.55;
  const bottom = 330 + (row + 1) * (row + 1) * 2.55 - 3;
  const halfWidth = (y) => 16 + (y - 330) * 0.62;
  const columns = 4;
  return Array.from({ length: columns + 1 }, (_, column) => {
    const shift = row % 2 === 0 ? 0 : 0.5;
    const start = Math.max(0, (column + shift - 0.5) / columns);
    const end = Math.min(1, (column + shift + 0.5) / columns);
    if (start >= 1) return '';
    const at = (y, part) => 192 - halfWidth(y) + part * 2 * halfWidth(y);
    const gap = 1.5;
    return `<path d="M${at(top, start) + gap} ${top}L${at(top, end) - gap} ${top}L${at(bottom, end) - gap} ${bottom}L${at(bottom, start) + gap} ${bottom}Z" fill="#FFD84A"/>`;
  }).join('');
}).join('');

export const covers = {
  aesop: {
    cloth: '#5B2A86',
    ink: '#FFFFFF',
    art: `<path d="M210 270C206 246 214 226 236 212" stroke="#B7E36B" stroke-width="12" fill="none" stroke-linecap="round"/>
      <path d="M214 250C168 246 146 222 142 190C184 186 212 208 214 250Z" fill="#B7E36B"/>${grapes}`,
  },
  magi: {
    cloth: '#0E5A54',
    ink: '#FFFFFF',
    art: `<path d="M72 330C110 262 274 262 312 330L312 352L72 352Z" fill="#FFB86B"/>
      ${Array.from({ length: 13 }, (_, tooth) => `<rect x="${74 + tooth * 18.9}" y="346" width="9" height="${118 - Math.abs(tooth - 6) * 5}" rx="4.5" fill="#FFB86B"/>`).join('')}
      ${dots(
        [
          [132, 316],
          [172, 303],
          [212, 303],
          [252, 316],
        ],
        7,
        '#0E5A54',
      )}`,
  },
  prince: {
    cloth: '#1C3F94',
    ink: '#FFFFFF',
    art: `<path d="M44 262C120 262 164 300 190 352C214 298 262 254 344 244C300 276 274 316 252 356C236 388 216 402 190 402C160 402 142 380 130 352C112 314 84 282 44 262Z" fill="#FFFFFF"/>
      <path d="M190 396L168 470L196 440L226 468L208 394Z" fill="#FFFFFF"/>
      <rect x="236" y="410" width="26" height="26" transform="rotate(18 249 423)" fill="#FFD84A"/>
      <rect x="286" y="372" width="16" height="16" transform="rotate(-14 294 380)" fill="#FFD84A"/>
      <rect x="92" y="440" width="18" height="18" transform="rotate(30 101 449)" fill="#FFD84A"/>
      <rect x="292" y="462" width="20" height="20" transform="rotate(40 302 472)" fill="#FFD84A"/>
      <rect x="54" y="356" width="14" height="14" transform="rotate(12 61 363)" fill="#FFD84A"/>`,
  },
  alice: {
    cloth: '#E8456B',
    ink: '#FFFFFF',
    art: `<path d="M192 474C150 474 118 446 118 408C118 380 134 358 158 348C128 300 128 236 146 218C168 214 184 262 190 318L194 318C200 262 216 214 238 218C256 236 256 300 226 348C250 358 266 380 266 408C266 446 234 474 192 474Z" fill="#FFFFFF"/>
      <circle cx="166" cy="402" r="8" fill="#E8456B"/><circle cx="218" cy="402" r="8" fill="#E8456B"/>
      <path d="M182 424L202 424L192 436Z" fill="#E8456B"/>`,
  },
  oz: {
    cloth: '#13784B',
    ink: '#FFFFFF',
    art: `<path d="M150 330V250L163 226L176 250V212L192 178L208 212V250L221 226L234 250V330Z" fill="#8FF0B4"/>${brickRoad}`,
  },
  sherlock: {
    cloth: '#22272E',
    ink: '#FFFFFF',
    art: `${Array.from({ length: 7 }, (_, line) => `<rect x="60" y="${246 + line * 34}" width="${line % 3 === 2 ? 170 : 264}" height="7" rx="3.5" fill="#5C6671"/>`).join('')}
      <path d="M236 402L306 474" stroke="#FF8A5C" stroke-width="26" stroke-linecap="round"/>
      <circle cx="180" cy="340" r="78" fill="#F4F7F9" stroke="#FF8A5C" stroke-width="16"/>
      <rect x="124" y="312" width="112" height="13" rx="6.5" fill="#22272E"/><rect x="116" y="346" width="96" height="13" rx="6.5" fill="#22272E"/>`,
  },
};
