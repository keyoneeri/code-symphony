import test from 'node:test';
import assert from 'node:assert/strict';
import { compose, read, detectLanguage, loopCount, unroll } from '../src/composer.js';
import { EXAMPLES } from '../src/examples.js';

const example = (name) => EXAMPLES.find((e) => e.name === name).code;
const faults = (src, lang) => read(src, lang).errors.map((e) => [e.line, e.message]);

test('languages are told apart', () => {
  assert.equal(detectLanguage(example('FizzBuzz')), 'js');
  assert.equal(detectLanguage(example('Fibonacci')), 'python');
  assert.equal(detectLanguage(example('Bubble sort')), 'c');
  assert.equal(detectLanguage(example('Ghost story')), 'plain');
  assert.equal(detectLanguage('3.times do |i|\n  puts i\nend'), 'ruby');
});

test('working examples contain no wrong notes', () => {
  for (const name of ['FizzBuzz', 'Fibonacci', 'Bubble sort', 'Ghost story']) assert.deepEqual(compose(example(name)).errors, [], name);
});

test('the broken example has exactly four mistakes, on the right lines', () => {
  const { errors } = compose(example('Something is wrong'));
  assert.deepEqual(errors.map((e) => e.line + 1), [3, 4, 6, 7]);
});

test('brackets: unclosed, unmatched and mismatched', () => {
  assert.match(faults('foo(1, 2', 'js')[0][1], /never closed/);
  assert.match(faults('foo)', 'js')[0][1], /closes nothing/);
  assert.match(faults('foo(1]\n)', 'js')[0][1], /does not match/);
  assert.deepEqual(faults('foo("(", \'[\') // {', 'js'), []);
  assert.deepEqual(faults('{\n  a(b;\n}', 'js'), [[1, 'This ( is never closed.']], 'the open bracket is blamed, not the brace after it');
});

test('strings and comments', () => {
  assert.match(faults('x = "abc', 'js')[0][1], /missing its "/);
  assert.deepEqual(faults('x = "a\\"b"', 'js'), []);
  assert.deepEqual(faults('x = `a\n${b}\nc`', 'js'), []);
  assert.deepEqual(faults('"""doc\nstring"""\nx = 1', 'python'), []);
  assert.match(faults('/* forever', 'js')[0][1], /comment never ends/);
  assert.deepEqual(faults("fn f<'a>(x: &'a str) -> char { 'x' }", 'c'), []);
});

test('Python colons and indents', () => {
  assert.match(faults('if x == 1\n    pass', 'python')[0][1], /needs a colon/);
  assert.deepEqual(faults('def f(a,\n      b):\n    return a', 'python'), []);
  assert.deepEqual(faults('if x: y()', 'python'), []);
  assert.match(faults('if x:\n \ty()', 'python')[0][1], /Tabs and spaces/);
});

test('loops repeat their real count, between two and four times', () => {
  const count = (src, lang) => loopCount(read(src, lang).lines[0]);
  assert.equal(count('for i in range(3):', 'python'), 3);
  assert.equal(count('for (let i = 0; i < 100; i++) {', 'js'), 4);
  assert.equal(count('items.forEach((x) => {', 'js') >= 2, true);
  assert.equal(count('const forest = 3;', 'js'), 1);
  assert.equal(count('// for the record', 'js'), 1);
});

test('loop bodies are performed again, and nothing runs away', () => {
  const { lines } = read('for i in range(3):\n    a()\nb()', 'python');
  assert.deepEqual(unroll(lines).order.map((o) => o.line), [0, 1, 1, 1, 2]);
  const deep = Array.from({ length: 12 }, (_, i) => `${'  '.repeat(i)}for (;;) {`).join('\n') + `\n${'  '.repeat(12)}x();`;
  const score = compose(deep, { lang: 'js' });
  assert.ok(score.order.length <= 420);
  assert.equal(score.cut, true);
});

test('deeper lines sing higher', () => {
  const s = compose('alpha\n  alpha\n    alpha', { lang: 'plain' });
  const sung = s.notes.filter((n) => n.voice === 'pluck').map((n) => n.midi);
  assert.ok(sung[0] < sung[1] && sung[1] < sung[2]);
});

test('mistakes sound wrong, and an unclosed bracket drones to the end', () => {
  const clean = compose('let a = (1);', { lang: 'js' });
  assert.ok(!clean.notes.some((n) => n.voice === 'sour' || n.voice === 'drone'));
  const broken = compose('let a = (1;', { lang: 'js' });
  assert.ok(broken.notes.some((n) => n.voice === 'sour'));
  const drone = broken.notes.find((n) => n.voice === 'drone');
  assert.ok(drone.step + drone.len >= broken.length - 16);
});

test('every score is playable and repeatable', () => {
  for (const { code, name } of EXAMPLES) {
    const s = compose(code);
    assert.deepEqual(s, compose(code), name);
    for (const n of s.notes) {
      assert.ok(Number.isFinite(n.step) && n.len > 0 && n.gain > 0 && n.gain <= 1, name);
      assert.ok(n.midi >= 24 && n.midi <= 108, `${name}: ${n.voice} at ${n.midi}`);
    }
    assert.ok(s.notes.every((n, i) => !i || n.step >= s.notes[i - 1].step));
  }
});

test('empty input is silence, not a crash', () => {
  for (const src of ['', '\n\n', '   ', '\t']) assert.equal(compose(src).notes.length, 0);
});

test('minified code still becomes music', () => {
  const s = compose(`!function(){${'a.b(1),c("d");'.repeat(300)}}()`, { lang: 'js' });
  assert.ok(s.notes.length > 5);
});
