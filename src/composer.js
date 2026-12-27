// Reads source code and writes music. No audio here: the result is a plain score
// that src/synth.js performs and src/score.js draws.

const KEYWORDS = {
  js: 'async await break case catch class const continue debugger default delete do else enum export extends finally for from function if implements import in instanceof interface let new of return static super switch this throw try type typeof var void while yield',
  python: 'and as assert async await break class continue def del elif else except finally for from global if import in is lambda match nonlocal not or pass raise return try while with yield',
  c: 'auto bool break case catch char class const continue default delete do double else enum extern final float fn for func go goto if impl import include inline int let long loop match mod mut namespace new package private protected pub public return short signed sizeof static string struct switch template this throw try type typedef union unsigned use using var virtual void while',
  ruby: 'begin break case class def do each else elsif end ensure for if in loop module next puts redo require rescue return self then unless until when while yield',
};

export const LANGUAGES = {
  js: 'JavaScript or TypeScript', python: 'Python', c: 'C, Rust, Go or Java', ruby: 'Ruby', plain: 'Plain text',
};

export const MODES = {
  minor: { name: 'natural minor', steps: [0, 2, 3, 5, 7, 8, 10] },
  harmonic: { name: 'harmonic minor', steps: [0, 2, 3, 5, 7, 8, 11] },
  dorian: { name: 'Dorian', steps: [0, 2, 3, 5, 7, 9, 10] },
  phrygian: { name: 'Phrygian', steps: [0, 1, 3, 5, 7, 8, 10] },
  byzantine: { name: 'Byzantine', steps: [0, 1, 4, 5, 7, 8, 11] },
  major: { name: 'major', steps: [0, 2, 4, 5, 7, 9, 11] },
};

const MODE_OF = { js: 'harmonic', python: 'phrygian', c: 'minor', ruby: 'dorian', plain: 'minor' };
const PITCH = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const ROOTS = [2, 4, 9, 7, 0, 5];            // D E A G C F
const PROGRESSION = [0, 5, 3, 4, 0, 2, 3, 4]; // i VI iv V i III iv V
export const STEPS = 8;                       // sixteenth-notes per line of code
const MAX_LINES = 420;                        // unrolled; keeps nested loops finite

export function hash(text) {
  let h = 2166136261;
  for (const ch of String(text)) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
  return h >>> 0;
}

