/**
 * The game's small icons, drawn as inline SVG so they work offline and can be
 * used both in the HTML interface and (as textures) on the map.
 */

const wrap = (body: string, viewBox = '0 0 32 32'): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="32" height="32">${body}</svg>`;

const OUTLINE = 'stroke="#1b2430" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"';

export const ICONS = {
  food: wrap(
    `<path d="M16 9c-6-3-11 1-11 8 0 6 4 11 8 11 1.400 0 2-.6 3-.6s1.600.6 3 .6c4 0 8-5 8-11 0-7-5-11-11-8z" fill="#e5533d" ${OUTLINE}/>` +
    `<path d="M16 9c0-3 1-5 3-6" fill="none" ${OUTLINE}/>` +
    `<path d="M17 6c3-3 7-2 8 0-2 2-6 3-8 0z" fill="#6cc04a" ${OUTLINE}/>` +
    `<ellipse cx="11" cy="15" rx="2" ry="3" fill="#fff" opacity=".35"/>`
  ),
  gold: wrap(
    `<ellipse cx="16" cy="21" rx="11" ry="6" fill="#c98a12" ${OUTLINE}/>` +
    `<ellipse cx="16" cy="18" rx="11" ry="6" fill="#f6c343" ${OUTLINE}/>` +
    `<ellipse cx="16" cy="13" rx="9" ry="5" fill="#c98a12" ${OUTLINE}/>` +
    `<ellipse cx="16" cy="10.500" rx="9" ry="5" fill="#ffd866" ${OUTLINE}/>` +
    `<ellipse cx="13" cy="9.500" rx="3" ry="1.300" fill="#fff" opacity=".5"/>`
  ),
  oil: wrap(
    `<path d="M16 3c5 7 9 11 9 16a9 9 0 0 1-18 0c0-5 4-9 9-16z" fill="#39414f" stroke="#c3cedd" stroke-width="1.6" stroke-linejoin="round"/>` +
    `<path d="M11 19c0 3 2 5 4 5.500" fill="none" stroke="#c3cedd" stroke-width="2" stroke-linecap="round"/>`
  ),
  crown: wrap(
    `<path d="M5 24l-2-13 7 5 6-10 6 10 7-5-2 13z" fill="#b57bff" ${OUTLINE}/>` +
    `<rect x="5" y="23" width="22" height="4" rx="1.500" fill="#8a4be0" ${OUTLINE}/>` +
    `<circle cx="16" cy="18" r="2" fill="#ffe27a"/>`
  ),
  medal: wrap(
    `<path d="M10 3h12l-3 10h-6z" fill="#4f8de0" ${OUTLINE}/>` +
    `<circle cx="16" cy="20" r="8" fill="#f6c343" ${OUTLINE}/>` +
    `<path d="M16 15.500l1.500 3 3.300.4-2.400 2.300.6 3.300-3-1.600-3 1.600.6-3.300-2.400-2.300 3.300-.4z" fill="#fff5cf"/>`
  ),
  worker: wrap(
    `<path d="M9 13h14l2 4-5 12h-8L7 17z" fill="#b9793f" ${OUTLINE}/>` +
    `<rect x="14" y="2" width="4" height="13" rx="1.500" fill="#8b5a2b" ${OUTLINE}/>` +
    `<rect x="7" y="3" width="18" height="6" rx="2" fill="#aeb8c4" ${OUTLINE}/>`
  ),
  army: wrap(
    `<path d="M16 3l11 4v8c0 7-5 12-11 14C10 27 5 22 5 15V7z" fill="#d9534f" ${OUTLINE}/>` +
    `<path d="M16 7v18M9 14h14" stroke="#fff" stroke-width="2.500" stroke-linecap="round"/>`
  ),
  build: wrap(
    `<rect x="14" y="12" width="4" height="18" rx="1.500" transform="rotate(-40 16 16)" fill="#8b5a2b" ${OUTLINE}/>` +
    `<path d="M8 5l12-1 6 6-5 5-4-4-6 1z" fill="#aeb8c4" ${OUTLINE}/>`
  ),
  attack: wrap(
    `<path d="M5 5l4 1 14 14-3 3L6 9z" fill="#dfe6ee" ${OUTLINE}/>` +
    `<path d="M27 5l-4 1L9 20l3 3L26 9z" fill="#dfe6ee" ${OUTLINE}/>` +
    `<path d="M6 22l4 4M22 26l4-4M5 27l4-4M27 27l-4-4" stroke="#8b5a2b" stroke-width="3" stroke-linecap="round"/>`
  ),
  goals: wrap(
    `<rect x="6" y="4" width="20" height="24" rx="3" fill="#f3e3bd" ${OUTLINE}/>` +
    `<path d="M10 11l2 2 4-4M10 19l2 2 4-4" fill="none" stroke="#3f9b4b" stroke-width="2.200" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<path d="M19 12h4M19 20h4" stroke="#1b2430" stroke-width="2" stroke-linecap="round"/>`
  ),
  log: wrap(
    `<path d="M7 5h15l4 4v18H7z" fill="#f3e3bd" ${OUTLINE}/>` +
    `<path d="M11 12h10M11 17h10M11 22h6" stroke="#1b2430" stroke-width="2" stroke-linecap="round"/>`
  ),
  ranks: wrap(
    `<rect x="4" y="16" width="7" height="12" fill="#aeb8c4" ${OUTLINE}/>` +
    `<rect x="12.500" y="8" width="7" height="20" fill="#f6c343" ${OUTLINE}/>` +
    `<rect x="21" y="19" width="7" height="9" fill="#c98a5a" ${OUTLINE}/>`
  ),
  star: wrap(
    `<path d="M16 3l4 8.500 9.300 1.200-6.800 6.500 1.700 9.300L16 24l-8.200 4.500 1.700-9.300L2.700 12.700 12 11.500z" fill="#ffd34d" ${OUTLINE}/>`
  ),
  starOff: wrap(
    `<path d="M16 3l4 8.500 9.300 1.200-6.800 6.500 1.700 9.300L16 24l-8.200 4.500 1.700-9.300L2.700 12.700 12 11.500z" fill="#3a4656" ${OUTLINE}/>`
  ),
  shield: wrap(
    `<path d="M16 3l11 4v8c0 7-5 12-11 14C10 27 5 22 5 15V7z" fill="#5ec8ff" ${OUTLINE}/>` +
    `<path d="M16 6v20c4-2 8-6 8-11V9z" fill="#fff" opacity=".28"/>`
  ),
  lock: wrap(
    `<path d="M10 14V10a6 6 0 0 1 12 0v4" fill="none" stroke="#1b2430" stroke-width="3"/>` +
    `<rect x="7" y="14" width="18" height="14" rx="3" fill="#aeb8c4" ${OUTLINE}/>`
  ),
  clock: wrap(
    `<circle cx="16" cy="16" r="12" fill="#f3f6fa" ${OUTLINE}/>` +
    `<path d="M16 9v7l5 3" fill="none" stroke="#1b2430" stroke-width="2.400" stroke-linecap="round"/>`
  ),
  sound: wrap(
    `<path d="M5 12h5l7-6v20l-7-6H5z" fill="#dfe6ee" ${OUTLINE}/>` +
    `<path d="M21 11c2 2 2 8 0 10M24 8c4 4 4 12 0 16" fill="none" stroke="#dfe6ee" stroke-width="2.200" stroke-linecap="round"/>`
  ),
  mute: wrap(
    `<path d="M5 12h5l7-6v20l-7-6H5z" fill="#dfe6ee" ${OUTLINE}/>` +
    `<path d="M22 12l7 8M29 12l-7 8" stroke="#ff7a6b" stroke-width="2.600" stroke-linecap="round"/>`
  ),
  gear: wrap(
    `<path d="M14 3h4l1 4 3 1.500 3.500-2 3 3-2 3.500L28 16l-1.500 3 2 3.500-3 3-3.500-2L19 25l-1 4h-4l-1-4-3-1.500-3.500 2-3-3 2-3.500L4 16l1.500-3-2-3.500 3-3 3.500 2L13 7z" fill="#aeb8c4" ${OUTLINE}/>` +
    `<circle cx="16" cy="16" r="4.500" fill="#18222f"/>`
  ),
  close: wrap(`<path d="M8 8l16 16M24 8L8 24" stroke="#fff" stroke-width="4" stroke-linecap="round"/>`),
  check: wrap(`<path d="M6 17l7 7 13-15" fill="none" stroke="#fff" stroke-width="4.500" stroke-linecap="round" stroke-linejoin="round"/>`),
  up: wrap(`<path d="M16 5l10 11h-6v11h-8V16H6z" fill="#7be07f" ${OUTLINE}/>`),
  move: wrap(
    `<path d="M16 3l5 6h-3v5h5v-3l6 5-6 5v-3h-5v5h3l-5 6-5-6h3v-5H9v3l-6-5 6-5v3h5V9h-3z" fill="#dfe6ee" ${OUTLINE}/>`
  ),
  trash: wrap(
    `<path d="M8 10h16l-1.500 18h-13z" fill="#ff7a6b" ${OUTLINE}/>` +
    `<path d="M5 9h22M12 9V5h8v4" fill="none" stroke="#1b2430" stroke-width="2.400" stroke-linecap="round"/>`
  ),
  research: wrap(
    `<path d="M12 4h8M13 4v9L5 26a2 2 0 0 0 2 3h18a2 2 0 0 0 2-3l-8-13V4" fill="#cfe9ff" ${OUTLINE}/>` +
    `<path d="M9 21h14l3 5a1 1 0 0 1-1 1.500H7A1 1 0 0 1 6 26z" fill="#5ec8ff"/>`
  ),
  trade: wrap(
    `<path d="M5 11h18l-4-5M27 21H9l4 5" fill="none" stroke="#f6c343" stroke-width="3.200" stroke-linecap="round" stroke-linejoin="round"/>`
  ),
  bless: wrap(
    `<circle cx="16" cy="16" r="6" fill="#ffe27a" ${OUTLINE}/>` +
    `<path d="M16 2v5M16 25v5M2 16h5M25 16h5M6 6l3.500 3.500M22.500 22.500L26 26M26 6l-3.500 3.500M9.500 22.500L6 26" stroke="#ffc94d" stroke-width="2.600" stroke-linecap="round"/>`
  ),
  flag: wrap(
    `<path d="M8 4v25" stroke="#d7dde6" stroke-width="3" stroke-linecap="round"/>` +
    `<path d="M9 5h16l-4 5 4 5H9z" fill="#ff7a6b" ${OUTLINE}/>`
  ),
  replay: wrap(
    `<path d="M6 16a10 10 0 1 1 3 7" fill="none" stroke="#dfe6ee" stroke-width="3" stroke-linecap="round"/>` +
    `<path d="M4 9v8h8z" fill="#dfe6ee"/>` +
    `<path d="M14 12l7 4-7 4z" fill="#dfe6ee"/>`
  ),
  home: wrap(
    `<path d="M4 16L16 5l12 11" fill="none" stroke="#1b2430" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<path d="M7 15l9-8 9 8v12H7z" fill="#f3e3bd" ${OUTLINE}/>` +
    `<rect x="13.500" y="19" width="5" height="8" fill="#8b5a2b"/>`
  ),
} as const;

export type IconName = keyof typeof ICONS;

/** HTML for an icon, sized by the surrounding font size unless a class says otherwise. */
export function icon(name: IconName, className = ''): string {
  return `<span class="ico ${className}">${ICONS[name]}</span>`;
}

export function iconDataUrl(name: IconName): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(ICONS[name])}`;
}
