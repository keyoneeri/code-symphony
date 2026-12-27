import { compose, LANGUAGES, MODES, STEPS } from './composer.js';
import { createSynth, stepSeconds, renderWav } from './synth.js';
import { drawScore } from './score.js';
import { EXAMPLES } from './examples.js';

const $ = (id) => document.getElementById(id);
const code = $('code');
const calm = matchMedia('(prefers-reduced-motion: reduce)');

let score = null;
let marks = new Map();
let tempoTouched = false;

/* ---------- writing things down ---------- */

function el(tag, props = {}, ...children) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...children);
  return n;
}

function writeInk() {
  const wrong = new Set(score.errors.map((e) => e.line));
  const times = new Map(score.loops.map((l) => [l.line, l.times]));
  $('ink').replaceChildren(...score.lines.map((line) => {
    const row = el('div', { className: wrong.has(line.n) && !line.tokens.some((t) => t.bad) ? 'wrong' : '' });
    let at = 0;
    for (const t of line.tokens) {
      if (t.at > at) row.append(line.text.slice(at, t.at));
      row.append(el('span', { className: `${t.type}${t.bad ? ' bad' : ''}`, textContent: t.text }));
      at = t.at + t.text.length;
    }
    row.append(line.text.slice(at) || (line.tokens.length ? '' : '\u200b'));
    return row;
  }));
  $('gutter').replaceChildren(...score.lines.map((line) => {
    const row = el('div');
    if (times.has(line.n)) row.append(el('b', { textContent: `×${times.get(line.n)}` }));
    row.append(String(line.n + 1));
    return row;
  }));
}

function writeFaults() {
  const n = score.errors.length;
  $('faults').replaceChildren(...(n ? [
    el('p', { textContent: n === 1 ? 'One wrong note' : `${n} wrong notes` }),
    ...score.errors.map((e) => {
      const b = el('button', { type: 'button' }, el('b', { textContent: `Line ${e.line + 1}. ` }), e.message);
      b.addEventListener('click', () => goTo(e.line));
      return b;
    }),
  ] : []));
}

function goTo(line) {
  const at = score.lines.slice(0, line).reduce((sum, l) => sum + l.text.length + 1, 0);
  code.focus({ preventScroll: true });
  code.setSelectionRange(at, at + score.lines[line].text.length);
  $('code-scroll').scrollTo({ top: line * 24 - 80 });
}

function draw() {
  const width = Math.max(300, $('score-scroll').clientWidth - 28);
  marks = drawScore($('score'), score, width);
}

function recompose() {
  score = compose(code.value, {
    lang: $('lang').value === 'auto' ? undefined : $('lang').value,
    mode: $('mode').value,
  });
  if (!tempoTouched) $('tempo').value = score.tempo;
  showTempo();
  $('title').textContent = score.title;
  const minutes = score.length * stepSeconds(tempo());
  $('key').textContent = score.notes.length
    ? `in ${score.key}, ${Math.floor(minutes / 60)}:${String(Math.round(minutes % 60)).padStart(2, '0')}${score.cut ? ', cut short because the loops run very long' : ''}`
    : 'Silence. Write something on the left.';
  $('lang').options[0].textContent = `Detected: ${LANGUAGES[score.lang]}`;
  $('play').disabled = $('save').disabled = !score.notes.length;
  writeInk();
  writeFaults();
  draw();
  if (player.on) player.rejoin();
}

/* ---------- performing ---------- */

const tempo = () => Number($('tempo').value);
const showTempo = () => { $('tempo-out').textContent = $('tempo').value; };

