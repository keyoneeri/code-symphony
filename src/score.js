// Draws the score as a page of chant: square notes on a four-line red staff,
// with the code itself as the words being sung.

const NS = 'http://www.w3.org/2000/svg';
const GAP = 9;            // between staff lines
const ROW = 104;          // from one staff to the next
const WORDS = "15px 'IM Fell English', Georgia, serif";

const pen = document.createElement('canvas').getContext('2d');

function node(name, attrs = {}, text) {
  const n = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (text !== undefined) n.textContent = text;
  return n;
}

const clip = (s) => (s.length > 22 ? `${s.slice(0, 21)}…` : s);

const SHAPES = {
  name: (x, y) => node('path', { d: `M${x - 4.5} ${y - 4}q4.5 1.8 9 0v8q-4.5 1.8-9 0z` }),
  keyword: (x, y) => node('path', { d: `M${x - 4.5} ${y - 4}q4.5 1.8 9 0v26h-1.6v-18q-3.6 1.6-7.4 0z` }),
  number: (x, y) => node('path', { d: `M${x} ${y - 6}l5 6l-5 6l-5-6z` }),
  string: (x, y, w) => node('path', { d: `M${x - 4.5} ${y - 5}q${w / 2} 9 ${w} 3v8q${-w / 2} 6 ${-w}-3z` }),
  comment: (x, y) => node('path', { class: 'hollow', d: `M${x - 4} ${y - 3.5}h8v7h-8z` }),
  small: (x, y) => node('path', { d: `M${x} ${y - 3.2}l2.8 3.2l-2.8 3.2l-2.8-3.2z` }),
};

/** Fills `svg` and returns a lookup from "line:token" to the note drawn for it. */
export function drawScore(svg, score, width) {
  svg.replaceChildren();
  const marks = new Map();
  const [left, right] = [10, width - 10];
  pen.font = WORDS;

  const pitchOf = new Map();
  for (const n of score.notes) {
    const key = `${n.line}:${n.token}`;
    if (n.token !== null && !pitchOf.has(key)) pitchOf.set(key, n.midi);
  }
  const heights = [...pitchOf.values()];
  const mid = heights.length ? heights.reduce((a, b) => a + b, 0) / heights.length : 60;
  const place = (midi) => Math.max(-1, Math.min(9, 3 + Math.round(((midi - mid) * 7) / 12 / 1.6)));

  let row = -1;
  let x = 0;
  let top = 0;
  let staff = null;
  const newRow = () => {
    row++;
    top = 34 + row * ROW;
    staff = node('g', { class: 'staff' });
    for (let i = 0; i < 4; i++) staff.append(node('line', { x1: left, x2: right, y1: top + i * GAP, y2: top + i * GAP }));
    // C clef.
    staff.append(node('path', { class: 'ink', d: `M${left + 5} ${top - 4}h6v7h-4v5h4v7h-6z` }));
    svg.append(staff);
    x = left + 28;
  };
  const divider = (cls, extra = 0) => {
    svg.append(node('line', { class: cls, x1: x, x2: x, y1: top - extra, y2: top + GAP * 3 + extra }));
  };
  const repeat = (opening, times) => {
    svg.append(node('line', { class: 'thick', x1: x, x2: x, y1: top, y2: top + GAP * 3 }));
    for (const dy of [GAP, GAP * 2]) svg.append(node('circle', { class: 'ink', cx: x + (opening ? 7 : -7), cy: top + dy, r: 1.9 }));
    if (!opening) svg.append(node('text', { class: 'times', x: x - 2, y: top - 9, 'text-anchor': 'end' }, `×${times}`));
    x += opening ? 16 : 13;
  };

  newRow();
  const opens = new Map(score.loops.map((l) => [l.line + 1, l]));
  const closes = new Map();
  for (const l of score.loops) closes.set(l.end, [...(closes.get(l.end) || []), l]);
  const wrong = new Set(score.errors.map((e) => e.line));

  for (const line of score.lines) {
    if (line.blank) continue;
    if (opens.has(line.n)) { if (x > right - 90) newRow(); repeat(true); }
    line.tokens.forEach((t, i) => {
      const midi = pitchOf.get(`${line.n}:${i}`);
      const words = clip(t.text);
      const w = Math.max(13, pen.measureText(words).width + 6);
      if (x + w > right) newRow();
      const g = node('g', { class: `note ${t.type}${t.bad ? ' bad' : ''}`, 'data-line': line.n });
      if (midi !== undefined) {
        // Punctuation sits quietly on the staff; only sung words climb.
        const shape = SHAPES[t.type] || SHAPES.small;
        const y = top + GAP * 3 - ((SHAPES[t.type] ? place(midi) : 1) * GAP) / 2;
        if (y > top + GAP * 3 + 4 || y < top - 4) g.append(node('line', { class: 'ledger', x1: x - 3, x2: x + 13, y1: y, y2: y }));
        g.append(shape(x + 5, y, Math.min(46, Math.max(16, w - 10))));
        if (t.bad || (wrong.has(line.n) && i === 0)) {
          const s = (line.n * 7 + i) % 5;
          g.prepend(node('path', { class: 'blot', d: `M${x - 6} ${y}c-2-12 ${8 + s}-15 14-9c8-6 17 2 11 9c7 5 0 15-8 11c-5 8-16 4-14-3c-7 1-9-6-3-8z` }));
        }
      }
      g.append(node('text', { x, y: top + GAP * 3 + 38 }, words));
      svg.append(g);
      marks.set(`${line.n}:${i}`, g);
      x += w;
    });
    for (const l of closes.get(line.n) || []) { if (x > right - 20) x = right - 8; else x += 6; repeat(false, l.times); }
    if (!closes.has(line.n)) { x += 5; if (x < right - 4) divider('bar'); x += 8; }
    if (x > right - 40) newRow();
  }

  const height = 34 + (row + 1) * ROW;
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('width', width);
  svg.setAttribute('height', height);
  return marks;
}
