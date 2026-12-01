// @ts-check
'use strict';
/* Follow the $1,000 keeps its content and its math in the page, per the house rule; these tests
   lift that block out of the HTML and recompute every number the lesson shows and every answer
   key it grades. A lesson that teaches the multiplier cannot be allowed one wrong multiplier. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');

/** The <script> block that declares CHECK, run in a bare sandbox: no window, no document. @returns {any} */
function content() {
  const blocks = html.match(/<script>([\s\S]*?)<\/script>/g) || [];
  const block = blocks.map((b) => b.replace(/^<script>|<\/script>$/g, '')).find((b) => /const CHECK = /.test(b));
  assert.ok(block, 'the content block exists');
  const sandbox = {};
  vm.runInNewContext(block + '\n;this.__out = { tidy, money, dec, multText, spendingMultiplier, taxMultiplier, rounds, totals, TRADE, RING, RING_BILL, RING_START, RING_STEPS, RING_END, GAIN, gainRows, CHAIN, chainLine, LAB, labNote, FORMULAS, EXAMPLES, MISTAKES, CHECK, endMessage, MUSIC, noteHz, musicStepSeconds, musicStep };', sandbox);
  return sandbox.__out;
}

const C = content();
const near = (a, b) => Math.abs(a - b) < 1e-6;
const sum = (rows, key) => rows.reduce((t, r) => t + r[key], 0);

test('the two multipliers, at every setting the slider can reach', () => {
  assert.equal(C.spendingMultiplier(0.8), 5);
  assert.equal(C.taxMultiplier(0.8), -4);
  assert.equal(C.spendingMultiplier(0.75), 4);
  assert.equal(C.taxMultiplier(0.75), -3);
  assert.equal(C.spendingMultiplier(0.5), 2);
  assert.equal(C.spendingMultiplier(0.9), 10);
  for (let cents = 50; cents <= 95; cents += 5) {
    const mpc = cents / 100;
    assert.ok(near(C.spendingMultiplier(mpc), 1 / (1 - mpc)), 'spending multiplier at ' + cents);
    assert.ok(near(C.taxMultiplier(mpc), -mpc / (1 - mpc)), 'tax multiplier at ' + cents);
    assert.ok(near(C.spendingMultiplier(mpc) + C.taxMultiplier(mpc), 1), 'the two differ by exactly one at ' + cents);
  }
});

test('money and number text', () => {
  assert.equal(C.money(1000), '$1,000');
  assert.equal(C.money(409.6), '$410');
  assert.equal(C.money(-40), '−$40');
  assert.equal(C.dec(1 - 0.8), '0.20');
  assert.equal(C.multText(5), '5');
  assert.equal(C.multText(1 / 0.15), '6.67');
  assert.equal(C.multText(-4), '−4');
});

test('the chain: each stop earns what the last one passed on, and the rounds add up', () => {
  const rows = C.rounds(1000, 0.8, 6);
  // Array.from: the rows were built inside the sandbox, and strict deepEqual compares prototypes too
  assert.deepEqual(Array.from(rows, (r) => Math.round(r.income * 100) / 100), [1000, 800, 640, 512, 409.6, 327.68]);
  rows.forEach((r, i) => {
    assert.ok(near(r.saved + r.passed, r.income), 'stop ' + (i + 1) + ' saves and passes on all of its income');
    if (i) assert.ok(near(r.income, rows[i - 1].passed), 'stop ' + (i + 1) + ' earns what stop ' + i + ' spent');
  });
  assert.equal(C.money(sum(rows, 'income')), '$3,689');
  assert.equal(C.money(sum(rows, 'saved')), '$738');
  for (let cents = 50; cents <= 95; cents += 5) {
    const mpc = cents / 100;
    ['spend', 'tax'].forEach((mode) => {
      const long = C.rounds(1000, mpc, 600, mode);
      const t = C.totals(1000, mpc, mode);
      assert.ok(Math.abs(sum(long, 'income') - t.income) < 0.01, mode + ' at ' + cents + ': the long way matches the shortcut');
      const firstSave = mode === 'tax' ? 1000 * (1 - mpc) : 0;
      assert.ok(Math.abs(firstSave + sum(long, 'saved') - t.saved) < 0.01, mode + ' at ' + cents + ': all of the $1,000 ends up saved');
    });
  }
  assert.equal(C.totals(1000, 0.8).income, 5000);
  assert.equal(C.totals(1000, 0.8, 'tax').income, 4000);
  assert.equal(C.totals(1000, 0.75, 'tax').income, 3000);
});