const player = {
  on: false, ctx: null, synth: null, level: null, start: 0, index: 0, horizon: 0, step: 0, timer: 0, live: [], shown: new Set(), line: -1,

  async play(from = 0) {
    this.stop();
    this.ctx ??= new AudioContext();
    await this.ctx.resume();
    if (!this.gain) {
      this.gain = this.ctx.createGain();
      this.level = this.ctx.createAnalyser();
      this.level.fftSize = 1024;
      this.gain.connect(this.level).connect(this.ctx.destination);
    }
    this.volume();
    this.synth = createSynth(this.ctx, this.gain);
    this.step = stepSeconds(tempo());
    this.start = this.ctx.currentTime + 0.15 - from * this.step;
    this.index = score.notes.findIndex((n) => n.step >= from);
    this.on = true;
    this.live = [];
    this.pump();
    this.timer = setInterval(() => this.pump(), 60);
    $('play').textContent = 'Restart';
    $('stop').disabled = false;
    requestAnimationFrame(() => this.follow());
  },

  volume() { if (this.gain) this.gain.gain.setTargetAtTime((Number($('volume').value) / 100) ** 1.6 * 1.3, this.ctx.currentTime, 0.03); },
  now() { return (this.ctx.currentTime - this.start) / this.step; },

  /** Hands the next moment of music to the audio clock. Looks further ahead in a hidden tab, where timers are slow. */
  pump() {
    this.horizon = this.ctx.currentTime + (document.hidden ? 2.4 : 0.35);
    while (this.index >= 0 && this.index < score.notes.length) {
      const n = score.notes[this.index];
      const at = this.start + n.step * this.step;
      if (at > this.horizon) return;
      this.index++;
      if (at < this.ctx.currentTime - 0.2) continue;
      this.synth.play(n, Math.max(at, this.ctx.currentTime), this.step);
      if (n.voice !== 'drone') this.live.push({ from: n.step, to: n.step + Math.max(1, Math.min(n.len, STEPS)), line: n.line, key: n.token === null ? null : `${n.line}:${n.token}` });
    }
    if (this.now() > score.length) this.stop();
  },

  /** The code changed mid-performance: carry on from the same moment with the new score. */
  rejoin() {
    if (!score.notes.length) return this.stop();
    const next = (this.horizon - this.start) / this.step;
    this.index = score.notes.findIndex((n) => n.step > next);
    if (this.index < 0) this.index = score.notes.length;
    this.live = [];
    this.shown.clear();
    this.line = -1;
  },

  retime() {
    if (!this.on) return;
    const at = this.now();
    this.step = stepSeconds(tempo());
    this.start = this.ctx.currentTime - at * this.step;
  },

  stop() {
    if (!this.on) return;
    this.on = false;
    clearInterval(this.timer);
    this.synth.silence();
    this.live = [];
    this.light(new Set(), -1);
    document.documentElement.style.setProperty('--loud', 0);
    $('play').textContent = 'Play';
    $('stop').disabled = true;
  },

  light(keys, line) {
    for (const k of this.shown) if (!keys.has(k)) marks.get(k)?.classList.remove('now');
    for (const k of keys) if (!this.shown.has(k)) marks.get(k)?.classList.add('now');
    this.shown = keys;
    if (line === this.line) return;
    $('ink').children[this.line]?.classList.remove('playing');
    this.line = line;
    if (line < 0) return;
    $('ink').children[line]?.classList.add('playing');
    keepInView($('code-scroll'), line * 24 + 12, 24);
    const first = [...keys][0];
    const box = first && marks.get(first)?.getBBox();
    if (box) keepInView($('score-scroll'), box.y - 20, 104);
  },

  follow() {
    if (!this.on) return;
    const now = this.now();
    this.live = this.live.filter((n) => n.to > now);
    const playing = this.live.filter((n) => n.from <= now);
    const latest = playing.filter((n) => n.key).at(-1) || playing.at(-1);
    this.light(new Set(playing.filter((n) => n.key && n.line === latest?.line).map((n) => n.key)), latest ? latest.line : this.line);
    const wave = new Float32Array(this.level.fftSize);
    this.level.getFloatTimeDomainData(wave);
    const rms = Math.sqrt(wave.reduce((s, v) => s + v * v, 0) / wave.length);
    if (!calm.matches) document.documentElement.style.setProperty('--loud', Math.min(1, rms * 4.5).toFixed(3));
    requestAnimationFrame(() => this.follow());
  },
};

function keepInView(box, y, h) {
  if (y < box.scrollTop + 10 || y + h > box.scrollTop + box.clientHeight - 20) {
    box.scrollTo({ top: Math.max(0, y - box.clientHeight * 0.3), behavior: calm.matches ? 'auto' : 'smooth' });
  }
}

/* ---------- controls ---------- */

$('example').append(...EXAMPLES.map((e, i) => el('option', { value: i, textContent: e.name })));
$('lang').append(el('option', { value: 'auto', textContent: 'Detected' }), ...Object.entries(LANGUAGES).map(([value, textContent]) => el('option', { value, textContent })));
$('mode').append(el('option', { value: 'auto', textContent: 'fits the language' }), ...Object.entries(MODES).map(([value, m]) => el('option', { value, textContent: m.name })));

function open(i) {
  player.stop();
  tempoTouched = false;
  $('lang').value = 'auto';
  code.value = EXAMPLES[i].code;
  recompose();
  $('code-scroll').scrollTo(0, 0);
  $('score-scroll').scrollTo(0, 0);
}

let waiting = 0;
code.addEventListener('input', () => { clearTimeout(waiting); waiting = setTimeout(recompose, 160); });
let leaving = false;
code.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { leaving = true; return; }
  if (e.key === 'Tab' && !leaving && !e.shiftKey) {
    e.preventDefault();
    code.setRangeText('  ', code.selectionStart, code.selectionEnd, 'end');
    code.dispatchEvent(new Event('input'));
  }
  leaving = false;
});

$('example').addEventListener('change', () => open(Number($('example').value)));
$('lang').addEventListener('change', recompose);
$('mode').addEventListener('change', recompose);
$('tempo').addEventListener('input', () => { tempoTouched = true; showTempo(); player.retime(); });
$('volume').addEventListener('input', () => player.volume());
$('play').addEventListener('click', () => player.play());
$('stop').addEventListener('click', () => player.stop());
$('score').addEventListener('click', (e) => {
  const line = Number(e.target.closest('.note')?.dataset.line ?? -1);
  const first = score.notes.find((n) => n.line === line);
  if (first) player.play(first.step);
});

$('save').addEventListener('click', async () => {
  const button = $('save');
  button.disabled = true;
  button.textContent = 'Recording…';
  try {
    const blob = await renderWav(score, tempo());
    const a = el('a', { href: URL.createObjectURL(blob), download: `requiem-for-${score.title.toLowerCase().replace(/[^a-z\d]+/g, '-').replace(/^-|-$/g, '') || 'code'}.wav` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    button.textContent = 'Save as WAV';
  } catch {
    button.textContent = 'Could not record. Try again';
  }
  button.disabled = false;
});

let resizing = 0;
addEventListener('resize', () => { clearTimeout(resizing); resizing = setTimeout(draw, 120); });

open(0);
document.fonts?.ready.then(draw);
