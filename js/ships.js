// Generates detailed inline SVG illustrations for each ship.
// Canonical orientation: horizontal, bow pointing LEFT (first placed cell),
// stern at right. viewBox is 1000 x 200 (length x beam); the caller stretches
// it with preserveAspectRatio="none". Vertical ships reuse the same markup
// inside a transpose matrix so proportions stay correct.

const ART = {
  Carrier: {
    beam: 118,
    turrets: [170, 830],
    island: { x: 590, w: 150, h: 66 },
    mast: true,
  },
  Battleship: {
    beam: 104,
    turrets: [190, 810],
    island: { x: 555, w: 100, h: 50 },
    mast: true,
  },
  Cruiser: {
    beam: 86,
    turrets: [215, 785],
    island: { x: 585, w: 66, h: 36 },
    mast: false,
  },
  Submarine: {
    beam: 62,
    turrets: [],
    sail: { x: 470, w: 54, h: 30 },
    mast: false,
  },
  Destroyer: {
    beam: 54,
    turrets: [235, 765],
    island: { x: 615, w: 52, h: 26 },
    mast: false,
  },
};

const CX = 500; // visual center x (hull spans ~26..978)
const CY = 100; // vertical center of viewBox

function hullPath(beam) {
  const t = CY - beam / 2;
  const b = CY + beam / 2;
  return [
    `M 26 ${CY}`,
    `C 50 ${t + 8} 140 ${t} 936 ${t}`,
    `L 964 ${t} Q 978 ${t} 978 ${t + 15}`,
    `L 978 ${b - 15} Q 978 ${b} 964 ${b}`,
    `C 140 ${b} 50 ${b - 8} 26 ${CY} Z`,
  ].join(' ');
}

function deckPath(beam) {
  const t = CY - beam / 2 + 11;
  const b = CY + beam / 2 - 11;
  return [
    `M 78 ${CY}`,
    `C 120 ${t + 3} 190 ${t} 928 ${t}`,
    `L 948 ${t} L 948 ${b} L 928 ${b}`,
    `C 190 ${b} 120 ${b - 3} 78 ${CY} Z`,
  ].join(' ');
}

function turret(x) {
  return [
    `<rect x="${x - 84}" y="${CY - 6}" width="76" height="12" rx="6" fill="#2b3947"/>`,
    `<circle cx="${x}" cy="${CY}" r="31" fill="#31404f" stroke="#62788d" stroke-width="4"/>`,
    `<circle cx="${x}" cy="${CY}" r="15" fill="#202c39"/>`,
    `<circle cx="${x - 8}" cy="${CY - 8}" r="4" fill="#9fc2dd" opacity="0.7"/>`,
  ].join('');
}

function island(art) {
  const { x, w, h } = art.island;
  const y = CY - h / 2;
  const parts = [
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="9" fill="#6e8093" stroke="#46586c" stroke-width="3"/>`,
    // window strip
    `<rect x="${x + 8}" y="${y + h / 2 - 7}" width="${w - 16}" height="9" rx="4" fill="#bfe0ff" opacity="0.75"/>`,
    // funnel
    `<rect x="${x + w * 0.55}" y="${y - 10}" width="${w * 0.3}" height="12" rx="4" fill="#4c5c6e"/>`,
  ];
  if (art.mast) {
    parts.push(
      `<line x1="${x + w / 2}" y1="${y}" x2="${x + w / 2}" y2="${y - 34}" stroke="#46586c" stroke-width="4" stroke-linecap="round"/>`,
      `<circle cx="${x + w / 2}" cy="${y - 38}" r="5" fill="#e05555"/>`
    );
  }
  return parts.join('');
}

function sail(art) {
  const { x, w, h } = art.sail;
  const y = CY - h / 2;
  return [
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="#66788c" stroke="#46586c" stroke-width="3"/>`,
    `<rect x="${x + 7}" y="${y + h / 2 - 6}" width="${w - 14}" height="8" rx="4" fill="#bfe0ff" opacity="0.7"/>`,
    `<line x1="${x + w / 2}" y1="${y}" x2="${x + w / 2}" y2="${y - 22}" stroke="#46586c" stroke-width="4" stroke-linecap="round"/>`,
  ].join('');
}

function wake() {
  return [
    `<path d="M 972 ${CY - 14} q 70 4 150 22" stroke="rgba(255,255,255,0.4)" stroke-width="6" fill="none" stroke-linecap="round"/>`,
    `<path d="M 972 ${CY} q 80 -2 160 0" stroke="rgba(255,255,255,0.32)" stroke-width="8" fill="none" stroke-linecap="round"/>`,
    `<path d="M 972 ${CY + 14} q 70 -4 150 -20" stroke="rgba(255,255,255,0.28)" stroke-width="5" fill="none" stroke-linecap="round"/>`,
    `<path d="M 972 ${CY - 22} q 50 2 110 14" stroke="rgba(255,255,255,0.2)" stroke-width="4" fill="none" stroke-linecap="round"/>`,
  ].join('');
}

// Returns the inner SVG markup for a ship of the given fleet spec.
export function shipArt(spec) {
  const art = ART[spec.name] || ART.Destroyer;
  const parts = [];

  // Water shadow
  parts.push(`<ellipse cx="${CX}" cy="${CY + art.beam * 0.32}" rx="470" ry="15" fill="rgba(3,8,16,0.4)"/>`);

  // Hull
  parts.push(`<path d="${hullPath(art.beam)}" fill="url(#ship-hull)" stroke="#2e3d4d" stroke-width="4"/>`);

  // Deck
  const t = CY - art.beam / 2 + 11;
  const b = CY + art.beam / 2 - 11;
  parts.push(`<path d="${deckPath(art.beam)}" fill="url(#ship-deck)" stroke="#3a4a5c" stroke-width="3"/>`);

  // Deck planking
  for (let x = 150; x <= 890; x += 58) {
    parts.push(
      `<line x1="${x}" y1="${t + 9}" x2="${x}" y2="${b - 9}" stroke="rgba(20,30,42,0.22)" stroke-width="3"/>`
    );
  }
  // Centerline
  parts.push(
    `<line x1="90" y1="${CY}" x2="940" y2="${CY}" stroke="rgba(20,30,42,0.3)" stroke-width="3" stroke-dasharray="14 10"/>`
  );

  // Turrets (barrels point toward the bow = left)
  for (const tx of art.turrets) parts.push(turret(tx));

  // Island or sail
  if (art.island) parts.push(island(art));
  if (art.sail) parts.push(sail(art));

  // Bow pennant
  parts.push(`<path d="M 44 88 l 20 -9 v 18 z" fill="#d64545"/>`);

  // Wake (drawn last so it overlaps the stern edge)
  parts.push(wake());

  return parts.join('');
}

// Full <svg> element for a ship. `horizontal` selects orientation.
export function shipSVG(spec, horizontal, extraClass = '', style = '') {
  const art = shipArt(spec);
  const cls = `ship-svg${extraClass ? ' ' + extraClass : ''}`;
  const st = style ? ` style="${style}"` : '';
  if (horizontal) {
    return (
      `<svg class="${cls}"${st} viewBox="0 0 1000 200" preserveAspectRatio="none" overflow="visible">${art}</svg>`
    );
  }
  return (
    `<svg class="${cls}"${st} viewBox="0 0 200 1000" preserveAspectRatio="none" overflow="visible">` +
    `<g transform="matrix(0 1 1 0 0 0)">${art}</g></svg>`
  );
}