test('the chain scene: six named stops, a story line for each, and a guess keyed to the real total', () => {
  const rows = C.rounds(C.CHAIN.amount, C.CHAIN.mpc, C.CHAIN.named);
  assert.equal(C.CHAIN.stops.length, C.CHAIN.named);
  assert.ok(C.CHAIN.shown > C.CHAIN.named);
  C.CHAIN.stops.forEach((s, i) => {
    assert.ok(s.icon && s.who, 'stop ' + i + ' has a face and a name');
    if (i < C.CHAIN.named - 1) assert.ok(s.buys, s.who + ' buys something from the next stop');
    const line = C.chainLine(i);
    assert.doesNotMatch(line, /undefined|NaN/);
    [rows[i].income, rows[i].saved, rows[i].passed].forEach((v) => assert.ok(line.includes(C.money(v)), 'line ' + i + ' names ' + C.money(v)));
    assert.ok(line.toLowerCase().includes(s.who.toLowerCase()), 'line ' + i + ' names the ' + s.who);
  });
  const g = C.CHAIN.guess;
  assert.equal(g.options.length, 4);
  assert.equal(g.options[g.answer], C.money(C.totals(C.CHAIN.amount, C.CHAIN.mpc).income));
  assert.ok(C.CHAIN.end.includes(g.options[g.answer]));
});

test('the $20 ring is one closed loop and five jobs make $100', () => {
  assert.equal(C.RING.length, 5);
  assert.equal(C.RING_STEPS.length, 5);
  C.RING_STEPS.forEach((s, i) => {
    assert.equal(s.from, i === 0 ? 0 : C.RING_STEPS[i - 1].to, 'step ' + i + ' starts where the bill is');
    assert.ok(s.job && s.line.includes('$' + C.RING_BILL));
  });
  assert.equal(C.RING_STEPS[4].to, 0, 'the bill ends where it started');
  assert.deepEqual(Array.from(C.RING_STEPS, (s) => s.to).sort(), [0, 1, 2, 3, 4], 'everyone gets paid exactly once');
  assert.ok(C.RING_END.includes(C.money(C.RING_BILL * C.RING_STEPS.length)));
});

test('scene 2.5: every friend gives one job and gets a different one, and the gain is the five things', () => {
  const rows = Array.from(C.gainRows());
  const jobs = Array.from(C.RING_STEPS, (s) => s.job).sort();
  assert.equal(rows.length, 5);
  rows.forEach((r) => {
    assert.ok(r.name && r.icon && r.thing, r.name + ' has a name, a face and a thing to hold');
    assert.notEqual(r.gave, r.got, r.name + ' does not buy his own work');
  });
  assert.deepEqual(rows.map((r) => r.gave).sort(), jobs, 'each job is done once');
  assert.deepEqual(rows.map((r) => r.got).sort(), jobs, 'each job is bought once');
  assert.deepEqual(rows.map((r) => r.got), Array.from(C.RING_STEPS, (s) => s.job), 'the order matches the ring, so day 2 replays scene 2');
  const worth = C.money(C.RING_BILL * C.RING_STEPS.length);
  assert.equal(worth, '$100');
  assert.ok(C.GAIN.day2.sub.includes(worth), 'day 2 prices the five things at ' + worth);
  assert.ok(C.GAIN.points.some((x) => x.lead.includes(worth)), 'the explanation names the ' + worth);
  assert.equal(C.GAIN.points.length, 4);
  assert.equal(C.GAIN.catches.length, 2);
  Array.from(C.GAIN.points).concat(Array.from(C.GAIN.catches)).forEach((x) => {
    assert.match(x.lead, /\.$/);
    assert.match(x.rest, /\.$/);
  });
  [C.GAIN.day1.before, C.GAIN.day1.after, C.GAIN.day2.before, C.GAIN.day2.after, C.GAIN.big, C.GAIN.bridge].forEach((t) => assert.ok(t.length > 20 && /\.$/.test(t)));
  assert.ok(C.GAIN.day1.after.includes('$' + C.RING_BILL) && C.GAIN.day2.after.includes('$' + C.RING_BILL), 'both days end on the same $20');
});

