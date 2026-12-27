import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, statSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, choose } from '../src/questions.js';
import { markdown } from '../src/quiz.js';

const BIN = fileURLToPath(new URL('../bin/popquiz.js', import.meta.url));
const put = (d, files) => { for (const [f, s] of Object.entries(files)) { mkdirSync(dirname(join(d, f)), { recursive: true }); writeFileSync(join(d, f), s); } };
function repo(t, files) {
  const d = mkdtempSync(join(tmpdir(), 'pq-'));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  const g = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: d, stdio: 'pipe' });
  put(d, files); g('init', '-q', '-b', 'main'); g('add', '.'); g('commit', '-qm', 'one');
  return { d, g };
}
const run = (d, args = [], input = '', env = {}) => spawnSync(process.execPath, [BIN, ...args], { cwd: d, encoding: 'utf8', input, env: { ...process.env, ...env } });
const file = (source, file = 'a.js', removed = []) => { const added = source.split('\n').map((text, i) => ({ line: i + 1, text })); return { file, source, added, removed, hunks: [{ added, removed }] }; };
const qs = (...a) => build([file(...a)]).questions;

test('boundary answers match the operator and the operator is hidden', () => {
  for (const [op, want] of [['>=', 'true'], ['<=', 'true'], ['>', 'false'], ['<', 'false']]) {
    const [q] = qs(`if (total ${op} 100) {`);
    assert.equal(q.answer, want);
    assert.ok(!q.code[0].text.includes(` ${op} `), q.code[0].text);
  }
});
test('no boundary question for loops, strings, generics or partial expressions', () => {
  for (const s of ['for (let i = 0; i < 10; i++) {', 'x = "a < 10";', 'if (a + b > 10) {']) assert.deepEqual(qs(s).filter((q) => q.kind === 'boundary'), [], s);
});
test('guard questions quote the real condition', () => {
  const [q] = qs('if (!user.email) throw new Error("email is required");').filter((x) => x.kind === 'guard');
  assert.equal(q.answer, '!user.email');
  assert.match(q.ask, /email is required/);
  const py = qs('if not name:\n    raise ValueError("name is empty")', 'a.py').find((x) => x.kind === 'guard');
  assert.equal(py.answer, 'not name');
});
test('before questions read the old value from the diff', () => {
  const q = qs('const RETRIES = 5;', 'a.js', ['const RETRIES = 3;']).find((x) => x.kind === 'before');
  assert.equal(q.answer, '3');
  assert.equal(new Set(q.options).size, q.options.length);
  assert.ok(q.options.includes('5'));
});
test('dependency question names the package that is new, not one that was bumped', () => {
  const src = JSON.stringify({ dependencies: { a: '2', b: '1', c: '1', left: '1' } }, null, 1);
  const added = src.split('\n').map((text, i) => ({ line: i + 1, text })).filter((l) => /"a"|"left"/.test(l.text));
  const { questions } = build([{ file: 'package.json', source: src, added, removed: ['  "a": "1",'], hunks: [] }]);
  assert.equal(questions[0].answer, 'left');
});
test('choose always includes the right answer once and is stable for the same diff', () => {
  const b = build([file('if (a > 1) return 1;\nif (b > 2) return 2;\nif (c > 3) return 3;\nif (d > 4) return 4;')]);
  const x = choose(b, 3, 'seed');
  assert.deepEqual(x, choose(b, 3, 'seed'));
  assert.equal(x.length, 3);
  for (const q of x) assert.equal(q.options.filter((o) => o === q.answer).length, 1);
  assert.ok(new Set(x.map((q) => q.kind)).size > 1);
});
test('markdown folds the answers and survives backticks', () => {
  const md = markdown({ questions: [{ ask: 'x?', file: 'a.md', code: [{ text: '```' }], options: ['true', 'false'], answer: 'false', why: 'w' }] });
  assert.match(md, /````\n```\n````/);
  assert.match(md, /<details><summary>Answer<\/summary>\n\nB\./);
});

const A = 'export function price(n) {\n  return n;\n}\n', B = 'export function price(n) {\n  if (n >= 10) return n * 2;\n  return n;\n}\n';
const many = { 'price.js': A, 'cart.js': "import { price } from './price.js';\nprice(1);\n", 'x.js': '1;\n', 'y.js': '2;\n' };
test('end to end: right answers pass, wrong answers fail, q stops', (t) => {
  const { d } = repo(t, many);
  put(d, { 'price.js': B });
  const quiz = JSON.parse(run(d, ['--json']).stdout);
  assert.ok(quiz.questions.some((q) => q.kind === 'reach' && q.answer === 'cart.js'));
  const right = quiz.questions.map((q) => 'ABCD'[q.options.indexOf(q.answer)]).join('\n') + '\n';
  const wrong = quiz.questions.map((q) => 'abcd'[(q.options.indexOf(q.answer) + 1) % q.options.length]).join('\n') + '\n';
  assert.equal(run(d, [], right).status, 0);
  assert.equal(run(d, [], wrong).status, 1);
  const shown = run(d, [], '9\nq\n').stdout;
  assert.match(shown, /Type a letter/);
  assert.match(shown, /A\) .+\n +B\) /);
  assert.ok(!shown.includes('\x1b'));
  const words = quiz.questions.map((q) => q.answer).join('\n') + '\n';
  assert.equal(run(d, [], words).status, 0, 'typing the answer itself works too');
});
test('nothing to ask is a pass', (t) => {
  const { d } = repo(t, { 'a.md': 'x' });
  put(d, { 'a.md': 'y' });
  const r = run(d);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /Nothing worth asking/);
});
test('install respects an existing hook, uninstall removes only ours', (t) => {
  const { d } = repo(t, many), hook = join(d, '.git/hooks/pre-push');
  assert.equal(run(d, ['install']).status, 0);
  assert.ok(statSync(hook).mode & 0o100, 'git ignores hooks that are not executable');
  assert.equal(run(d, ['install']).status, 0);
  assert.equal(run(d, ['uninstall']).status, 0);
  assert.equal(existsSync(hook), false);
  put(d, { '.git/hooks/pre-push': '#!/bin/sh\n' });
  assert.equal(run(d, ['install']).status, 2);
  run(d, ['uninstall']);
  assert.equal(existsSync(hook), true);
});
test('the hook lets a push through when there is no terminal or it is switched off', (t) => {
  const { d } = repo(t, many);
  put(d, { 'price.js': B });
  const r = spawnSync('setsid', [process.execPath, BIN, '--hook'], { cwd: d, encoding: 'utf8', input: '' });
  if (!r.error) assert.equal(r.status, 0);
  assert.equal(run(d, ['--hook'], '', { POPQUIZ: 'off' }).status, 0);
});
test('bad input exits 2', (t) => {
  const { d } = repo(t, many);
  for (const a of [['--nope'], ['-n', '0'], ['dance'], ['--base', 'nope']]) assert.equal(run(d, a).status, 2, a.join(' '));
});
test('test files and build output are never quizzed', (t) => {
  const { d } = repo(t, many);
  put(d, { 'price.test.js': B, 'dist/price.js': B });
  assert.deepEqual(JSON.parse(run(d, ['--json']).stdout).questions, []);
  assert.equal(run(d, ['--md']).stdout, '');
});