export function detectLanguage(src) {
  const score = { js: 0, python: 0, c: 0, ruby: 0 };
  const count = (re) => (src.match(re) || []).length;
  score.python += count(/^\s*(def|class|if|elif|else|for|while|try|except|with)\b.*:\s*(#.*)?$/gm) * 2 + count(/\bself\b|\bNone\b|\bprint\(/g);
  score.js += count(/\b(const|let|function|=>|===|console\.)/g) * 1.5 + count(/=>|===|\$\{/g);
  score.c += count(/#include|\b(int|void|char|fn|mut|func|package|public|println!|printf|struct|impl)\b/g) * 1.5 + count(/::|->|&mut/g);
  score.ruby += count(/^\s*end\b/gm) * 2 + count(/\bputs\b|\.each\b|\bdo \|/g) * 2;
  const [best, points] = Object.entries(score).sort((a, b) => b[1] - a[1])[0];
  return points >= 1.5 ? best : 'plain';
}

/* ---------- reading ---------- */

const OPEN = { '(': ')', '[': ']', '{': '}' };
const CLOSE = new Set([')', ']', '}']);

/** Splits source into lines of tokens, and collects the mistakes it trips over. */
export function read(src, lang) {
  const words = new Set((KEYWORDS[lang] || '').split(' '));
  const hashComments = lang === 'python' || lang === 'ruby';
  const slashComments = lang === 'js' || lang === 'c';
  const lines = src.replace(/\r\n?/g, '\n').split('\n').map((text, i) => ({ n: i, text, tokens: [], depth: 0, blank: !text.trim() }));
  const errors = [];
  const stack = [];
  let carry = null; // an open block comment or multi-line string

  const fault = (line, message) => {
    if (!errors.some((e) => e.line === line && e.message === message)) errors.push({ line, message });
  };

  const leftOpen = (o) => {
    lines[o.line].tokens[o.token].bad = true;
    fault(o.line, `This ${o.ch} is never closed.`);
  };

  for (const line of lines) {
    const s = line.text;
    const add = (type, from, to, extra) => line.tokens.push({ type, text: s.slice(from, to), at: from, ...extra });
    let i = 0;
    while (i < s.length || (carry && i === 0 && s.length === 0)) {
      if (carry) {
        const end = s.indexOf(carry.close, i);
        const to = end < 0 ? s.length : end + carry.close.length;
        if (s.slice(i, to).trim()) add(carry.type, i, to);
        if (end >= 0) carry = null;
        i = to;
        if (!s.length) break;
        continue;
      }
      const ch = s[i];
      const two = s.slice(i, i + 2);
      if (/\s/.test(ch)) { i++; continue; }
      if (hashComments && ch === '#') { add('comment', i, s.length); break; }
      if (slashComments && two === '//') { add('comment', i, s.length); break; }
      if (slashComments && two === '/*') { carry = { type: 'comment', close: '*/', line: line.n }; const end = s.indexOf('*/', i + 2); const to = end < 0 ? s.length : end + 2; add('comment', i, to); if (end >= 0) carry = null; i = to; continue; }
      if (lang === 'python' && (s.startsWith('"""', i) || s.startsWith("'''", i))) {
        const q = s.slice(i, i + 3);
        const end = s.indexOf(q, i + 3);
        add('string', i, end < 0 ? s.length : end + 3);
        if (end < 0) { carry = { type: 'string', close: q, line: line.n }; break; }
        i = end + 3;
        continue;
      }
      if (ch === '`' && lang === 'js') {
        const end = s.indexOf('`', i + 1);
        add('string', i, end < 0 ? s.length : end + 1);
        if (end < 0) { carry = { type: 'string', close: '`', line: line.n }; break; }
        i = end + 1;
        continue;
      }
      if (lang !== 'plain' && (ch === '"' || ch === "'")) {
        // Rust lifetimes ('a) and C char literals are not worth an argument.
        if (ch === "'" && lang === 'c' && !/^'(\\.|[^\\'])'/.test(s.slice(i))) { i++; continue; }
        let j = i + 1;
        while (j < s.length && s[j] !== ch) j += s[j] === '\\' ? 2 : 1;
        const closed = j < s.length;
        add('string', i, closed ? j + 1 : s.length, closed ? {} : { bad: true });
        if (!closed) fault(line.n, `This string never closes. It is missing its ${ch}`);
        i = closed ? j + 1 : s.length;
        continue;
      }
      const word = /^[\p{L}_$][\p{L}\p{N}_$]*/u.exec(s.slice(i));
      if (word) { add(words.has(word[0]) ? 'keyword' : 'name', i, i + word[0].length); i += word[0].length; continue; }
      const number = /^(0x[\da-f_]+|\d[\d_]*(\.\d+)?(e[+-]?\d+)?)/i.exec(s.slice(i));
      if (number) { add('number', i, i + number[0].length); i += number[0].length; continue; }
      if (lang !== 'plain' && OPEN[ch]) { stack.push({ ch, line: line.n, token: line.tokens.length }); add('open', i, i + 1); i++; continue; }
      if (lang !== 'plain' && CLOSE.has(ch)) {
        const partner = stack.findLastIndex((o) => OPEN[o.ch] === ch);
        add('close', i, i + 1, partner < 0 ? { bad: true } : {});
        if (partner >= 0) {
          // Anything opened after the partner was left open: blame that line, not this one.
          for (const o of stack.splice(partner).slice(1)) leftOpen(o);
        } else if (!stack.length) fault(line.n, `This ${ch} closes nothing.`);
        else fault(line.n, `This ${ch} does not match the ${stack.at(-1).ch} on line ${stack.at(-1).line + 1}.`);
        i++;
        continue;
      }
      const op = /^([+\-*/%=<>!&|^~?:.@\\]+)/.exec(s.slice(i));
      if (op && lang !== 'plain') { add('operator', i, i + op[0].length); i += op[0].length; continue; }
      add('mark', i, i + 1);
      i++;
    }
    if (line.tokens.length) line.blank = false;
  }

  stack.forEach(leftOpen);
  if (carry) fault(carry.line, carry.type === 'comment' ? 'This comment never ends.' : 'This string never closes.');

  // Depth, from whatever indentation the author actually used.
  const width = (l) => /^\s*/.exec(l.text)[0].replace(/\t/g, '    ').length;
  const widths = lines.filter((l) => !l.blank).map(width).filter((w) => w > 0);
  const unit = Math.max(1, Math.min(8, ...(widths.length ? widths : [4])));
  for (const l of lines) l.depth = l.blank ? 0 : Math.round(width(l) / unit);

  if (lang === 'python') checkPython(lines, fault);
  if (lang === 'js' || lang === 'c') checkBraces(lines, lang, fault);
  errors.sort((a, b) => a.line - b.line);
  return { lines, errors };
}

function checkPython(lines, fault) {
  let depth = 0;
  for (const l of lines) {
    const code = l.tokens.filter((t) => t.type !== 'comment');
    const wasOpen = depth > 0;
    for (const t of code) depth = Math.max(0, depth + (t.type === 'open' ? 1 : t.type === 'close' ? -1 : 0));
    if (!code.length || wasOpen || depth > 0) continue;
    const first = code[0].text;
    const last = code.at(-1).text;
    if (/^(if|elif|else|for|while|def|class|try|except|finally|with)$/.test(first) && !code.some((t) => t.type === 'operator' && t.text.includes(':')) && last !== '\\') {
      fault(l.n, `“${first}” needs a colon at the end of the line.`);
    }
    if (/^ *\t| \t/.test(/^\s*/.exec(l.text)[0])) fault(l.n, 'Tabs and spaces are mixed in this indent.');
  }
}

function checkBraces(lines, lang, fault) {
  for (const l of lines) {
    const code = l.tokens.filter((t) => t.type !== 'comment');
    for (let i = 0; i < code.length; i++) {
      const [t, next] = [code[i], code[i + 1]];
      if (!next) continue;
      if (lang === 'js' && t.type === 'keyword' && /^(if|while|switch)$/.test(t.text) && next.text !== '(') fault(l.n, `“${t.text}” needs a ( after it.`);
      if (t.type === 'operator' && next.type === 'operator' && /^(=|\+|\*|\/|%|==|===)$/.test(t.text) && /^(=|\*|\/|%|==|===)$/.test(next.text)) fault(l.n, `“${t.text} ${next.text}” is two operators with nothing between them.`);
      if (t.text === ',' && next.text === ',') fault(l.n, 'Two commas in a row.');
    }
  }
}

/* ---------- structure ---------- */

/** How often a loop's body is played. Real counts are honoured up to four. */
export function loopCount(line) {
  const code = line.tokens.filter((t) => t.type !== 'comment');
  const text = code.map((t) => t.text).join(' ');
  const isLoop = code.some((t, i) => t.type === 'keyword' && (/^(for|while|loop|until)$/.test(t.text) || (t.text === 'do' && i === 0) || (t.text === 'each')))
    || /\. (forEach|map|filter|reduce|each|times|flatMap|some|every)\b/.test(text);
  if (!isLoop) return 1;
  const numbers = code.filter((t) => t.type === 'number').map((t) => Number(t.text.replace(/_/g, ''))).filter((n) => n > 1);
  const n = numbers.length ? Math.max(...numbers) : 2 + (hash(text) % 2);
  return Math.min(4, Math.max(2, n));
}

function blockEnd(lines, i) {
  let end = i;
  for (let j = i + 1; j < lines.length; j++) {
    if (lines[j].blank) continue;
    if (lines[j].depth <= lines[i].depth) break;
    end = j;
  }
  return end;
}

const FUNCTION = /\b(function|def|fn|func|class|struct|impl|interface|module)\b|=>\s*\{?\s*$/;

/** The order lines are performed in: loop bodies repeat, blank lines rest. */
export function unroll(lines) {
  const order = [];
  const loops = [];
  const walk = (from, to, ctx) => {
    for (let i = from; i <= to && order.length < MAX_LINES; i++) {
      const line = lines[i];
      const branch = /^\s*[})]*\s*(else|elif|elsif|except|catch)\b/.test(line.text) ? 'else' : /^\s*(if|unless|try)\b/.test(line.text) ? 'if' : null;
      const pan = branch === 'else' ? 0.55 : branch === 'if' ? -0.55 : ctx.pan;
      order.push({ line: i, pass: ctx.pass, looping: ctx.looping, pan });
      const end = blockEnd(lines, i);
      if (end === i) continue;
      const times = loopCount(line);
      if (times > 1) {
        const plays = ctx.looping ? Math.min(2, times) : times;
        loops.push({ line: i, end, times: plays });
        for (let k = 0; k < plays && order.length < MAX_LINES; k++) walk(i + 1, end, { pass: k, looping: ctx.looping + 1, pan });
      } else walk(i + 1, end, { ...ctx, pan });
      i = end;
    }
  };
  walk(0, lines.length - 1, { pass: 0, looping: 0, pan: 0 });
  const seen = new Map();
  for (const l of loops) if (!seen.has(l.line)) seen.set(l.line, l);
  return { order, loops: [...seen.values()], cut: order.length >= MAX_LINES };
}

/* ---------- writing ---------- */

/**
 * Returns { title, key, tempo, lines, errors, loops, notes, length }.
 * Each note: { step, voice, midi, len, gain, pan, line, token }. Steps are sixteenths.
 */
export function compose(src, { lang = detectLanguage(src), mode = 'auto', root = null } = {}) {
  const { lines, errors } = read(src, lang);
  const seed = hash(src.trim());
  const modeId = MODES[mode] ? mode : MODE_OF[lang];
  const steps = MODES[modeId].steps;
  const tonic = root ?? ROOTS[seed % ROOTS.length];
  const { order, loops, cut } = unroll(lines);
  const bad = new Set(errors.map((e) => e.line));

  /** Scale degree to MIDI; degree 0 is the tonic around middle C. */
  const pitch = (degree, octave = 0) => {
    const d = Math.round(degree);
    return 60 + tonic - (tonic > 6 ? 12 : 0) + steps[((d % 7) + 7) % 7] + 12 * (Math.floor(d / 7) + octave);
  };

  const notes = [];
  const put = (step, voice, midi, len, gain, at, token, extra) => notes.push({ step, voice, midi, len, gain, pan: at.pan, line: at.line, token, ...extra });
  const known = new Set();
  const current = [];
  let step = 0;
  let bar = 0;

  for (const at of order) {
    const line = lines[at.line];
    if (line.blank) { step += STEPS / 2; continue; }
    const code = line.tokens.filter((t) => t.type !== 'comment');
    const opens = FUNCTION.test(line.text) && code.length > 0;
    if (opens) bar = 0;
    const chord = PROGRESSION[Math.floor(bar / 2) % PROGRESSION.length];
    const lift = Math.min(6, line.depth) * 2 + (at.pass % 2 ? 2 : 0);

    if (opens) {
      put(step, 'toll', pitch(chord, -2), STEPS * 3, 0.8, { ...at, pan: 0 }, 0);
      const name = code.find((t) => t.type === 'name');
      if (name) { known.add(name.text); current.push({ name: name.text, depth: line.depth }); }
    }
    while (current.length && !opens && line.depth <= current.at(-1).depth) current.pop();

    // The organ holds the harmony under every line.
    if (code.length) {
      for (const tone of [0, 2, 4]) put(step, 'organ', pitch(chord + tone, -1), STEPS, tone ? 0.26 : 0.36, { ...at, pan: 0 }, null);
      if (bar % 2 === 0) put(step, 'organ', pitch(chord, -2), STEPS * 2, 0.5, { ...at, pan: 0 }, null);
    }

    const sung = line.tokens.filter((t) => t.type !== 'mark' && t.type !== 'close' || t.bad).slice(0, 16);
    const span = sung.length > STEPS ? STEPS / sung.length : 1;
    sung.forEach((t, i) => {
      const token = line.tokens.indexOf(t);
      const when = step + i * span;
      const h = hash(t.text);
      const tone = [0, 2, 4, 7][h % 4];
      if (t.type === 'name') {
        const midi = pitch(chord + tone + lift);
        put(when, 'pluck', midi, 3, 0.6, at, token);
        // A function calling itself hears itself.
        if (current.some((f) => f.name === t.text) && !opens) for (const e of [1, 2]) put(when + e * 1.5, 'pluck', midi + 12, 2, 0.3 / e, { ...at, pan: e % 2 ? 0.7 : -0.7 }, token);
      } else if (t.type === 'keyword') put(when, /^(return|break|end|throw|raise|yield)$/.test(t.text) ? 'cadence' : 'bass', pitch(chord, -2) + 12, 4, 0.62, { ...at, pan: 0 }, token);
      else if (t.type === 'number') put(when, 'bell', pitch((Number(t.text.replace(/_/g, '')) || 0) % 7 + lift, 1), 6, 0.36, at, token);
      else if (t.type === 'string') put(when, 'choir', pitch(chord + tone + Math.min(4, lift)), Math.min(14, 4 + t.text.length / 3), 0.42, at, token);
      else if (t.type === 'comment') put(when, 'whisper', pitch(chord), Math.min(14, 6 + t.text.length / 8), 0.3, { ...at, pan: (h % 9) / 6 - 0.7 }, token);
      else if (t.type === 'open') put(when, t.text === '{' ? 'drum' : 'tick', pitch(chord, -2), 1, t.text === '{' ? 0.6 : 0.22, { ...at, pan: 0 }, token);
      else put(when, 'tick', pitch(chord), 1, 0.3, at, token);
    });

    if (at.looping) {
      put(step, 'drum', pitch(chord, -2), 2, 0.7, { ...at, pan: 0 }, null);
      put(step + 1.5, 'drum', pitch(chord, -2), 2, 0.4, { ...at, pan: 0 }, null);
      for (let s = 0; s < STEPS; s += at.looping > 1 ? 1 : 2) put(step + s, 'tick', 90, 1, s % 4 ? 0.14 : 0.26, { ...at, pan: s % 4 ? 0.3 : -0.3 }, null);
    }
    if (bad.has(at.line)) put(step, 'sour', pitch(chord + lift), STEPS + 2, 0.5, { ...at, pan: 0 }, null);

    step += STEPS;
    bar++;
  }

  // A bracket left open keeps a wrong note sounding until the very end.
  const open = errors.filter((e) => /never closed|never closes|never ends/.test(e.message));
  if (open.length && notes.length) {
    const first = notes.find((n) => n.line === open[0].line);
    if (first) notes.push({ step: first.step, voice: 'drone', midi: pitch(0, -2) + 1, len: step - first.step + STEPS, gain: 0.34, pan: 0, line: open[0].line, token: null });
  } else if (notes.length) {
    for (const tone of [0, 2, 4, 7]) notes.push({ step, voice: 'organ', midi: pitch(tone, -1), len: STEPS * 2, gain: 0.36, pan: 0, line: lines.length - 1, token: null });
    notes.push({ step, voice: 'toll', midi: pitch(0, -2), len: STEPS * 3, gain: 0.7, pan: 0, line: lines.length - 1, token: null });
  }
  notes.sort((a, b) => a.step - b.step);

  const filled = lines.filter((l) => !l.blank);
  const density = filled.reduce((n, l) => n + l.tokens.length, 0) / Math.max(1, filled.length);
  return {
    title: titleOf(lines),
    lang, mode: modeId,
    key: `${PITCH[tonic]} ${MODES[modeId].name}`,
    tempo: Math.round(Math.min(112, Math.max(66, 62 + density * 5))),
    lines, errors, loops, cut, notes,
    order: order.map((o) => o.line),
    length: notes.length ? step + STEPS * 2 : 0,
  };
}

function titleOf(lines) {
  for (const l of lines) {
    const m = /\b(?:function|def|fn|func|class|struct|module)\s+([\p{L}_$][\p{L}\p{N}_$]*)/u.exec(l.text) || /\b(?:const|let|var)\s+([\p{L}_$][\p{L}\p{N}_$]*)\s*=\s*(?:async\s*)?(?:\(|function|[\p{L}_$]+\s*=>)/u.exec(l.text);
    if (m) return m[1].replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/_/g, ' ').trim().toLowerCase() || m[1];
  }
  return 'an untitled file';
}