test('the lab reads sensibly at every slider stop in both modes', () => {
  C.LAB.presets.forEach((cents) => assert.ok(cents >= 50 && cents <= 95 && cents % 5 === 0, 'preset ' + cents + ' is a slider stop'));
  assert.equal(C.LAB.tryThis.length, 3);
  for (let cents = 50; cents <= 95; cents += 5) {
    ['spend', 'tax'].forEach((mode) => {
      const note = C.labNote(cents / 100, mode);
      assert.ok(note.length > 20 && /\.$/.test(note));
      assert.doesNotMatch(note, /undefined|NaN/);
    });
  }
  assert.ok(C.labNote(0.75, 'tax').includes('$750'));
});

test('worked examples: the last step is the computed answer', () => {
  assert.equal(C.EXAMPLES.length, 3);
  C.EXAMPLES.forEach((x) => {
    assert.match(x.ced, /^\d\.\d$/);
    assert.ok(near(x.calc(), x.value), x.prompt);
    assert.equal(x.steps.length, 3);
    assert.ok(x.steps[2].includes('$' + x.value + ' billion'), 'the last step shows $' + x.value + ' billion');
  });
  assert.equal(C.FORMULAS.length, 5);
  assert.equal(C.MISTAKES.length, 3);
});

test('check questions: tagged, four options, and every numeric key recomputed', () => {
  assert.equal(C.CHECK.length, 10);
  const letters = new Set();
  let numeric = 0;
  C.CHECK.forEach((q, i) => {
    const id = 'question ' + (i + 1);
    assert.equal(q.ced, '3.2', id + ' is tagged 3.2');
    assert.ok([1, 2, 3, 4].includes(q.skill), id + ' has a skill');
    assert.equal(q.options.length, 4, id + ' has four options');
    assert.equal(new Set(q.options).size, 4, id + ' has four different options');
    assert.ok(Number.isInteger(q.answer) && q.answer >= 0 && q.answer < 4, id + ' has a key');
    assert.ok(q.stem.length > 30, id + ' has a stem');
    assert.ok(q.why.length > 40 && /\.$/.test(q.why), id + ' has a WHY sentence');
    letters.add(q.answer);
    if (q.calc) {
      numeric += 1;
      assert.equal(q.skill, 3, id + ' is a Manipulation item');
      assert.equal(q.values.length, 4);
      const right = q.calc();
      assert.ok(near(q.values[q.answer], right), id + ': the key is ' + q.values[q.answer] + ' and the math says ' + right);
      assert.equal(q.values.filter((v) => near(v, right)).length, 1, id + ' has exactly one right answer');
    } else assert.equal(q.skill, 1, id + ' is a Principles item');
  });
  assert.ok(numeric >= 6, 'most of the check is calculation');
  assert.ok(letters.size >= 3, 'the key is not always the same letter');
});

test('the music: eight bars in C major, every tune note inside its chord, quiet by design', () => {
  assert.equal(C.noteHz('A4'), 440);
  assert.ok(Math.abs(C.noteHz('C4') - 261.626) < 0.01);
  assert.ok(Math.abs(C.noteHz('C6') - 1046.502) < 0.01);
  assert.ok(Math.abs(C.musicStepSeconds() - 60 / C.MUSIC.bpm / 2) < 1e-12);
  assert.ok(C.MUSIC.bpm >= 70 && C.MUSIC.bpm <= 100, 'an easy tempo');
  assert.ok(C.MUSIC.level > 0 && C.MUSIC.level <= 0.6, 'the fader stays under the sound effects');
  assert.equal(C.MUSIC.bars.length, 8);
  const natural = /^[A-G][2-6]$/;
  Array.from(C.MUSIC.bars).forEach((bar, i) => {
    const id = 'bar ' + (i + 1) + ' (' + bar.name + ')';
    assert.equal(bar.keys.length, 4, id + ' has a four-note chord');
    assert.equal(bar.tune.length, 8, id + ' has eight eighth-note slots');
    Array.from(bar.keys).concat([bar.bass]).forEach((n) => assert.match(n, natural, id + ': ' + n + ' is a white key in range'));
    const chord = new Set(Array.from(bar.keys, (n) => n[0]));
    assert.ok(chord.has(bar.bass[0]), id + ': the bass plays a chord note');
    Array.from(bar.tune).filter(Boolean).forEach((n) => {
      assert.match(n, natural, id + ': ' + n + ' is a white key in range');
      assert.ok(chord.has(n[0]), id + ': tune note ' + n + ' belongs to the chord');
    });
    assert.ok(Array.from(bar.tune).filter(Boolean).length <= 6, id + ' leaves room to breathe');
  });
  ['keysOn', 'bassOn', 'kickOn', 'snapOn', 'shakeOn'].forEach((k) => Array.from(C.MUSIC[k]).forEach((slot) => assert.ok(Number.isInteger(slot) && slot >= 0 && slot < 8, k + ' slot ' + slot)));
  // the scheduler asks a fake context for the right number of voices and never for a time before `when`
  let made = 0, earliest = Infinity;
  const param = () => ({ value: 0, setValueAtTime(v, t) { earliest = Math.min(earliest, t); }, exponentialRampToValueAtTime() {} });
  const node = () => ({ type: '', frequency: param(), gain: param(), Q: param(), connect() {}, start(t) { made += 1; earliest = Math.min(earliest, t); }, stop() {} });
  const ctx = { createOscillator: node, createGain: node, createBiquadFilter: node, createBufferSource: node };
  const bus = { ctx, mix: {}, lead: {}, noise: {} };
  C.musicStep(bus, 0, 10, false);
  assert.equal(made, 4 + 1 + 1, 'bar 1, slot 0: four keys, a bass note and a tune note');
  assert.ok(earliest >= 10);
  made = 0; C.musicStep(bus, 0, 10, true);
  assert.equal(made, 4 + 1 + 1 + 1, 'the same slot with the kick added');
  made = 0; C.musicStep(bus, 2, 10, false);
  assert.equal(made, 0, 'slot 2 of bar 1 is a rest without percussion');
});

test('every stop and every job has a line for its speech bubble', () => {
  Array.from(C.CHAIN.stops).forEach((s) => assert.ok(s.says && s.says.length <= 16, s.who + ' says something short'));
  Array.from(C.RING_STEPS).forEach((s) => assert.ok(s.says && s.says.length <= 16, s.job + ' gets a short line'));
});

test('the end card has a line for every score', () => {
  for (let right = 0; right <= 10; right += 1) assert.ok(C.endMessage(right, 10).length > 10);
  assert.match(C.endMessage(10, 10), /Perfect/);
});

test('house rules: one file, nothing loaded from outside, arcade palette, arcade.* storage, plain voice', () => {
  assert.match(html, /<meta http-equiv="Content-Security-Policy" content="default-src 'none';/);
  assert.doesNotMatch(html, /(?:src|href)="(?!https:\/\/dbassin12\.github\.io\/drs-econ-arcade\/|data:)[^"#]/, 'no outside script, stylesheet or image');
  assert.doesNotMatch(html, /url\((?!data:)/, 'no outside font or image in the CSS');
  assert.doesNotMatch(html, /\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket/, 'the page never phones anywhere');
  const css = (html.match(/<style>([\s\S]*?)<\/style>/) || ['', ''])[1];
  const afterTokens = css.slice(css.indexOf('/* ===== BASE'));
  assert.ok(afterTokens.length > 1000, 'the stylesheet is there');
  assert.doesNotMatch(afterTokens, /#[0-9a-fA-F]{3,8}\b/, 'no hex color outside the token block');
  const keys = (html.match(/store\.(?:get|set)\('([^']+)'/g) || []).map((m) => m.replace(/^.*\('/, '').replace(/'$/, ''));
  assert.ok(keys.length >= 2 && keys.every((k) => k.startsWith('arcade.')), 'storage keys: ' + keys.join(', '));
  assert.doesNotMatch(html, /localStorage\.(?:getItem|setItem)\((?!key)/, 'storage only through the wrapped store');
  assert.doesNotMatch(html, /[—–]/, 'no em or en dashes anywhere in the page');
});
